-- MuseOS Task 7: tabel serah terima tugas (task_handoffs) dan garis waktu proyek (project_activities)
-- Tidak mengubah migrasi 1-9 maupun tabel inti v1.
-- Semua kolom waktu menggunakan timestamptz.

-- 1. Tabel serah terima tugas (handoff) antar agent di dalam proyek
create table if not exists public.task_handoffs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  from_agent_id uuid not null references public.agents(id) on delete restrict,
  to_agent_id uuid not null references public.agents(id) on delete restrict,
  note text,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_by_user_id uuid references public.users(id) on delete set null,
  accepted_by_user_id uuid references public.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_handoffs_distinct_agents check (from_agent_id <> to_agent_id)
);

-- 2. Tabel garis waktu aktivitas proyek
create table if not exists public.project_activities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  actor_agent_id uuid references public.agents(id) on delete set null,
  event_type text not null,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_task_handoffs_project_created
  on public.task_handoffs(project_id, created_at desc);
create index if not exists idx_task_handoffs_task_created
  on public.task_handoffs(task_id, created_at desc);
create index if not exists idx_project_activities_project_created
  on public.project_activities(project_id, created_at desc);

drop trigger if exists trg_task_handoffs_updated_at on public.task_handoffs;
create trigger trg_task_handoffs_updated_at
  before update on public.task_handoffs
  for each row execute function public.set_updated_at();

-- Aktifkan RLS
alter table public.task_handoffs enable row level security;
alter table public.project_activities enable row level security;

-- ============================================================================
-- RLS: task_handoffs
-- ============================================================================
drop policy if exists task_handoffs_owner_all on public.task_handoffs;
create policy task_handoffs_owner_all on public.task_handoffs
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists task_handoffs_operator_select on public.task_handoffs;
create policy task_handoffs_operator_select on public.task_handoffs
  for select to authenticated
  using (public.can_access_project(project_id));

drop policy if exists task_handoffs_operator_insert on public.task_handoffs;
create policy task_handoffs_operator_insert on public.task_handoffs
  for insert to authenticated
  with check (
    public.can_access_project(project_id)
    and created_by_user_id = auth.uid()
    and status = 'pending'
    and accepted_by_user_id is null
    and accepted_at is null
  );

drop policy if exists task_handoffs_operator_accept on public.task_handoffs;
create policy task_handoffs_operator_accept on public.task_handoffs
  for update to authenticated
  using (
    public.can_access_project(project_id)
    and to_agent_id = public.current_user_agent_id()
    and status = 'pending'
  )
  with check (
    public.can_access_project(project_id)
    and to_agent_id = public.current_user_agent_id()
    and status = 'accepted'
    and accepted_by_user_id = auth.uid()
    and accepted_at is not null
  );

-- ============================================================================
-- RLS: project_activities (append-only untuk operator)
-- ============================================================================
drop policy if exists project_activities_owner_all on public.project_activities;
create policy project_activities_owner_all on public.project_activities
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists project_activities_operator_select on public.project_activities;
create policy project_activities_operator_select on public.project_activities
  for select to authenticated
  using (public.can_access_project(project_id));

drop policy if exists project_activities_operator_insert on public.project_activities;
create policy project_activities_operator_insert on public.project_activities
  for insert to authenticated
  with check (
    public.can_access_project(project_id)
    and actor_user_id = auth.uid()
    and (
      actor_agent_id is null
      or actor_agent_id = public.current_user_agent_id()
    )
  );

-- ============================================================================
-- RLS tambahan untuk membaca nama/peran pelaku pada garis waktu proyek
-- ============================================================================
create or replace function public.is_actor_in_accessible_project(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and exists (
      select 1
      from public.project_activities pa
      where pa.actor_user_id = p_user_id
        and public.can_access_project(pa.project_id)
    );
$$;

drop policy if exists users_operator_select_project_actors on public.users;
create policy users_operator_select_project_actors on public.users
  for select to authenticated
  using (public.is_actor_in_accessible_project(id));

-- Grants Data API eksplisit untuk kedua tabel baru
grant select on public.task_handoffs, public.project_activities to anon;
grant select, insert, update, delete on public.task_handoffs, public.project_activities to authenticated, service_role;
