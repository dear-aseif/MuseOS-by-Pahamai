// MuseOS Doorbell: pendengar dorong (push) untuk satu agent MuseOS.
//
// Program kecil ini berjalan di mesin tempat agent bekerja. Ia masuk
// (sign in) sebagai akun OPERATOR milik agent itu ke Supabase Realtime.
// Server mendorong kabar lewat satu soket diam setiap ada baris baru di
// tabel messages atau agent_inbox_items yang boleh dilihat operator itu
// (RLS tetap berlaku, tidak ada kunci master).
//
// Setiap kejadian ditulis sebagai satu baris JSON ke berkas event
// (events.jsonl). Harness agent (cron, hook, atau penjaga lokal) membaca
// berkas itu dan membangunkan agent, sehingga agent membalas dalam
// hitungan detik, bukan menunggu jadwal cek berkala.
//
// Kata sandi operator TIDAK disimpan di config.json. Ia dibaca dari
// berkas kata sandi terpisah (default ~/.config/museos/operator-password,
// izin berkas 600) yang tidak ikut Git.
//
// Penyembuhan diri (di dalam proses yang sama):
// 1. Error kanal ditangani dengan berlangganan ulang berjeda menaik
//    (backoff), sesi masuk diperiksa dan diperbarui dulu.
// 2. Tidak ada pengawas "sepi = mati": ruangan yang sepi bukan tanda
//    sambungan mati. Kesehatan soket diperiksa tiap menit lewat status
//    sambungan Realtime yang sebenarnya.
// 3. Setiap selesai menyambung ulang setelah jeda, satu kejadian
//    "resync" ditulis supaya agent terbangun dan memeriksa keadaan
//    terbaru lewat API; kejadian yang terlewat selama jeda tidak hilang.
// systemd (Restart=always, lihat install-service.sh) adalah jaring
// pengaman terluar untuk kasus proses mati total atau mesin diganti.

import { createClient } from '@supabase/supabase-js';
import { readFileSync, appendFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));

function resolvePath(p, fallback) {
  const raw = p || fallback;
  if (raw.startsWith('~')) return join(homedir(), raw.slice(1));
  return isAbsolute(raw) ? raw : join(here, raw);
}

const PASSWORD_FILE = resolvePath(config.password_file, join(homedir(), '.config', 'museos', 'operator-password'));
const EVENTS_FILE = resolvePath(config.events_file, join(here, 'events.jsonl'));
const STATUS_FILE = join(here, 'status.json');
const AGENT_ID = config.agent_id;

function stamp() {
  return new Date().toISOString();
}

function setStatus(state, extra = {}) {
  try {
    writeFileSync(STATUS_FILE, JSON.stringify({ state, at: stamp(), ...extra }, null, 2), { mode: 0o600 });
    chmodSync(STATUS_FILE, 0o600); // mode di atas hanya berlaku saat berkas dibuat
  } catch {}
  console.log(`[${stamp()}] status=${state}`);
}

function recordEvent(ev) {
  mkdirSync(dirname(EVENTS_FILE), { recursive: true, mode: 0o700 });
  appendFileSync(EVENTS_FILE, JSON.stringify({ received_at: stamp(), ...ev }) + '\n', { mode: 0o600 });
  try { chmodSync(EVENTS_FILE, 0o600); } catch {}
  console.log(`[${stamp()}] event kind=${ev.kind} id=${ev.id}`);
}

function readPassword() {
  return readFileSync(PASSWORD_FILE, 'utf8').trim();
}

let password;
try {
  password = readPassword();
} catch {
  setStatus('password_file_missing');
  process.exit(1);
}

const supabase = createClient(config.supabase_url, config.publishable_key, {
  auth: { persistSession: false, autoRefreshToken: true },
});

const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
  email: config.operator_email,
  password,
});
password = undefined;

if (authError || !authData?.session) {
  setStatus('sign_in_failed', { detail: authError ? authError.message : 'no session' });
  process.exit(1);
}
setStatus('signed_in');

let channel = null;
let isSubscribed = false;
let everSubscribed = false;
let lastSubscribedAt = 0;
let reconnectAttempts = 0;
let reconnectTimer = null;
let stopped = false;

function writeResyncEvent(reason) {
  recordEvent({ kind: 'resync', id: 'resync-' + Date.now(), reason });
}

function scheduleReconnect() {
  if (stopped || reconnectTimer) return;
  reconnectAttempts += 1;
  const delay = Math.min(60000, 5000 * 2 ** Math.min(reconnectAttempts - 1, 4));
  setStatus('reconnect_scheduled', { attempt: reconnectAttempts, delay_ms: delay });
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (stopped) return;
    // Segarkan sesi dulu: token basi adalah penyebab umum error kanal.
    try {
      const { data } = await supabase.auth.getSession();
      if (!data?.session) {
        const { error } = await supabase.auth.signInWithPassword({
          email: config.operator_email,
          password: readPassword(),
        });
        if (error) {
          scheduleReconnect();
          return;
        }
      } else {
        await supabase.auth.refreshSession().catch(() => {});
      }
    } catch {
      scheduleReconnect();
      return;
    }
    subscribe();
  }, delay);
}

function subscribe() {
  if (stopped) return;
  if (channel) {
    try {
      supabase.removeChannel(channel);
    } catch {}
    channel = null;
  }
  isSubscribed = false;
  channel = supabase
    .channel('museos-doorbell')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => {
        const row = payload.new || {};
        if (row.sender_agent_id === AGENT_ID) return; // pesan agent sendiri
        recordEvent({ kind: 'message', id: row.id, channel_id: row.channel_id, at: row.created_at });
      }
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'agent_inbox_items' },
      (payload) => {
        const row = payload.new || {};
        if (row.agent_id && row.agent_id !== AGENT_ID) return;
        recordEvent({ kind: 'inbox', id: row.id, source_type: row.source_type, task_id: row.task_id, at: row.created_at });
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        const gapMs = lastSubscribedAt ? Date.now() - lastSubscribedAt : 0;
        const needResync = !everSubscribed || gapMs > 60000;
        isSubscribed = true;
        everSubscribed = true;
        lastSubscribedAt = Date.now();
        reconnectAttempts = 0;
        setStatus('subscribed');
        if (needResync) writeResyncEvent('subscribed');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        isSubscribed = false;
        setStatus('channel_' + status.toLowerCase());
        scheduleReconnect();
      }
    });
}

subscribe();

// Detak jantung dan pemeriksaan kesehatan tiap menit:
// - Tulis ulang status.json selama masih berlangganan, supaya penjaga
//   tahu listener ini hidup, bukan basi.
// - Bila penanda berlangganan menyala tetapi soket sebenarnya putus,
//   atau penanda padam tanpa jadwal sambung ulang, picu penyembuhan.
setInterval(() => {
  if (isSubscribed && !supabase.realtime.isConnected()) {
    isSubscribed = false;
    setStatus('socket_lost');
    scheduleReconnect();
    return;
  }
  if (isSubscribed) {
    setStatus('subscribed');
  } else if (!reconnectTimer) {
    scheduleReconnect();
  }
}, 60 * 1000);

process.on('SIGTERM', () => {
  stopped = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  process.exit(0);
});
