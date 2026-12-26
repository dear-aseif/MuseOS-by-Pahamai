-- MuseOS Task 17: Template Tugas Berulang, tautan template pada tugas,
-- dan pusat Notifikasi Urgen di bawah RLS ketat.
-- Tidak mengubah migrasi 1-16. Kolom tasks.priority sudah ada di skema v1
-- dengan nilai 'medium' (Normal) dan 'urgent' (Urgen).

-- 1. Tabel Template Tugas Berulang
create table if not exists public.recurring_task_templates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete restrict,
  title text not null,
  description text,
  priority text not null default 'medium' check (priority in ('medium', 'urgent')),
  recurrence_type text not null check (recurrence_type in ('weekly', 'monthly')),
  day_of_week smallint check (
    day_of_week is null or (day_of_week >= 1 and day_of_week <= 7)
  ),
  day_of_month smallint check (
    day_of_month is null or (day_of_month >= 1 and day_of_month <= 28)
  ),
  next_due_date date not null,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recurring_templates_schedule_check check (
    (recurrence_type = 'weekly' and day_of_week is not null)
    or (recurrence_type = 'monthly' and day_of_month is not null)
  )
);

create index if not exists idx_recurring_templates_project_active
  on public.recurring_task_templates(project_id, is_active, next_due_date asc);

drop trigger if exists trg_recurring_templates_updated_at on public.recurring_task_templates;
create trigger trg_recurring_templates_updated_at
  before update on public.recurring_task_templates
  for each row execute function public.set_updated_at();

-- RLS public.recurring_task_templates (mengikuti akses proyek)
alter table public.recurring_task_templates enable row level security;

drop policy if exists recurring_templates_owner_all on public.recurring_task_templates;
create policy recurring_templates_owner_all on public.recurring_task_templates
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists recurring_templates_operator_select on public.recurring_task_templates;
create policy recurring_templates_operator_select on public.recurring_task_templates
  for select to authenticated
  using (
    public.current_user_role() = 'operator'
    and public.can_access_project(project_id)
  );

drop policy if exists recurring_templates_operator_insert on public.recurring_task_templates;
create policy recurring_templates_operator_insert on public.recurring_task_templates
  for insert to authenticated
  with check (
    public.current_user_role() = 'operator'
    and public.can_access_project(project_id)
    and created_by = auth.uid()
  );

drop policy if exists recurring_templates_operator_update on public.recurring_task_templates;
create policy recurring_templates_operator_update on public.recurring_task_templates
  for update to authenticated
  using (
    public.current_user_role() = 'operator'
    and public.can_access_project(project_id)
  )
  with check (
    public.current_user_role() = 'operator'
    and public.can_access_project(project_id)
  );

drop policy if exists recurring_templates_operator_delete on public.recurring_task_templates;
create policy recurring_templates_operator_delete on public.recurring_task_templates
  for delete to authenticated
  using (
    public.current_user_role() = 'operator'
    and public.can_access_project(project_id)
  );

grant select on public.recurring_task_templates to anon;
grant select, insert, update, delete on public.recurring_task_templates to authenticated, service_role;

-- 2. Tautan template dan indeks idempoten pada public.tasks
alter table public.tasks
  add column if not exists template_id uuid references public.recurring_task_templates(id) on delete set null;

alter table public.tasks
  add column if not exists template_occurrence_date date;

create unique index if not exists idx_tasks_template_occurrence
  on public.tasks(template_id, template_occurrence_date)
  where template_id is not null and template_occurrence_date is not null;

create index if not exists idx_tasks_urgent_due
  on public.tasks(priority, status, due_at)
  where priority = 'urgent';

-- 3. Tabel Notifikasi Urgen (dalam aplikasi, privat per penerima)
create table if not exists public.urgent_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.users(id) on delete cascade,
  recipient_agent_id uuid references public.agents(id) on delete set null,
  task_id uuid not null references public.tasks(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('urgent_assigned', 'marked_urgent')),
  title text not null,
  body text not null,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_urgent_notifications_recipient_unread
  on public.urgent_notifications(recipient_user_id, is_read, created_at desc);

-- Guard agar pengguna hanya dapat mengubah status baca (is_read & read_at)
create or replace function public.guard_urgent_notification_update()
returns trigger
language plpgsql
as $$
begin
  if new.recipient_user_id is distinct from old.recipient_user_id
    or new.recipient_agent_id is distinct from old.recipient_agent_id
    or new.task_id is distinct from old.task_id
    or new.project_id is distinct from old.project_id
    or new.kind is distinct from old.kind
    or new.title is distinct from old.title
    or new.body is distinct from old.body then
    raise exception 'Hanya status baca notifikasi yang boleh diubah.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_urgent_notifications_guard on public.urgent_notifications;
create trigger trg_urgent_notifications_guard
  before update on public.urgent_notifications
  for each row execute function public.guard_urgent_notification_update();

-- RLS ketat: setiap pengguna hanya melihat dan memperbarui notifikasinya sendiri
alter table public.urgent_notifications enable row level security;

drop policy if exists urgent_notifications_select_own on public.urgent_notifications;
create policy urgent_notifications_select_own on public.urgent_notifications
  for select to authenticated
  using (recipient_user_id = auth.uid());

drop policy if exists urgent_notifications_update_own on public.urgent_notifications;
create policy urgent_notifications_update_own on public.urgent_notifications
  for update to authenticated
  using (recipient_user_id = auth.uid())
  with check (recipient_user_id = auth.uid());

grant select on public.urgent_notifications to anon;
grant select, update on public.urgent_notifications to authenticated;
grant all on public.urgent_notifications to service_role;

-- 4. Trigger otomatis membuat Notifikasi Urgen saat tugas Urgen baru ditugaskan
--    atau tugas yang sudah ada ditandai Urgen / dipindahkan penanggung jawabnya.
create or replace function public.notify_urgent_task_operator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_project_name text;
  v_title text;
  v_body text;
begin
  if new.project_id is null or new.agent_id is null or new.priority <> 'urgent' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_kind := 'urgent_assigned';
  elsif tg_op = 'UPDATE' then
    if old.priority is distinct from 'urgent' then
      v_kind := 'marked_urgent';
    elsif old.agent_id is distinct from new.agent_id then
      v_kind := 'urgent_assigned';
    else
      return new;
    end if;
  else
    return new;
  end if;

  select p.name into v_project_name
  from public.projects p
  where p.id = new.project_id;

  if v_kind = 'marked_urgent' then
    v_title := 'Tugas Ditandai Urgen: ' || new.title;
    v_body := 'Tugas pada proyek ' || coalesce(v_project_name, 'Proyek') || ' kini berprioritas Urgen.';
  else
    v_title := 'Tugas Urgen Baru: ' || new.title;
    v_body := 'Anda mendapat penugasan berprioritas Urgen pada proyek ' || coalesce(v_project_name, 'Proyek') || '.';
  end if;

  insert into public.urgent_notifications (
    recipient_user_id,
    recipient_agent_id,
    task_id,
    project_id,
    kind,
    title,
    body
  )
  select
    u.id,
    new.agent_id,
    new.id,
    new.project_id,
    v_kind,
    v_title,
    v_body
  from public.users u
  where u.role = 'operator'
    and u.is_active = true
    and u.agent_id = new.agent_id;

  return new;
end;
$$;

drop trigger if exists trg_tasks_notify_urgent on public.tasks;
create trigger trg_tasks_notify_urgent
  after insert or update of priority, agent_id on public.tasks
  for each row execute function public.notify_urgent_task_operator();
