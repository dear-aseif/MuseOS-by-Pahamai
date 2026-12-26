-- MuseOS keamanan S-05 (audit Neon High 16 Des 2026): perketat RLS lintas
-- divisi/agent pada files, approval_audit_logs, tasks proyek, task_handoffs,
-- approvals, channel_members, dan messages DM Owner.
-- Dijalankan Owner di Supabase SQL Editor, nama query: 20261216000600_security_s05_rls
-- Idempoten: aman dijalankan ulang. Tidak mengubah data.

begin;

-- 1. Helper: apakah agent tertentu anggota proyek (lead, atau anggota kanal proyek).
create or replace function public.is_agent_project_member(p_project_id uuid, p_agent_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_project_id is not null
    and p_agent_id is not null
    and exists (
      select 1
      from public.projects p
      where p.id = p_project_id
        and (
          p.lead_agent_id = p_agent_id
          or exists (
            select 1
            from public.channels c
            join public.channel_members cm on cm.channel_id = c.id
            join public.users u on u.id = cm.user_id
            where c.project_id = p.id
              and c.kind = 'project'
              and u.agent_id = p_agent_id
          )
        )
    );
$$;
revoke all on function public.is_agent_project_member(uuid, uuid) from public, anon;
grant execute on function public.is_agent_project_member(uuid, uuid) to authenticated, service_role;

-- 2. files: tutup celah OR. Semua lingkup yang diisi wajib bisa diakses,
--    agent_id hanya boleh kosong atau agent sendiri, tugas wajib milik proyeknya.
drop policy if exists files_operator_insert on public.files;
create policy files_operator_insert on public.files
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and (agent_id is null or agent_id = public.current_user_agent_id())
    and (channel_id is null or public.can_access_channel(channel_id))
    and (project_id is null or public.can_access_project(project_id))
    and (task_id is null or public.can_access_task(task_id))
    and (
      task_id is null
      or project_id is null
      or exists (
        select 1 from public.tasks t
        where t.id = task_id and t.project_id = project_id
      )
    )
  );

-- 3. approval_audit_logs: log hanya untuk approval milik agent sendiri.
drop policy if exists approval_audit_logs_operator_insert on public.approval_audit_logs;
create policy approval_audit_logs_operator_insert on public.approval_audit_logs
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and actor_user_id = auth.uid()
    and action in ('submitted', 'resubmitted')
    and exists (
      select 1 from public.approvals a
      where a.id = approval_id
        and a.agent_id = public.current_user_agent_id()
    )
  );

-- 4. tasks proyek: agent penerima tugas wajib anggota proyek itu.
drop policy if exists tasks_operator_insert_project on public.tasks;
create policy tasks_operator_insert_project on public.tasks
  for insert to authenticated
  with check (
    project_id is not null
    and public.can_access_project(project_id)
    and public.is_agent_project_member(project_id, agent_id)
  );

drop policy if exists tasks_operator_update_project on public.tasks;
create policy tasks_operator_update_project on public.tasks
  for update to authenticated
  using (
    project_id is not null
    and public.can_access_project(project_id)
  )
  with check (
    project_id is not null
    and public.can_access_project(project_id)
    and public.is_agent_project_member(project_id, agent_id)
  );

-- 5. task_handoffs: pengirim wajib agent sendiri, penerima wajib anggota
--    proyek, dan tugas wajib milik proyek yang sama.
drop policy if exists task_handoffs_operator_insert on public.task_handoffs;
create policy task_handoffs_operator_insert on public.task_handoffs
  for insert to authenticated
  with check (
    public.can_access_project(project_id)
    and from_agent_id = public.current_user_agent_id()
    and public.is_agent_project_member(project_id, to_agent_id)
    and created_by_user_id = auth.uid()
    and status = 'pending'
    and accepted_by_user_id is null
    and accepted_at is null
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.project_id = project_id
    )
  );

-- 6. approvals: project_id dan channel_id yang diisi wajib bisa diakses,
--    dan konsisten dengan tugasnya.
drop policy if exists approvals_operator_insert on public.approvals;
create policy approvals_operator_insert on public.approvals
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and requested_by = auth.uid()
    and status = 'pending'
    and decided_by is null
    and decided_at is null
    and decision_note is null
    and (task_id is null or public.can_access_task(task_id))
    and (project_id is null or public.can_access_project(project_id))
    and (channel_id is null or public.can_access_channel(channel_id))
    and (
      task_id is null
      or project_id is null
      or exists (
        select 1 from public.tasks t
        where t.id = task_id and t.project_id = project_id
      )
    )
  );

drop policy if exists approvals_operator_resubmit_own on public.approvals;
create policy approvals_operator_resubmit_own on public.approvals
  for update to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and status = 'revision_requested'
  )
  with check (
    agent_id = public.current_user_agent_id()
    and status = 'pending'
    and decided_by is null
    and decided_at is null
    and decision_note is null
    and (task_id is null or public.can_access_task(task_id))
    and (project_id is null or public.can_access_project(project_id))
    and (channel_id is null or public.can_access_channel(channel_id))
  );

-- 7. channel_members: operator hanya boleh mengubah last_read_at barisnya.
--    Service role (auth.uid() null) dan Owner tidak dibatasi trigger ini.
create or replace function public.lock_channel_member_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.id is distinct from old.id
      or new.channel_id is distinct from old.channel_id
      or new.user_id is distinct from old.user_id
      or new.member_role is distinct from old.member_role
      or new.joined_at is distinct from old.joined_at then
      raise exception 'Operator hanya boleh memperbarui last_read_at keanggotaan kanal.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_channel_members_lock_columns on public.channel_members;
create trigger trg_channel_members_lock_columns
  before update on public.channel_members
  for each row execute function public.lock_channel_member_columns();

-- 8. messages: Owner tetap bisa membaca semua (pengawasan), tetapi menulis,
--    menyunting, atau menghapus di DM yang bukan anggotanya ditolak di DB.
drop policy if exists messages_owner_all on public.messages;
drop policy if exists messages_owner_select on public.messages;
create policy messages_owner_select on public.messages
  for select to authenticated
  using (public.is_owner());

drop policy if exists messages_owner_insert on public.messages;
create policy messages_owner_insert on public.messages
  for insert to authenticated
  with check (
    public.is_owner()
    and exists (
      select 1 from public.channels c
      where c.id = channel_id
        and (c.kind <> 'dm' or public.is_channel_member(c.id))
    )
  );

drop policy if exists messages_owner_update on public.messages;
create policy messages_owner_update on public.messages
  for update to authenticated
  using (
    public.is_owner()
    and exists (
      select 1 from public.channels c
      where c.id = channel_id
        and (c.kind <> 'dm' or public.is_channel_member(c.id))
    )
  )
  with check (
    public.is_owner()
    and exists (
      select 1 from public.channels c
      where c.id = channel_id
        and (c.kind <> 'dm' or public.is_channel_member(c.id))
    )
  );

drop policy if exists messages_owner_delete on public.messages;
create policy messages_owner_delete on public.messages
  for delete to authenticated
  using (
    public.is_owner()
    and exists (
      select 1 from public.channels c
      where c.id = channel_id
        and (c.kind <> 'dm' or public.is_channel_member(c.id))
    )
  );

commit;
