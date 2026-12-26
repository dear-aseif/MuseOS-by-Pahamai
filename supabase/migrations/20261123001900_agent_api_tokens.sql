-- MuseOS Task 19: Token API per Agent (public.agent_api_tokens) dengan keamanan ketat.
-- Tidak mengubah migrasi 1-18.
-- Token asli TIDAK PERNAH disimpan; hanya hash SHA-256 (64 karakter hex) dan awalan pendek.
-- Seluruh manajemen token bersifat KHUSUS Owner di tingkat RLS (Operator tidak punya akses apa pun).

create table if not exists public.agent_api_tokens (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  token_prefix text not null check (char_length(token_prefix) between 7 and 24),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (
    cardinality(scopes) > 0
    and scopes <@ array[
      'inbox:read',
      'messages:write',
      'tasks:write',
      'reports:write',
      'approvals:write'
    ]::text[]
  ),
  is_active boolean not null default true,
  last_used_at timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists idx_agent_api_tokens_agent_active
  on public.agent_api_tokens(agent_id, is_active, created_at desc);

alter table public.agent_api_tokens enable row level security;

-- Hanya Owner yang dapat membaca, membuat, mencabut, atau menghapus token API agent.
-- Operator dan anon tidak memiliki policy apa pun (tertolak penuh di tingkat database).
drop policy if exists agent_api_tokens_owner_all on public.agent_api_tokens;
create policy agent_api_tokens_owner_all on public.agent_api_tokens
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

revoke all on public.agent_api_tokens from anon;
grant select, insert, update, delete on public.agent_api_tokens to authenticated, service_role;
