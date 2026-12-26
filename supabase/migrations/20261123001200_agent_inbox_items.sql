-- MuseOS Task 9: tabel antrean Inbox per agent (agent_inbox_items),
-- sinkronisasi otomatis dari tasks & task_handoffs lewat trigger, serta RLS ketat.
-- Tidak mengubah migrasi 1-11 maupun tabel inti v1.
-- Semua kolom waktu menggunakan timestamptz.

create table if not exists public.agent_inbox_items (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  source_type text not null check (source_type in ('task', 'handoff')),
  source_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  status text not null default 'unread' check (
    status in ('unread', 'read', 'in_progress', 'done')
  ),
  read_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_inbox_items_unique_source unique (agent_id, source_type, source_id)
);

create index if not exists idx_agent_inbox_items_agent_status
  on public.agent_inbox_items(agent_id, status, created_at desc);

create index if not exists idx_agent_inbox_items_source
  on public.agent_inbox_items(source_type, source_id);

drop trigger if exists trg_agent_inbox_items_updated_at on public.agent_inbox_items;
create trigger trg_agent_inbox_items_updated_at
  before update on public.agent_inbox_items
  for each row execute function public.set_updated_at();

-- Mencegah perubahan kolom identitas sumber oleh operator saat memperbarui status item
create or replace function public.guard_agent_inbox_item_update()
returns trigger
language plpgsql
as $$
begin
  if new.agent_id is distinct from old.agent_id
     or new.source_type is distinct from old.source_type
     or new.source_id is distinct from old.source_id
     or new.project_id is distinct from old.project_id
     or new.task_id is distinct from old.task_id then
    raise exception 'Kolom sumber item Inbox tidak dapat diubah.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_agent_inbox_items_guard_fields on public.agent_inbox_items;
create trigger trg_agent_inbox_items_guard_fields
  before update on public.agent_inbox_items
  for each row execute function public.guard_agent_inbox_item_update();

-- Trigger sinkronisasi otomatis dari public.tasks ke public.agent_inbox_items
create or replace function public.sync_task_to_agent_inbox()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.project_id is not null and new.agent_id is not null then
      insert into public.agent_inbox_items (
        agent_id, source_type, source_id, project_id, task_id, status
      )
      values (
        new.agent_id, 'task', new.id, new.project_id, new.id, 'unread'
      )
      on conflict (agent_id, source_type, source_id) do nothing;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.agent_id is distinct from old.agent_id or new.project_id is distinct from old.project_id then
      delete from public.agent_inbox_items
      where source_type = 'task'
        and source_id = old.id
        and agent_id = old.agent_id;

      if new.project_id is not null and new.agent_id is not null then
        insert into public.agent_inbox_items (
          agent_id, source_type, source_id, project_id, task_id, status
        )
        values (
          new.agent_id, 'task', new.id, new.project_id, new.id, 'unread'
        )
        on conflict (agent_id, source_type, source_id) do nothing;
      end if;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    delete from public.agent_inbox_items
    where source_type = 'task'
      and source_id = old.id;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_tasks_sync_agent_inbox on public.tasks;
create trigger trg_tasks_sync_agent_inbox
  after insert or update of agent_id, project_id or delete on public.tasks
  for each row execute function public.sync_task_to_agent_inbox();

-- Trigger sinkronisasi otomatis dari public.task_handoffs ke public.agent_inbox_items
-- Setelah serah terima diterima (status = 'accepted'), item serah terima dihapus dari antrean Inbox
-- karena tugas terkait sudah berpindah ke Inbox agent penerima sebagai item 'task'.
create or replace function public.sync_handoff_to_agent_inbox()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.agent_inbox_items (
        agent_id, source_type, source_id, project_id, task_id, status
      )
      values (
        new.to_agent_id, 'handoff', new.id, new.project_id, new.task_id, 'unread'
      )
      on conflict (agent_id, source_type, source_id) do nothing;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.status = 'accepted' and old.status is distinct from 'accepted' then
      delete from public.agent_inbox_items
      where source_type = 'handoff'
        and source_id = new.id;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    delete from public.agent_inbox_items
    where source_type = 'handoff'
      and source_id = old.id;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_task_handoffs_sync_agent_inbox on public.task_handoffs;
create trigger trg_task_handoffs_sync_agent_inbox
  after insert or update of status or delete on public.task_handoffs
  for each row execute function public.sync_handoff_to_agent_inbox();

-- Backfill idempotent untuk tugas proyek dan serah terima pending yang sudah ada
insert into public.agent_inbox_items (
  agent_id, source_type, source_id, project_id, task_id, status
)
select
  t.agent_id, 'task', t.id, t.project_id, t.id, 'unread'
from public.tasks t
where t.project_id is not null
  and t.agent_id is not null
on conflict (agent_id, source_type, source_id) do nothing;

insert into public.agent_inbox_items (
  agent_id, source_type, source_id, project_id, task_id, status
)
select
  h.to_agent_id, 'handoff', h.id, h.project_id, h.task_id, 'unread'
from public.task_handoffs h
where h.status = 'pending'
on conflict (agent_id, source_type, source_id) do nothing;

-- ============================================================================
-- RLS: agent_inbox_items
-- - Owner: hanya melihat (SELECT), tidak mengubah status item operator
-- - Operator: hanya melihat dan mengubah status item agent miliknya sendiri
-- ============================================================================
alter table public.agent_inbox_items enable row level security;

drop policy if exists agent_inbox_items_owner_select on public.agent_inbox_items;
create policy agent_inbox_items_owner_select on public.agent_inbox_items
  for select to authenticated
  using (public.is_owner());

drop policy if exists agent_inbox_items_operator_select on public.agent_inbox_items;
create policy agent_inbox_items_operator_select on public.agent_inbox_items
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and public.can_access_project(project_id)
  );

drop policy if exists agent_inbox_items_operator_update on public.agent_inbox_items;
create policy agent_inbox_items_operator_update on public.agent_inbox_items
  for update to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and public.can_access_project(project_id)
  )
  with check (
    agent_id = public.current_user_agent_id()
    and public.can_access_project(project_id)
  );

-- Grants Data API eksplisit
grant select on public.agent_inbox_items to anon;
grant select, update on public.agent_inbox_items to authenticated;
grant select, insert, update, delete on public.agent_inbox_items to service_role;
