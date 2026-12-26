-- MuseOS Task 37: Masa Berlaku Token API Agent dan Batas Kecepatan Permintaan
-- Tidak mengubah migrasi 1 sampai 23 maupun RLS tabel lain.
--
-- Kebijakan akses & keamanan:
-- - Kolom expires_at pada public.agent_api_tokens bersifat opsional (null = tanpa batas)
--   sehingga seluruh token lama tetap berlaku tanpa batas.
-- - RLS aktif penuh pada public.agent_api_rate_limits.
-- - TIDAK ada policy SELECT, INSERT, UPDATE, atau DELETE untuk role authenticated
--   maupun anon:
--   * Tabel ini khusus diakses dari sisi server memakai service_role (melewati RLS)
--     untuk menghitung kuota jendela tetap per token agent.
-- - Fungsi public.increment_agent_rate_limit bersifat security definer dan seluruh
--   hak eksekusinya dicabut dari public, anon, serta authenticated; hanya service_role
--   yang berhak memanggilnya.

alter table public.agent_api_tokens
  add column if not exists expires_at timestamptz null;

create table if not exists public.agent_api_rate_limits (
  token_id uuid not null references public.agent_api_tokens(id) on delete cascade,
  window_start timestamptz not null,
  request_count int not null default 0,
  primary key (token_id, window_start)
);

alter table public.agent_api_rate_limits enable row level security;

-- Tanpa policy apa pun untuk authenticated atau anon: akses hanya lewat service_role di server.
revoke all on public.agent_api_rate_limits from public, anon, authenticated;
grant all on public.agent_api_rate_limits to service_role;

create or replace function public.increment_agent_rate_limit(
  p_token_id uuid,
  p_window_start timestamptz
)
returns int
language sql
security definer
set search_path = public
as $$
  insert into public.agent_api_rate_limits (token_id, window_start, request_count)
  values (p_token_id, p_window_start, 1)
  on conflict (token_id, window_start)
  do update set request_count = public.agent_api_rate_limits.request_count + 1
  returning request_count;
$$;

revoke all on function public.increment_agent_rate_limit(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.increment_agent_rate_limit(uuid, timestamptz) to service_role;
