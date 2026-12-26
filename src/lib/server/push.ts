import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { logAppError } from "@/lib/server/error-log";
import {
  categoryLabel,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushSendResult {
  sent: number;
  total: number;
}

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const DEFAULT_VAPID_SUBJECT = "mailto:webpush@museos.local";
const VAPID_EXP_SECONDS = 12 * 60 * 60; // 12 jam (di bawah batas maksimum 24 jam)
const PUSH_TTL_SECONDS = 3600;
const PUSH_FETCH_TIMEOUT_MS = 8000;
const MAX_ENDPOINT_LENGTH = 2048;
const MAX_APPROVAL_BODY_LENGTH = 140;

const textEncoder = new TextEncoder();

function normalizeEnvValue(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function readCloudflareEnvRecord(): Promise<Record<string, unknown>> {
  try {
    const context = await getCloudflareContext({ async: true });
    return (context.env ?? {}) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function readServerEnvValue(key: string): Promise<string | null> {
  const cfEnv = await readCloudflareEnvRecord();
  const nodeEnv =
    typeof process !== "undefined"
      ? (process.env as Record<string, string | undefined>)
      : {};

  return (
    normalizeEnvValue(cfEnv[key]) ?? normalizeEnvValue(nodeEnv[key]) ?? null
  );
}

/**
 * Mengembalikan kunci publik VAPID dari variabel lingkungan server
 * (Cloudflare Workers atau Node.js), atau null bila belum dipasang.
 */
export async function getVapidPublicKey(): Promise<string | null> {
  return readServerEnvValue("NEXT_PUBLIC_VAPID_PUBLIC_KEY");
}

/**
 * Membaca konfigurasi VAPID server (NEXT_PUBLIC_VAPID_PUBLIC_KEY,
 * VAPID_PRIVATE_KEY, dan VAPID_SUBJECT opsional). Mengembalikan null apabila
 * salah satu kunci wajib kosong. Nilai kunci tidak pernah dicatat ke log.
 */
export async function getVapidConfig(): Promise<VapidConfig | null> {
  const [publicKey, privateKey, subject] = await Promise.all([
    readServerEnvValue("NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
    readServerEnvValue("VAPID_PRIVATE_KEY"),
    readServerEnvValue("VAPID_SUBJECT"),
  ]);

  if (!publicKey || !privateKey) {
    return null;
  }

  return {
    publicKey,
    privateKey,
    subject: subject ?? DEFAULT_VAPID_SUBJECT,
  };
}

/**
 * Khusus lingkungan tes otomatis: mengizinkan endpoint push http lokal
 * (127.0.0.1 / localhost / ::1) hanya bila variabel lingkungan eksplisit
 * PUSH_ALLOW_INSECURE_LOCAL_ENDPOINT=1 aktif.
 */
export async function isInsecureLocalPushEndpointAllowed(): Promise<boolean> {
  const raw = await readServerEnvValue("PUSH_ALLOW_INSECURE_LOCAL_ENDPOINT");
  return raw === "1" || raw?.toLowerCase() === "true";
}

export function validatePushEndpoint(
  rawEndpoint: unknown,
  allowInsecureLocal: boolean
): { ok: true; endpoint: string } | { ok: false; error: string } {
  if (typeof rawEndpoint !== "string") {
    return { ok: false, error: "Endpoint langganan push wajib diisi." };
  }
  const endpoint = rawEndpoint.trim();
  if (!endpoint || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return { ok: false, error: "Endpoint langganan push tidak valid." };
  }

  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return { ok: false, error: "Endpoint langganan push harus berupa URL valid." };
  }

  if (parsed.protocol === "https:") {
    // Allowlist layanan Web Push resmi saja. Tanpa ini, endpoint bebas
    // menjadikan server pengirim SSRF (terutama self-host Node.js).
    // Tolak juga kredensial tertanam dan port non-standar.
    const host = parsed.hostname.toLowerCase();
    const isAllowedPushHost =
      host === "fcm.googleapis.com" ||
      host === "updates.push.services.mozilla.com" ||
      host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com");
    if (
      !isAllowedPushHost ||
      parsed.username ||
      parsed.password ||
      (parsed.port !== "" && parsed.port !== "443")
    ) {
      return {
        ok: false,
        error: "Endpoint langganan push bukan layanan Web Push yang dikenal.",
      };
    }
    return { ok: true, endpoint: parsed.toString() };
  }

  const isLocalHost =
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "localhost" ||
    parsed.hostname === "::1" ||
    parsed.hostname === "[::1]";

  if (allowInsecureLocal && parsed.protocol === "http:" && isLocalHost) {
    return { ok: true, endpoint: parsed.toString() };
  }

  return {
    ok: false,
    error: "Endpoint langganan push harus menggunakan protokol HTTPS.",
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  const normalized = input
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padding = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padding);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, toArrayBuffer(data));
  return new Uint8Array(mac);
}

/**
 * Menyusun header Authorization VAPID (RFC 8292) memakai JWT ES256 yang
 * ditandatangani dengan WebCrypto (kompatibel Cloudflare Workers & Node.js).
 */
async function createVapidAuthorizationHeader(
  endpoint: string,
  config: VapidConfig
): Promise<string> {
  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + VAPID_EXP_SECONDS;

  const headerB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))
  );
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: origin,
        exp,
        sub: config.subject,
      })
    )
  );

  const signingInput = `${headerB64}.${payloadB64}`;

  const rawPublic = base64UrlDecode(config.publicKey);
  if (rawPublic.byteLength !== 65 || rawPublic[0] !== 0x04) {
    throw new Error("Format kunci publik VAPID tidak valid.");
  }
  const rawPrivate = base64UrlDecode(config.privateKey);
  if (rawPrivate.byteLength !== 32) {
    throw new Error("Format kunci privat VAPID tidak valid.");
  }

  const x = base64UrlEncode(rawPublic.subarray(1, 33));
  const y = base64UrlEncode(rawPublic.subarray(33, 65));
  const d = base64UrlEncode(rawPrivate);

  const signingKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      toArrayBuffer(textEncoder.encode(signingInput))
    )
  );

  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;
  return `vapid t=${jwt}, k=${config.publicKey}`;
}

