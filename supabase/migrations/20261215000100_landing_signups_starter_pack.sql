-- MuseOS: pilihan minat Starter Pack pada formulir peminat halaman depan.
-- Menambah nilai 'starter_pack' ke batasan interest public.landing_signups
-- supaya tombol Minta Akses kartu Starter Pack dapat tersimpan.
--
-- URUTAN WAJIB: migrasi ini dijalankan Owner di Supabase SEBELUM versi
-- landing berkartu Starter Pack live. Bila kartu live lebih dulu, kiriman
-- formulir dengan interest starter_pack akan ditolak batasan lama.

alter table public.landing_signups
  drop constraint if exists landing_signups_interest_check;

alter table public.landing_signups
  add constraint landing_signups_interest_check
  check (interest in ('coba_gratis', 'dibantu_pasang', 'kabari_versi_pro', 'starter_pack'));
