-- MuseOS keamanan lanjutan R-04 (audit Neon High 16 Des 2026): cabut sisa
-- grant TRUNCATE/TRIGGER/REFERENCES yang masih dipegang anon di 28 tabel
-- sesudah 20261216000700_security_r04_grants (migrasi itu hanya mencabut
-- SELECT anon). Dijalankan Owner di Supabase SQL Editor,
-- nama query: 20261219000200_revoke_anon_excess_grants
-- Idempoten: aman dijalankan ulang. Tidak mengubah data.
--
-- Kenapa tiga privilege ini berbahaya/berlebih:
-- - TRUNCATE tidak tunduk RLS: pemegangnya bisa mengosongkan tabel utuh.
-- - TRIGGER: membuat trigger di tabel orang lain (jalur eskalasi klasik).
-- - REFERENCES: membuat foreign key ke tabel yang tidak dimiliki.
-- Anon tidak butuh grant apa pun (form publik ditulis server-side,
-- akses lain lewat authenticated + RLS atau service_role).
-- Authenticated juga dicabut untuk tiga privilege yang sama: operator
-- hanya butuh SELECT/INSERT/UPDATE/DELETE yang dijaga RLS, PostgREST
-- tidak mengekspos TRUNCATE/TRIGGER/REFERENCES, dan tidak ada jalur
-- aplikasi yang membuat trigger/FK sebagai operator.
-- service_role TIDAK disentuh: server membutuhkannya.
--
-- Verifikasi sesudah jalan (harus 0 baris):
--   select grantee, privilege_type, count(*)
--   from information_schema.role_table_grants
--   where table_schema = 'public'
--     and grantee in ('anon', 'authenticated')
--     and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')
--   group by grantee, privilege_type;

begin;

revoke truncate, trigger, references
  on all tables in schema public from anon;
revoke truncate, trigger, references
  on all tables in schema public from authenticated;

-- Tabel baru jangan mewarisi lagi lewat default privileges Supabase.
-- Catatan: alter default privileges hanya berlaku untuk objek yang dibuat
-- role yang menjalankan perintah ini (postgres di SQL Editor), sesuai
-- jalur pembuatan tabel MuseOS selama ini.
alter default privileges in schema public
  revoke truncate, trigger, references on tables from anon;
alter default privileges in schema public
  revoke truncate, trigger, references on tables from authenticated;

commit;
