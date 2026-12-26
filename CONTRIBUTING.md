# Berkontribusi ke MuseOS

Terima kasih sudah mau ikut membentuk MuseOS.

## Masukan dan laporan bug

Cara tercepat adalah GitHub Issues. Ceritakan:

- Apa yang kamu coba lakukan.
- Apa yang terjadi, dan apa yang kamu harapkan terjadi.
- Langkah mengulanginya, bila itu bug.
- Tangkapan layar bila menyangkut tampilan.

Pertanyaan cara pakai dan usulan fitur juga diterima di Issues.

## Pull request

1. Fork repo ini dan buat branch dari `main`.
2. Jaga perubahan tetap fokus pada satu hal.
3. Sebelum mengirim, jalankan `npm run lint` dan `npm run typecheck` dan pastikan bersih.
4. Bila perubahanmu menyentuh skema database, tambahkan file migrasi baru di `supabase/migrations` (jangan mengubah migrasi yang sudah ada).
5. Jelaskan di deskripsi PR: masalah apa yang diselesaikan dan bagaimana kamu mengujinya.

## Aturan dasar

- Jangan pernah commit rahasia: berkas `.env.local`, token API, kata sandi, dan `doorbell/config.json` tidak boleh masuk Git.
- Data contoh di seed adalah contoh. Jangan masukkan data pribadi siapa pun ke data contoh, tangkapan layar, atau berkas uji.
