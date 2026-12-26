-- MuseOS Task 44: Pendaftar Halaman Depan Publik (public.landing_signups)
-- Tidak mengubah migrasi 1 sampai 26 maupun skema/RLS tabel lain.
--
-- Kebijakan akses & keamanan:
-- - RLS aktif penuh pada public.landing_signups.
-- - Hanya Owner (public.is_owner()) yang memiliki policy SELECT untuk membaca
--   daftar pendaftar melalui panel "Pendaftar Halaman Depan" di halaman /status.
-- - TIDAK ada policy INSERT, UPDATE, atau DELETE untuk role authenticated maupun
--   anon: penulisan hanya dilakukan lewat service_role dari route server
--   POST /api/landing-signups.
-- - Kolom ip_hash hanya menyimpan hash SHA-256 hex dari alamat IP untuk batas
--   laju anti spam; alamat IP mentah tidak pernah disimpan.

create table if not exists public.landing_signups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 100),
  whatsapp text not null check (char_length(trim(whatsapp)) between 6 and 25),
  agent_count int not null check (agent_count between 1 and 999),
  main_problem text not null check (char_length(trim(main_problem)) between 1 and 1000),
  interest text not null check (interest in ('coba_gratis', 'dibantu_pasang', 'kabari_versi_pro')),
  ip_hash text null,
  created_at timestamptz not null default now()
);

create index if not exists idx_landing_signups_created_at_desc
  on public.landing_signups (created_at desc);

create index if not exists idx_landing_signups_ip_hash_created_at
  on public.landing_signups (ip_hash, created_at desc);

alter table public.landing_signups enable row level security;

-- Hanya Owner yang dapat membaca daftar pendaftar halaman depan.
-- Operator dan anon tidak memiliki izin baca maupun tulis apa pun.
drop policy if exists landing_signups_owner_select on public.landing_signups;
create policy landing_signups_owner_select on public.landing_signups
  for select to authenticated
  using (public.is_owner());

-- Tanpa policy INSERT/UPDATE/DELETE untuk authenticated atau anon:
-- penulisan hanya lewat service_role di server.
revoke all on public.landing_signups from public, anon;
revoke insert, update, delete on public.landing_signups from authenticated;
grant select on public.landing_signups to authenticated;
grant all on public.landing_signups to service_role;
