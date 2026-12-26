-- MuseOS Row Level Security (RLS) Policies v1
-- Aturan:
-- 1. Owner (role = 'owner') membaca dan menulis semua data pada semua tabel.
-- 2. Operator (role = 'operator') terikat pada satu agent (users.agent_id),
--    hanya boleh membaca/menulis data divisinya sendiri dan channel proyek yang ia ikuti.
-- 3. Akses anonim (anon) ditolak pada seluruh tabel.

-- Helper functions SECURITY DEFINER untuk menghindari rekursi RLS
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.role
  from public.users u
  where u.id = auth.uid()
    and u.is_active = true
  limit 1;
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'owner', false);
$$;

create or replace function public.current_user_agent_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.agent_id
  from public.users u
  where u.id = auth.uid()
    and u.is_active = true
  limit 1;
$$;

create or replace function public.is_channel_member(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.channel_members cm
    where cm.channel_id = p_channel_id
      and cm.user_id = auth.uid()
  );
$$;

create or replace function public.can_access_channel(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.channels c
      where c.id = p_channel_id
        and (
          (c.kind = 'division' and c.agent_id = public.current_user_agent_id())
          or (c.kind = 'project' and public.is_channel_member(c.id))
        )
    );
$$;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.projects p
      where p.id = p_project_id
        and (
          p.lead_agent_id = public.current_user_agent_id()
          or exists (
            select 1
            from public.channels c
            join public.channel_members cm on cm.channel_id = c.id
            where c.project_id = p.id
              and c.kind = 'project'
              and cm.user_id = auth.uid()
          )
        )
    );
$$;

create or replace function public.can_access_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.tasks t
      where t.id = p_task_id
        and (
          t.agent_id = public.current_user_agent_id()
          or (t.project_id is not null and public.can_access_project(t.project_id))
        )
    );
$$;

-- Trigger pengaman agar Operator tidak dapat mengubah role, agent_id, atau status aktifnya sendiri
create or replace function public.prevent_operator_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.role is distinct from old.role then
      raise exception 'Operator tidak diizinkan mengubah role akun.';
    end if;
    if new.agent_id is distinct from old.agent_id then
      raise exception 'Operator tidak diizinkan mengubah ikatan agent.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Operator tidak diizinkan mengubah status aktif akun.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_users_prevent_escalation on public.users;
create trigger trg_users_prevent_escalation
  before update on public.users
  for each row execute function public.prevent_operator_privilege_escalation();

-- Aktifkan RLS pada seluruh 14 tabel
alter table public.agents enable row level security;
alter table public.users enable row level security;
alter table public.projects enable row level security;
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_history enable row level security;
alter table public.approvals enable row level security;
alter table public.files enable row level security;
alter table public.daily_reports enable row level security;
alter table public.api_tokens enable row level security;
alter table public.audit_logs enable row level security;

-- ============================================================================
-- 1. agents
-- ============================================================================
drop policy if exists agents_owner_all on public.agents;
create policy agents_owner_all on public.agents
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists agents_operator_select_own on public.agents;
create policy agents_operator_select_own on public.agents
  for select to authenticated
  using (id = public.current_user_agent_id());

-- ============================================================================
-- 2. users
-- ============================================================================
drop policy if exists users_owner_all on public.users;
create policy users_owner_all on public.users
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists users_operator_select_scoped on public.users;
create policy users_operator_select_scoped on public.users
  for select to authenticated
  using (
    id = auth.uid()
    or agent_id = public.current_user_agent_id()
    or exists (
      select 1
      from public.channel_members cm_target
      join public.channel_members cm_self
        on cm_self.channel_id = cm_target.channel_id
      join public.channels c
        on c.id = cm_target.channel_id
      where cm_target.user_id = users.id
        and cm_self.user_id = auth.uid()
        and c.kind = 'project'
    )
  );

drop policy if exists users_operator_update_self on public.users;
create policy users_operator_update_self on public.users
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = 'operator'
    and agent_id = public.current_user_agent_id()
  );

-- ============================================================================
-- 3. projects
-- ============================================================================
drop policy if exists projects_owner_all on public.projects;
create policy projects_owner_all on public.projects
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists projects_operator_select on public.projects;
create policy projects_operator_select on public.projects
  for select to authenticated
  using (public.can_access_project(id));

drop policy if exists projects_operator_insert_division on public.projects;
create policy projects_operator_insert_division on public.projects
  for insert to authenticated
  with check (
    lead_agent_id = public.current_user_agent_id()
    and created_by = auth.uid()
  );

drop policy if exists projects_operator_update_division on public.projects;
create policy projects_operator_update_division on public.projects
  for update to authenticated
  using (lead_agent_id = public.current_user_agent_id())
  with check (lead_agent_id = public.current_user_agent_id());

-- ============================================================================
-- 4. channels
-- ============================================================================
drop policy if exists channels_owner_all on public.channels;
create policy channels_owner_all on public.channels
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists channels_operator_select on public.channels;
create policy channels_operator_select on public.channels
  for select to authenticated
  using (public.can_access_channel(id));

