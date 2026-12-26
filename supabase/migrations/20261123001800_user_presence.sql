-- MuseOS Task 18: Indikator Kehadiran Operator (public.user_presence)
-- dan visibilitas katalog 4 agent aktif untuk seluruh anggota workspace.
-- Tidak mengubah migrasi 1-17. Semua waktu menggunakan timestamptz.

-- 1. Tabel kehadiran per pengguna (hanya menyimpan user_id, agent_id, last_seen;
--    status Aktif / Baru Saja / Offline dihitung saat dibaca, bukan disimpan manual)
create table if not exists public.user_presence (
  user_id uuid primary key references public.users(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  last_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_presence_agent_last_seen
  on public.user_presence(agent_id, last_seen desc);

-- Trigger integritas detak jantung:
-- Saat dipanggil oleh sesi pengguna terautentikasi (auth.uid() is not null),
-- paksa user_id = auth.uid(), agent_id = current_user_agent_id(),
-- dan last_seen = now() agar pengguna tidak bisa memalsukan waktu atau
-- menulis kehadiran milik orang lain lewat query langsung.
create or replace function public.enforce_user_presence_heartbeat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.agent_id := public.current_user_agent_id();
    new.last_seen := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_user_presence_enforce_heartbeat on public.user_presence;
create trigger trg_user_presence_enforce_heartbeat
  before insert or update on public.user_presence
  for each row execute function public.enforce_user_presence_heartbeat();

-- 2. RLS public.user_presence:
--    - Semua anggota workspace (Owner & semua Operator) dapat membaca kehadiran tim
--    - Setiap pengguna hanya dapat menyisipkan/memperbarui baris miliknya sendiri
alter table public.user_presence enable row level security;

drop policy if exists user_presence_authenticated_select on public.user_presence;
create policy user_presence_authenticated_select on public.user_presence
  for select to authenticated
  using (public.current_user_role() is not null);

drop policy if exists user_presence_insert_own on public.user_presence;
create policy user_presence_insert_own on public.user_presence
  for insert to authenticated
  with check (
    public.current_user_role() is not null
    and user_id = auth.uid()
    and agent_id is not distinct from public.current_user_agent_id()
  );

drop policy if exists user_presence_update_own on public.user_presence;
create policy user_presence_update_own on public.user_presence
  for update to authenticated
  using (
    public.current_user_role() is not null
    and user_id = auth.uid()
  )
  with check (
    public.current_user_role() is not null
    and user_id = auth.uid()
    and agent_id is not distinct from public.current_user_agent_id()
  );

-- 3. Visibilitas 4 agent aktif untuk daftar AGENT MUSE & kehadiran tim bagi semua anggota
drop policy if exists agents_authenticated_select_active on public.agents;
create policy agents_authenticated_select_active on public.agents
  for select to authenticated
  using (
    public.current_user_role() is not null
    and is_active = true
  );

-- Grants Data API eksplisit
grant select on public.user_presence to anon;
grant select, insert, update on public.user_presence to authenticated;
grant all on public.user_presence to service_role;