/**
 * Mengenkripsi payload Web Push sesuai RFC 8291 dan RFC 8188 (aes128gcm):
 * ECDH P-256 sekali pakai + HKDF-SHA-256 + AES-128-GCM.
 */
async function encryptWebPushPayload(
  plaintextBytes: Uint8Array,
  p256dhB64: string,
  authB64: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(p256dhB64);
  if (uaPublicBytes.byteLength !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Kunci p256dh langganan tidak valid.");
  }

  const authSecretBytes = base64UrlDecode(authB64);
  if (authSecretBytes.byteLength !== 16) {
    throw new Error("Kunci auth langganan tidak valid.");
  }

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", asKeyPair.publicKey)
  );

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(uaPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_pub || as_pub, L=32)
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes
  );
  const prkKey = await hmacSha256(authSecretBytes, ecdhSecret);
  const ikm = await hmacSha256(prkKey, concatBytes(keyInfo, Uint8Array.of(1)));

  // RFC 8188 Section 2.2 & 2.3: PRK, CEK (16 byte), NONCE (12 byte)
  const prk = await hmacSha256(salt, ikm);
  const cekFull = await hmacSha256(
    prk,
    concatBytes(
      textEncoder.encode("Content-Encoding: aes128gcm\0"),
      Uint8Array.of(1)
    )
  );
  const cek = cekFull.subarray(0, 16);

  const nonceFull = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode("Content-Encoding: nonce\0"), Uint8Array.of(1))
  );
  const nonce = nonceFull.subarray(0, 12);

  // Delimiter record terakhir (0x02) sesuai RFC 8188 Section 2
  const paddedPlaintext = concatBytes(plaintextBytes, Uint8Array.of(2));

  const cekKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
      cekKey,
      toArrayBuffer(paddedPlaintext)
    )
  );

  // Header content-coding aes128gcm (86 byte): salt (16) || rs (4 BE) || idlen (1) || keyid (65)
  const recordSize = Math.max(4096, ciphertext.byteLength + 1);
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.byteLength);
  header.set(salt, 0);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(16, recordSize, false);
  header[20] = asPublicBytes.byteLength;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}

/**
 * Mengirim notifikasi Web Push ke seluruh langganan milik satu pemakai.
 * - Respons 404/410 menghapus langganan mati dari tabel.
 * - Respons 2xx memperbarui last_success_at.
 * - Kegagalan lain dicatat ke app_error_logs tanpa endpoint lengkap dan tanpa kunci.
 * - Dijamin TIDAK PERNAH melempar error ke pemanggil.
 */