drop policy if exists channels_operator_insert_division on public.channels;
create policy channels_operator_insert_division on public.channels
  for insert to authenticated
  with check (
    kind = 'division'
    and agent_id = public.current_user_agent_id()
    and created_by = auth.uid()
  );

drop policy if exists channels_operator_update_division on public.channels;
create policy channels_operator_update_division on public.channels
  for update to authenticated
  using (
    kind = 'division'
    and agent_id = public.current_user_agent_id()
  )
  with check (
    kind = 'division'
    and agent_id = public.current_user_agent_id()
  );

-- ============================================================================
-- 5. channel_members
-- ============================================================================
drop policy if exists channel_members_owner_all on public.channel_members;
create policy channel_members_owner_all on public.channel_members
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists channel_members_operator_select on public.channel_members;
create policy channel_members_operator_select on public.channel_members
  for select to authenticated
  using (public.can_access_channel(channel_id));

drop policy if exists channel_members_operator_update_read on public.channel_members;
create policy channel_members_operator_update_read on public.channel_members
  for update to authenticated
  using (
    user_id = auth.uid()
    and public.can_access_channel(channel_id)
  )
  with check (
    user_id = auth.uid()
    and public.can_access_channel(channel_id)
  );

-- ============================================================================
-- 6. messages
-- ============================================================================
drop policy if exists messages_owner_all on public.messages;
create policy messages_owner_all on public.messages
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists messages_operator_select on public.messages;
create policy messages_operator_select on public.messages
  for select to authenticated
  using (public.can_access_channel(channel_id));

drop policy if exists messages_operator_insert on public.messages;
create policy messages_operator_insert on public.messages
  for insert to authenticated
  with check (
    public.can_access_channel(channel_id)
    and sender_user_id = auth.uid()
    and (
      sender_agent_id is null
      or sender_agent_id = public.current_user_agent_id()
    )
  );

drop policy if exists messages_operator_update_own on public.messages;
create policy messages_operator_update_own on public.messages
  for update to authenticated
  using (
    sender_user_id = auth.uid()
    and public.can_access_channel(channel_id)
  )
  with check (
    sender_user_id = auth.uid()
    and public.can_access_channel(channel_id)
  );

drop policy if exists messages_operator_delete_own on public.messages;
create policy messages_operator_delete_own on public.messages
  for delete to authenticated
  using (
    sender_user_id = auth.uid()
    and public.can_access_channel(channel_id)
  );

-- ============================================================================
-- 7. tasks
-- ============================================================================
drop policy if exists tasks_owner_all on public.tasks;
create policy tasks_owner_all on public.tasks
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists tasks_operator_select on public.tasks;
create policy tasks_operator_select on public.tasks
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    or (project_id is not null and public.can_access_project(project_id))
  );

drop policy if exists tasks_operator_insert_division on public.tasks;
create policy tasks_operator_insert_division on public.tasks
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and (project_id is null or public.can_access_project(project_id))
  );

drop policy if exists tasks_operator_update_division on public.tasks;
create policy tasks_operator_update_division on public.tasks
  for update to authenticated
  using (agent_id = public.current_user_agent_id())
  with check (
    agent_id = public.current_user_agent_id()
    and (project_id is null or public.can_access_project(project_id))
  );

drop policy if exists tasks_operator_delete_division on public.tasks;
create policy tasks_operator_delete_division on public.tasks
  for delete to authenticated
  using (agent_id = public.current_user_agent_id());

-- ============================================================================
-- 8. task_comments
-- ============================================================================
drop policy if exists task_comments_owner_all on public.task_comments;
create policy task_comments_owner_all on public.task_comments
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists task_comments_operator_select on public.task_comments;
create policy task_comments_operator_select on public.task_comments
  for select to authenticated
  using (public.can_access_task(task_id));

drop policy if exists task_comments_operator_insert on public.task_comments;
create policy task_comments_operator_insert on public.task_comments
  for insert to authenticated
  with check (
    public.can_access_task(task_id)
    and author_user_id = auth.uid()
    and (
      author_agent_id is null
      or author_agent_id = public.current_user_agent_id()
    )
  );

drop policy if exists task_comments_operator_update_own on public.task_comments;
create policy task_comments_operator_update_own on public.task_comments
  for update to authenticated
  using (
    author_user_id = auth.uid()
    and public.can_access_task(task_id)
  )
  with check (
    author_user_id = auth.uid()
    and public.can_access_task(task_id)
  );

drop policy if exists task_comments_operator_delete_own on public.task_comments;
create policy task_comments_operator_delete_own on public.task_comments
  for delete to authenticated
  using (
    author_user_id = auth.uid()
    and public.can_access_task(task_id)
  );

-- ============================================================================
-- 9. task_history
-- ============================================================================
drop policy if exists task_history_owner_all on public.task_history;
create policy task_history_owner_all on public.task_history
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists task_history_operator_select on public.task_history;
create policy task_history_operator_select on public.task_history
  for select to authenticated
  using (public.can_access_task(task_id));

