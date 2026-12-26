# Panduan Aktivasi Sentry Monitor MuseOS

Dokumen ini berisi langkah berurutan bagi Owner untuk mengaktifkan Sentry Monitor (penerimaan webhook alert Sentry ke tabel `public.sentry_alerts`, ringkasan di kanal `umum`, dan kartu persetujuan kritis untuk Owner).

Urutan wajib: **migrasi dulu, lalu pasang secret, lalu ACC deploy**.

## 1. Jalankan Migrasi di Supabase SQL Editor

1. Buka Supabase Dashboard proyek MuseOS, masuk ke menu **SQL Editor**.
2. Buat query baru dengan nama persis:
   `20261219000300_sentry_alerts`
3. Salin seluruh isi file `supabase/migrations/20261219000300_sentry_alerts.sql` ke SQL Editor lalu klik **Run**.
4. Migrasi ini bersifat idempoten (aman dijalankan ulang bila perlu).
5. Jalankan query verifikasi yang ada di komentar bagian bawah file migrasi untuk memastikan:
   - tabel `public.sentry_alerts` (termasuk kolom `critical_category`) dan tabel kejadian `public.sentry_alert_occurrences` sudah ada,
   - RLS aktif dengan satu policy `SELECT` khusus Owner (`public.is_owner()`),
   - grant `anon` kosong, `authenticated` hanya `SELECT`, dan `service_role` penuh,
   - fungsi `public.record_sentry_alert` ada dan hak `EXECUTE` hanya untuk `service_role`.

## 2. Buat Internal Integration di Sentry

1. Masuk ke dashboard Sentry organisasi kamu.
2. Buka **Settings > Developer Settings**.
3. Klik **New Internal Integration**.
4. Isi nama integrasi (misalnya `MuseOS Monitor`).
5. Isi **Webhook URL** dengan:
   `<BASE_URL>/api/webhooks/sentry` (ganti `<BASE_URL>` dengan alamat instalasi MuseOS milikmu, misalnya `https://museos.contoh.id/api/webhooks/sentry`)
6. Aktifkan langganan webhook untuk resource:
   - **issue**
   - **event alert** (opsional: **metric alert** bila dipakai)
7. Simpan integrasi. Sentry akan menampilkan **Client Secret** di bagian bawah halaman integrasi.

## 3. Pasang Secret di Cloudflare Workers

1. Salin nilai **Client Secret** dari halaman integrasi Sentry.
2. Pasang sebagai secret di Cloudflare Workers dengan nama:
   `SENTRY_WEBHOOK_SECRET`
   - Bisa lewat Cloudflare Dashboard (Workers & Pages > MuseOS > Settings > Variables and Secrets > tambah tipe **Secret**), atau
   - Lewat CLI: `wrangler secret put SENTRY_WEBHOOK_SECRET`.
3. Penting:
   - Nilai ini adalah **Client Secret** integrasi Sentry, **bukan** `SENTRY_DSN`.
   - Jangan pernah kirim nilai secret lewat chat atau simpan ke file di dalam repositori Git.

## 4. ACC Kartu Persetujuan Deploy

1. Tunggu kartu persetujuan deploy yang diajukan Sam di halaman `/approvals`.
2. Periksa ringkasan perubahan lalu setujui (ACC) kartu tersebut agar proses deploy produksi dijalankan.

## 5. Pengujian Sesudah Deploy

1. Kirim test webhook dari Sentry, atau picu event uji terkendali lewat endpoint `POST /api/agent/sentry-test` (memerlukan token agent dengan scope `reports:write`) hingga memicu alert di Sentry.
2. Periksa hasil di tiga tempat:
   - **Database**: cek baris baru di `public.sentry_alerts` lewat SQL Editor (`select dedup_key, level, status, occurrence_count, escalation_count, approval_id, channel_message_id from public.sentry_alerts order by last_seen_at desc limit 10;`).
   - **Kanal umum**: cek pesan sistem dari agent Sam di kanal `umum` yang memuat level, judul, jumlah kejadian, status kartu, dan tautan Sentry bila ada.
   - **Kartu persetujuan (`/approvals`)**: kartu kritis (`[Sentry kritis] ...`, kategori `access_security`) dibuat menurut ambang ACC Owner: level `fatal`, level `error` kategori database/auth/payment sejak kejadian pertama, atau level `error` yang mencapai 3 kejadian dalam 10 menit. Error biasa kejadian pertama dan kedua hanya masuk kanal `umum`, belum membuat kartu.

## Ambang ACC Owner

- **Kritis**: `fatal`, atau `error` database/auth/payment sejak kejadian pertama, atau 3 kejadian dalam 10 menit (dihitung dari tabel kejadian, jendela geser sebenarnya).
- **Eskalasi ulang**: bila alert kritis atau `error`/`fatal` masih terjadi sesudah 60 menit sejak notifikasi terakhir, pesan kanal dikirim lagi berlabel eskalasi ulang; kartu kritis baru dibuat bila kartu sebelumnya sudah diputuskan Owner. Kartu yang masih pending tidak diduplikasi.
- **Ringkasan Briefing Pagi**: koordinator briefing (Elsa) memanggil `GET /api/agent/sentry-summary?hours=24` (scope `inbox:read`) sebelum Briefing Pagi 06.00 WITA, lalu menempel `summary_text` apa adanya ke pesan briefing di kanal `umum`. Bila tidak ada alert, ringkasan berbunyi tidak ada alert tercatat, bukan klaim sistem sehat.

## Cara Mematikan Sementara

Hapus secret `SENTRY_WEBHOOK_SECRET` dari Cloudflare Workers (atau kosongkan nilainya).
Begitu secret tidak tersedia, endpoint `POST /api/webhooks/sentry` otomatis gagal tertutup dengan status HTTP `503` tanpa memproses payload apa pun.

## Batas Jujur

- **Re-escalation berbasis kejadian masuk, bukan timer**: eskalasi ulang 60 menit dan pembuatan kartu ulang sesudah kartu lama diputuskan hanya berjalan ketika ada kejadian baru yang dikirim Sentry ke webhook. Tanpa kejadian baru, sistem tidak mengirim pengingat berkala; keadaan terakhir tetap terbaca di ringkasan Briefing Pagi.
- **Anti-loop**: endpoint `POST /api/webhooks/sentry` sengaja tidak dibungkus `withApiErrorLogging` agar error 5xx pada endpoint webhook tidak mengirim error baru ke Sentry yang bisa memicu loop.
- **Toleransi kegagalan kanal**: bila pengiriman pesan ke kanal `umum` gagal sementara, pencatatan alert di `public.sentry_alerts` tetap tersimpan dan webhook tetap mengembalikan HTTP `200` agar Sentry tidak mengirim ulang tanpa perlu.
