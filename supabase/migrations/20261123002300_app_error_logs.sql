-- MuseOS Task 36: Catatan Error Server (public.app_error_logs)
-- Tidak mengubah migrasi 1 sampai 22 maupun skema/RLS tabel lain.
--
-- Kebijakan akses & keamanan:
-- - RLS aktif penuh pada public.app_error_logs.
-- - Hanya Owner (public.is_owner()) yang memiliki policy SELECT untuk melihat
--   catatan error melalui panel "Error Terbaru" di halaman /status.
-- - TIDAK ada policy INSERT, UPDATE, atau DELETE untuk role authenticated maupun
--   anon:
--   * Penulisan log hanya dilakukan dari server memakai service_role (melewati RLS).
--   * Penghapusan / pembersihan log hanya dilakukan secara manual oleh Owner
--     melalui SQL Editor.
-- - Kolom detail TIDAK boleh menyimpan header Authorization, token, password,
--   kunci rahasia, maupun isi body request mentah.

create table if not exists public.app_error_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null check (source in ('agent_api', 'web_api', 'web_page', 'other')),
  route text not null check (char_length(route) <= 300),
  message text not null check (char_length(message) <= 2000),
  detail text null check (detail is null or char_length(detail) <= 4000),
  status_code int null,
  agent_id uuid null references public.agents(id) on delete set null,
  user_id uuid null references public.users(id) on delete set null
);

create index if not exists idx_app_error_logs_created_at_desc
  on public.app_error_logs (created_at desc);

alter table public.app_error_logs enable row level security;

-- Hanya Owner yang dapat membaca catatan error server.
-- Operator dan anon tidak memiliki izin baca maupun tulis apa pun.
drop policy if exists app_error_logs_owner_select on public.app_error_logs;
create policy app_error_logs_owner_select on public.app_error_logs
  for select to authenticated
  using (public.is_owner());

-- Tanpa policy INSERT/UPDATE/DELETE untuk authenticated atau anon:
-- penulisan hanya lewat service_role di server, penghapusan manual oleh Owner via SQL Editor.
revoke all on public.app_error_logs from anon;
revoke insert, update, delete on public.app_error_logs from authenticated;
grant select on public.app_error_logs to authenticated;
grant all on public.app_error_logs to service_role;
