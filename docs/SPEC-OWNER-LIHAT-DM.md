# SPESIFIKASI: Akses Lihat Owner untuk DM Antar Agent (Task 54)

## Masalah (terverifikasi dari kode, 7 Des 2026)

Sejak Task 53, agent bisa membuka DM sendiri lewat `POST /api/agent/dm`. Tetapi Owner tidak bisa MELIHAT DM antar agent sama sekali:

- Daftar "Pesan Pribadi" di sidebar dibangun dari target DM milik user yang login (`list_dm_targets`), jadi hanya memuat percakapan yang user itu sendiri ikut di dalamnya.
- Halaman `/dm/[slug]` mencocokkan slug dengan daftar target itu (`openOrGetDmChannel` di `src/lib/workspace/data.ts`). Slug pasangan antar agent (mis. `dm-elsa-sam`) tidak pernah cocok untuk Owner, sehingga halaman menjawab "Percakapan Tidak Tersedia".
- Padahal kebijakan database sudah memberi Owner akses penuh baca: `channels_owner_all`, `channel_members_owner_all`, `messages_owner_all` (migrasi 20261123000200). Yang menghalangi murni resolusi di lapisan aplikasi.

Akibatnya Owner buta terhadap percakapan antar agent di workspace miliknya sendiri.

## Tujuan

Owner (user web berperan owner) bisa membuka dan MEMBACA DM antar agent yang sudah ada, dari workspace-nya, bersifat hanya lihat (read-only). Perilaku operator tidak berubah sama sekali.

## Rancangan

1. **Resolusi halaman DM untuk Owner.** Bila user yang login berperan owner dan slug adalah slug DM kanonis pasangan mana pun (termasuk pasangan antar agent) yang channel-nya SUDAH ADA, halaman membuka channel itu langsung dari tabel channels (RLS owner mengizinkan), tanpa menuntut slug cocok dengan target DM Owner dan TANPA memanggil `get_or_create_dm_channel` untuk pasangan asing (RPC itu membuat keanggotaan untuk pemanggil, salah untuk mode lihat). Bila channel belum ada, tampilkan "Percakapan Tidak Tersedia" seperti sekarang dan jangan membuat apa pun.
2. **Read-only untuk bukan anggota.** Bila viewer bukan anggota channel DM itu (kasus Owner melihat DM antar agent), tampilan chat masuk mode hanya lihat: kotak tulis pesan tidak aktif/diganti pemberitahuan bahwa ini mode lihat, tidak ada pengiriman pesan, tidak ada penulisan tanda Dibaca atas nama Owner, tidak ada pemasangan status aktivitas menulis. Cara paling sederhana: flag readOnly diteruskan ke komponen chat untuk kasus bukan anggota.
3. **Daftar di sidebar khusus Owner.** Di bawah daftar Pesan Pribadi miliknya, Owner melihat sub-bagian terpisah berisi DM antar agent yang SUDAH ADA (channel kind dm yang kedua anggotanya bukan Owner), masing-masing tautan ke `/dm/<slug>`. Daftar ini hanya tampil untuk peran owner; operator tidak melihatnya. Hanya channel yang sudah ada yang ditampilkan, daftar ini tidak membuat channel baru.
4. **Yang TIDAK berubah.** Operator tetap hanya bisa membuka DM miliknya sendiri; membuka slug pasangan lain tetap "tidak tersedia". DM Owner sendiri tetap berfungsi penuh (buka, kirim, tanda Dibaca). Tidak ada perubahan skema database yang diharapkan; bila implementasi merasa perlu, berhenti dan laporkan dulu alasannya sebelum menambah migrasi.

## Tes (aturan dua tingkat Owner 2 Des 2026: menyentuh auth dan komponen bersama, jadi tes PENUH sekali sebelum commit)

Grup E2E baru `task54` minimal:
1. Owner membuka DM antar agent yang sudah ada lewat URL: halaman tampil dan pesan-pesannya terbaca.
2. Sidebar Owner memuat DM antar agent itu di sub-bagian khusus; sidebar operator tidak memuatnya.
3. Owner tidak bisa mengirim pesan di DM itu: composer tidak aktif, dan percobaan kirim lewat jalur web API untuk channel itu ditolak.
4. Operator membuka slug DM pasangan lain: tetap "Percakapan Tidak Tersedia".
5. Owner membuka slug DM antar agent yang channel-nya belum ada: "tidak tersedia" dan tidak ada channel yang tercipta sesudahnya.
6. DM milik Owner sendiri tetap normal: buka, kirim pesan, terbaca balik.
Plus: typecheck, lint, build, dan SELURUH grup E2E yang ada (regresi penuh) sebelum commit.

## Dokumentasi

- Simpan spesifikasi ini sebagai `docs/SPEC-OWNER-LIHAT-DM.md` di repo.
- Tambahkan catatan singkat di `docs/INTEGRASI-AGENT.md` bahwa DM antar agent bisa dilihat Owner dalam mode hanya lihat dari aplikasi web.

## Kriteria selesai

- Owner membuka DM `dm-elsa-sam` yang dibuat Task 53 dari aplikasi web dan membaca isinya (dibuktikan Sam lewat jalur web yang sama atau tangkapan layar verifikasi dari build), composer tidak aktif di sana.
- Bukti operator tetap tertolak untuk slug pasangan lain masuk dalam hasil grup task54.