export async function sendPushToUser(
  userId: string,
  payload: PushNotificationPayload
): Promise<PushSendResult> {
  try {
    const config = await getVapidConfig();
    if (!config) {
      return { sent: 0, total: 0 };
    }

    const admin = await createServerAdminClient();
    if (!admin) {
      return { sent: 0, total: 0 };
    }

    const { data, error } = await admin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .eq("user_id", userId);

    if (error || !data || data.length === 0) {
      if (error) {
        await logAppError({
          source: "other",
          route: "/lib/push",
          message: "Gagal memuat daftar langganan push pemakai.",
          detail: "status=db_select_error",
          statusCode: 500,
          userId,
        });
      }
      return { sent: 0, total: 0 };
    }

    const subscriptions = data as PushSubscriptionRow[];
    const allowInsecureLocal = await isInsecureLocalPushEndpointAllowed();
    const plaintextBytes = textEncoder.encode(
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url,
      })
    );

    let sent = 0;

    for (const sub of subscriptions) {
      // Baris lama bisa mendahului allowlist: periksa ulang sebelum fetch.
      if (!validatePushEndpoint(sub.endpoint, allowInsecureLocal).ok) {
        await logAppError({
          source: "other",
          route: "/lib/push",
          message: "Langganan push dilewati: endpoint di luar allowlist Web Push.",
          detail: "status=endpoint_not_allowlisted",
          statusCode: null,
          userId,
        });
        continue;
      }
      try {
        const [authorization, encryptedBody] = await Promise.all([
          createVapidAuthorizationHeader(sub.endpoint, config),
          encryptWebPushPayload(plaintextBytes, sub.p256dh, sub.auth),
        ]);

        const controller = new AbortController();
        const timeoutId = setTimeout(
          () => controller.abort(),
          PUSH_FETCH_TIMEOUT_MS
        );

        let response: Response;
        try {
          response = await fetch(sub.endpoint, {
            method: "POST",
            headers: {
              Authorization: authorization,
              "Content-Encoding": "aes128gcm",
              "Content-Type": "application/octet-stream",
              TTL: String(PUSH_TTL_SECONDS),
            },
            body: toArrayBuffer(encryptedBody),
            redirect: "error",
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeoutId);
        }

        if (response.status === 404 || response.status === 410) {
          await admin.from("push_subscriptions").delete().eq("id", sub.id);
        } else if (response.ok) {
          sent += 1;
          await admin
            .from("push_subscriptions")
            .update({ last_success_at: new Date().toISOString() })
            .eq("id", sub.id);
        } else {
          await logAppError({
            source: "other",
            route: "/lib/push",
            message: `Pengiriman notifikasi push ditolak layanan push (HTTP ${response.status}).`,
            detail: `status=${response.status}`,
            statusCode: response.status,
            userId,
          });
        }
      } catch {
        await logAppError({
          source: "other",
          route: "/lib/push",
          message: "Pengiriman notifikasi push gagal karena kesalahan jaringan atau kriptografi.",
          detail: "status=fetch_or_crypto_error",
          statusCode: null,
          userId,
        });
      }
    }

    return { sent, total: subscriptions.length };
  } catch {
    return { sent: 0, total: 0 };
  }
}

/**
 * Mengirim notifikasi Web Push ke seluruh akun Owner aktif.
 * Dijamin TIDAK PERNAH melempar error ke pemanggil.
 */
export async function sendPushToOwners(
  payload: PushNotificationPayload
): Promise<PushSendResult> {
  try {
    const config = await getVapidConfig();
    if (!config) {
      return { sent: 0, total: 0 };
    }

    const admin = await createServerAdminClient();
    if (!admin) {
      return { sent: 0, total: 0 };
    }

    const { data: owners, error } = await admin
      .from("users")
      .select("id")
      .eq("role", "owner")
      .eq("is_active", true);

    if (error || !owners || owners.length === 0) {
      return { sent: 0, total: 0 };
    }

    let totalSent = 0;
    let totalSubscriptions = 0;

    for (const owner of owners as Array<{ id: string }>) {
      const result = await sendPushToUser(owner.id, payload);
      totalSent += result.sent;
      totalSubscriptions += result.total;
    }

    return { sent: totalSent, total: totalSubscriptions };
  } catch {
    return { sent: 0, total: 0 };
  }
}

function truncateApprovalBody(title: string): string {
  const cleaned = title.trim();
  if (cleaned.length <= MAX_APPROVAL_BODY_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_APPROVAL_BODY_LENGTH - 3)}...`;
}

/**
 * Pemicu notifikasi push ke HP Owner saat permintaan persetujuan baru berhasil dibuat.
 * Kegagalan push tidak pernah mengubah hasil pembuatan persetujuan.
 */
export async function notifyOwnersNewApproval(approval: {
  id: string;
  title: string;
  category: ApprovalCategory;
}): Promise<void> {
  try {
    const label = categoryLabel(approval.category);
    await sendPushToOwners({
      title: `Persetujuan baru: ${label}`,
      body: truncateApprovalBody(approval.title),
      url: `/approvals?id=${approval.id}`,
    });
  } catch {
    // Sengaja diabaikan: kegagalan push tidak boleh mempengaruhi respons pembuatan persetujuan.
  }
}

/**
 * Pemicu notifikasi push ke HP Owner saat sebuah tugas berubah status masuk ke Selesai (done).
 * Kegagalan push tidak pernah mengubah hasil pembaruan tugas.
 */
export async function notifyOwnersTaskCompleted(task: {
  projectId: string;
  taskTitle: string;
  projectName: string;
  agentName: string;
}): Promise<void> {
  try {
    const cleanTitle = task.taskTitle.trim() || "Tugas";
    const cleanAgent = task.agentName.trim() || "Agent";
    const cleanProject = task.projectName.trim() || "Proyek";
    await sendPushToOwners({
      title: `Tugas selesai: ${truncateApprovalBody(cleanTitle)}`,
      body: truncateApprovalBody(`${cleanAgent} · ${cleanProject}`),
      url: `/projects/${task.projectId}/board`,
    });
  } catch {
    // Sengaja diabaikan: kegagalan push tidak boleh mempengaruhi respons pembaruan tugas.
  }
}