drop policy if exists task_history_operator_insert on public.task_history;
create policy task_history_operator_insert on public.task_history
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.tasks t
      where t.id = task_id
        and t.agent_id = public.current_user_agent_id()
    )
    and actor_user_id = auth.uid()
    and (
      actor_agent_id is null
      or actor_agent_id = public.current_user_agent_id()
    )
  );

-- ============================================================================
-- 10. approvals
-- ============================================================================
drop policy if exists approvals_owner_all on public.approvals;
create policy approvals_owner_all on public.approvals
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists approvals_operator_select on public.approvals;
create policy approvals_operator_select on public.approvals
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    or (channel_id is not null and public.can_access_channel(channel_id))
    or (project_id is not null and public.can_access_project(project_id))
  );

drop policy if exists approvals_operator_insert on public.approvals;
create policy approvals_operator_insert on public.approvals
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and requested_by = auth.uid()
    and status = 'pending'
    and decided_by is null
    and decided_at is null
    and (channel_id is null or public.can_access_channel(channel_id))
    and (project_id is null or public.can_access_project(project_id))
  );

drop policy if exists approvals_operator_cancel_own on public.approvals;
create policy approvals_operator_cancel_own on public.approvals
  for update to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and requested_by = auth.uid()
    and status = 'pending'
  )
  with check (
    agent_id = public.current_user_agent_id()
    and requested_by = auth.uid()
    and status in ('pending', 'cancelled')
    and decided_by is null
  );

-- ============================================================================
-- 11. files
-- ============================================================================
drop policy if exists files_owner_all on public.files;
create policy files_owner_all on public.files
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists files_operator_select on public.files;
create policy files_operator_select on public.files
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    or (channel_id is not null and public.can_access_channel(channel_id))
    or (project_id is not null and public.can_access_project(project_id))
    or (task_id is not null and public.can_access_task(task_id))
  );

drop policy if exists files_operator_insert on public.files;
create policy files_operator_insert on public.files
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and (
      agent_id = public.current_user_agent_id()
      or (channel_id is not null and public.can_access_channel(channel_id))
    )
    and (project_id is null or public.can_access_project(project_id))
    and (task_id is null or public.can_access_task(task_id))
  );

drop policy if exists files_operator_delete_own on public.files;
create policy files_operator_delete_own on public.files
  for delete to authenticated
  using (
    uploaded_by = auth.uid()
    and (
      agent_id = public.current_user_agent_id()
      or (channel_id is not null and public.can_access_channel(channel_id))
    )
  );

-- ============================================================================
-- 12. daily_reports
-- ============================================================================
drop policy if exists daily_reports_owner_all on public.daily_reports;
create policy daily_reports_owner_all on public.daily_reports
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists daily_reports_operator_select on public.daily_reports;
create policy daily_reports_operator_select on public.daily_reports
  for select to authenticated
  using (agent_id = public.current_user_agent_id());

drop policy if exists daily_reports_operator_insert on public.daily_reports;
create policy daily_reports_operator_insert on public.daily_reports
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and author_user_id = auth.uid()
  );

drop policy if exists daily_reports_operator_update on public.daily_reports;
create policy daily_reports_operator_update on public.daily_reports
  for update to authenticated
  using (agent_id = public.current_user_agent_id())
  with check (agent_id = public.current_user_agent_id());

-- ============================================================================
-- 13. api_tokens
-- ============================================================================
drop policy if exists api_tokens_owner_all on public.api_tokens;
create policy api_tokens_owner_all on public.api_tokens
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists api_tokens_operator_select on public.api_tokens;
create policy api_tokens_operator_select on public.api_tokens
  for select to authenticated
  using (
    user_id = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
  );

drop policy if exists api_tokens_operator_insert on public.api_tokens;
create policy api_tokens_operator_insert on public.api_tokens
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
  );

drop policy if exists api_tokens_operator_update on public.api_tokens;
create policy api_tokens_operator_update on public.api_tokens
  for update to authenticated
  using (
    user_id = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
  )
  with check (
    user_id = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
  );

drop policy if exists api_tokens_operator_delete on public.api_tokens;
create policy api_tokens_operator_delete on public.api_tokens
  for delete to authenticated
  using (
    user_id = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
  );

-- ============================================================================
-- 14. audit_logs
-- ============================================================================
drop policy if exists audit_logs_owner_all on public.audit_logs;
create policy audit_logs_owner_all on public.audit_logs
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists audit_logs_operator_select on public.audit_logs;
create policy audit_logs_operator_select on public.audit_logs
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    or actor_user_id = auth.uid()
  );

drop policy if exists audit_logs_operator_insert on public.audit_logs;
create policy audit_logs_operator_insert on public.audit_logs
  for insert to authenticated
  with check (
    actor_user_id = auth.uid()
    and (actor_agent_id is null or actor_agent_id = public.current_user_agent_id())
    and (agent_id is null or agent_id = public.current_user_agent_id())
  );
