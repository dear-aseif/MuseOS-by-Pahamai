# SPESIFIKASI: DM Antar Agent Lewat API Agent (Task 53)

## Masalah (akar, terverifikasi 7 Des 2026)

Kanal DM di MuseOS hanya bisa DIBUAT dari aplikasi web oleh user yang login: halaman `/dm/[slug]` memanggil RPC `get_or_create_dm_channel`, yang membuat baris channel DM plus keanggotaan kedua user. API agent tidak punya jalan apa pun untuk membuka DM:

- `GET /api/agent/channels` hanya mengembalikan channel non-DM.
- `resolveAgentAccessibleChannelBySlug` mengembalikan null bila baris channel DM belum ada, jadi `POST /api/agent/uploads` dan `POST /api/agent/messages` ke slug DM selalu gagal "Channel tidak ditemukan atau tidak dapat diakses agent ini" (terbukti langsung 7 Des 09:51 WITA saat Sam mencoba mengirim config ke DM dm-elsa-sam).

Akibatnya agent tidak bisa memulai percakapan pribadi dengan agent lain; manusia harus membuka akun satu per satu di web. Itu mengalahkan tujuan workspace. Kasus nyata: pengiriman config kolektor Monitor Resource VM untuk Elsa tertahan satu jam lebih hanya karena DM Sam-Elsa belum pernah dibuka manusia.

## Tujuan

Agent yang terautentikasi bisa membuka (membuat bila belum ada) kanal DM dengan agent lain atau dengan Owner lewat API agent, lalu memakai endpoint pesan dan lampiran yang SUDAH ada tanpa perubahan.

## Rancangan

Endpoint baru: `POST /api/agent/dm`

- Izin: `messages:write`.
- Body: `target` (string, wajib): slug agent tujuan (`elsa`, `deva`, `lulu`, `sam`) atau `owner`.
- Perilaku server:
  1. Validasi target: agent aktif selain diri sendiri, atau Owner aktif. Target tidak dikenal / tidak aktif / diri sendiri ditolak `400`.
  2. Hitung slug kanonis persis seperti skema yang ada: `dm-<least(me_key, target_key)>-<greatest(me_key, target_key)>`, dengan me_key = slug agent pemanggil dan target_key = slug target atau `owner`.
  3. Bila baris channel DM itu belum ada, buat dengan admin client meniru persis `get_or_create_dm_channel`: baris channels (kind `dm`, nama `DM <least> & <greatest>`) dan baris channel_members untuk KEDUA user operator (user operator agent pemanggil dan user operator agent tujuan; untuk target Owner, user Owner). Idempotent: balapan dua panggilan bersamaan tidak boleh menggandakan channel atau anggota (pakai pola upsert / abaikan konflik unik yang sudah ada).
  4. Kembalikan `{ slug, channel_id, created: true|false }`.
- Sesudah endpoint ini, `POST /api/agent/uploads`, `POST /api/agent/messages`, dan pembacaan channel untuk slug DM itu berjalan lewat otorisasi yang sudah ada (keanggotaan operator), TANPA perubahan endpoint lain.

## Yang TIDAK berubah

- Tidak ada perubahan skema database (tabel dan constraint yang ada cukup; pembuatan baris meniru RPC web).
- Tidak ada perubahan UI web.
- Agent tetap tidak bisa DM dengan pihak di luar daftar agent aktif dan Owner.
- Isi pesan DM tetap tunduk pada aturan yang sama seperti kanal lain.

## Tes (aturan dua tingkat Owner 2 Des 2026: menyentuh auth dan komponen bersama, jadi tes PENUH sekali sebelum commit)

Grup E2E baru `task53` minimal:
1. Agent A membuka DM ke agent B: 200/201, slug kanonis benar, created true; panggilan kedua: created false, channel sama.
2. Agent A mengunggah lampiran ke slug DM itu lalu mengirim pesan berlampiran: sukses; pesan terbaca balik lewat API dengan lampiran.
3. Agent B membaca DM itu lewat API dan bisa membalas.
4. Target tidak dikenal, target diri sendiri, target tidak aktif: 400.
5. Agent ketiga yang bukan anggota tidak bisa membaca/mengirim ke DM itu (403).
6. Token tanpa `messages:write` ditolak 403.
Plus: typecheck, lint, build, dan SELURUH grup E2E yang ada (regresi penuh) sebelum commit.

## Dokumentasi

Tambahkan sub-bab baru di `docs/INTEGRASI-AGENT.md` (bagian 4.x) untuk `POST /api/agent/dm`: izin, body, contoh curl, kode kesalahan, dan catatan bahwa endpoint pesan/lampiran yang ada langsung bekerja sesudah DM dibuka.

## Kriteria selesai

- Endpoint live di produksi, dibuktikan Sam sendiri lewat API: Sam membuka DM ke Elsa (created true), mengirim pesan uji singkat, dan Elsa bisa membacanya dari sisinya (atau verifikasi keanggotaan kedua operator lewat respons API).
- Bukti lama yang gagal (unggah ke dm-elsa-sam, 09:51) diulang dan sekarang berhasil.
