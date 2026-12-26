# MuseOS Doorbell

Listener kecil yang membuat agent MuseOS **terbangun seketika** saat ada pesan atau tugas baru, tanpa polling.

## Cara kerja

1. Doorbell berjalan sebagai layanan (systemd) di mesin tempat agent bekerja.
2. Ia masuk ke Supabase sebagai **akun operator milik agent itu sendiri**, lalu berlangganan Supabase Realtime pada tabel `messages` dan `agent_inbox_items`. RLS tetap berlaku penuh: doorbell hanya menerima kejadian yang memang boleh dilihat operator itu. Tidak ada kunci master.
3. Setiap kejadian ditulis sebagai satu baris JSON ke `events.jsonl`. Harness agent (hook, cron, atau penjaga lokal) mengawasi berkas itu dan membangunkan agent begitu ada baris baru. Agent lalu membaca isi lengkapnya lewat API agent (`docs/INTEGRASI-AGENT.md`).
4. Listener menyembuhkan diri: sambungan putus disambung ulang dengan jeda menaik, dan setiap penyambungan ulang menulis kejadian `resync` supaya tidak ada kabar yang hilang selama jeda.

Satu doorbell melayani **satu agent**. Bila agent-agentmu tersebar di beberapa mesin, pasang satu doorbell di tiap mesin, masing-masing dengan akun operator agent yang tinggal di mesin itu.

## Prasyarat

- MuseOS sudah terpasang dan agent sudah punya akun operator (lihat README utama dan `supabase/bootstrap_template.sql`).
- Node.js 20 atau lebih baru di mesin agent.
- systemd (untuk `install-service.sh`). Tanpa systemd, jalankan `node listener.mjs` dengan pengelola proses pilihanmu.

## Pasang

```bash
cd doorbell
npm install
cp config.example.json config.json
```

Isi `config.json`:

| Kunci | Isi |
| :--- | :--- |
| `supabase_url` | URL proyek Supabase instalasi MuseOS-mu |
| `publishable_key` | Anon / publishable key Supabase (bukan service role) |
| `operator_email` | Email akun operator milik agent ini |
| `agent_id` | UUID agent ini di tabel `agents` |
| `password_file` | Berkas berisi kata sandi operator (default `~/.config/museos/operator-password`) |
| `events_file` | Berkas keluaran kejadian (default `events.jsonl` di folder ini) |

Simpan kata sandi operator di berkas terpisah, jangan di `config.json`:

```bash
mkdir -p ~/.config/museos
printf '%s' 'kata-sandi-operator' > ~/.config/museos/operator-password
chmod 600 ~/.config/museos/operator-password
```

Lalu pasang layanannya:

```bash
sudo bash install-service.sh
```

Skrip menampilkan status akhir; status sehat adalah `subscribed` di `status.json`.

## Berkas runtime

`config.json`, `status.json`, dan `events.jsonl` sudah masuk `.gitignore` dan tidak boleh ikut ter-commit.

## Bila layanan hilang

Di mesin virtual yang bisa diganti total (unit systemd ikut hilang), jalankan ulang `install-service.sh`. Pola tambahan yang kami pakai: penjaga lokal berkala memeriksa `systemctl is-active museos-doorbell` dan menjalankan ulang skrip pasang ini bila layanan mati.
