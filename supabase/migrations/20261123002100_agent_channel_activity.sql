-- MuseOS Task 24: Indikator Kehadiran dan Status Baca Agent di Chat
-- Membuat tabel public.agent_channel_activity beserta RLS ketat dan fungsi
-- bantuan pembacaan anggota agent per kanal tanpa service_role.
-- Tidak mengubah migrasi 1 sampai 20 maupun tabel lain.

create table if not exists public.agent_channel_activity (
  agent_id uuid not null references public.agents(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  last_read_message_id uuid null references public.messages(id) on delete set null,
  last_read_at timestamptz null,
  state text not null default 'idle'
    check (state in ('idle', 'reading', 'working')),
  state_detail text null
    check (state_detail is null or char_length(state_detail) <= 120),
  state_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (agent_id, channel_id)
);

create index if not exists idx_agent_channel_activity_channel_id
  on public.agent_channel_activity(channel_id);

alter table public.agent_channel_activity enable row level security;

-- Hanya pengguna aktif yang berhak mengakses kanal terkait (termasuk Owner
-- pada kanal yang bisa diaksesnya, dan tepat dua pihak untuk DM) yang boleh
-- membaca baris aktivitas agent pada kanal tersebut.
-- Tidak ada policy INSERT, UPDATE, atau DELETE untuk anon maupun authenticated;
-- seluruh penulisan hanya dilakukan server-side oleh endpoint API agent.
drop policy if exists agent_channel_activity_select on public.agent_channel_activity;
create policy agent_channel_activity_select on public.agent_channel_activity
  for select to authenticated
  using (public.can_access_channel(channel_id));

revoke all on public.agent_channel_activity from anon;
revoke insert, update, delete on public.agent_channel_activity from authenticated;
grant select on public.agent_channel_activity to authenticated;
grant all on public.agent_channel_activity to service_role;

-- Mengembalikan daftar agent_id yang berhak ditampilkan indikatornya pada
-- sebuah kanal untuk pengguna yang sedang masuk (tanpa mengekspos data user):
-- - Kanal DM: hanya agent milik pihak lawan bila pihak lawan adalah operator
--   (Owner tidak memiliki agent, sehingga DM dengan Owner mengembalikan kosong).
-- - Kanal workspace (general, division, project): agent milik seluruh operator
--   aktif yang menjadi anggota kanal tersebut.
create or replace function public.get_channel_member_agent_ids(p_channel_id uuid)
returns table (agent_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_kind text;
begin
  if not public.can_access_channel(p_channel_id) then
    return;
  end if;

  select c.kind
    into v_kind
  from public.channels c
  where c.id = p_channel_id
    and c.is_archived = false
  limit 1;

  if v_kind is null then
    return;
  end if;

  if v_kind = 'dm' then
    return query
    select distinct u.agent_id
    from public.channel_members cm
    join public.users u on u.id = cm.user_id
    where cm.channel_id = p_channel_id
      and cm.user_id <> auth.uid()
      and u.role = 'operator'
      and u.is_active = true
      and u.agent_id is not null;
  else
    return query
    select distinct u.agent_id
    from public.channel_members cm
    join public.users u on u.id = cm.user_id
    where cm.channel_id = p_channel_id
      and u.role = 'operator'
      and u.is_active = true
      and u.agent_id is not null;
  end if;
end;
$$;

revoke all on function public.get_channel_member_agent_ids(uuid) from public, anon;
grant execute on function public.get_channel_member_agent_ids(uuid) to authenticated;
