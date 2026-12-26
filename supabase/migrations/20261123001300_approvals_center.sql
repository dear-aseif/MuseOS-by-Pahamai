-- MuseOS Task 10: Pusat Persetujuan (Approval Center)
-- Memperluas public.approvals (kategori + status revision_requested + kunci permanen keputusan akhir),
-- menambah tabel jejak audit public.approval_audit_logs, serta memperketat RLS per agent.
-- Tidak mengubah migrasi 1-12 maupun struktur tabel inti lainnya.

-- 1. Tambah kolom kategori pada public.approvals
alter table public.approvals
  add column if not exists category text not null default 'other';

alter table public.approvals
  drop constraint if exists approvals_category_check;

alter table public.approvals
  add constraint approvals_category_check check (
    category in (
      'content_publication',
      'product_release',
      'client_document',
      'access_security',
      'other'
    )
  );

-- 2. Perluas status public.approvals untuk mendukung 'revision_requested'
alter table public.approvals
  drop constraint if exists approvals_status_check;

alter table public.approvals
  add constraint approvals_status_check check (
    status in ('pending', 'approved', 'rejected', 'revision_requested', 'cancelled')
  );

create index if not exists idx_approvals_status_created
  on public.approvals(status, created_at desc);

-- 3. Kunci permanen: pengajuan yang sudah Disetujui ('approved') atau Ditolak ('rejected')
--    tidak dapat diubah atau dihapus lagi oleh siapa pun (termasuk Owner).
create or replace function public.lock_finalized_approval()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('approved', 'rejected') then
    raise exception 'Pengajuan yang sudah diputuskan terkunci dan tidak dapat diubah lagi.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_approvals_lock_finalized on public.approvals;
create trigger trg_approvals_lock_finalized
  before update or delete on public.approvals
  for each row execute function public.lock_finalized_approval();

-- 4. Perketat RLS public.approvals:
--    - Operator hanya melihat pengajuan milik agent-nya sendiri
--    - Operator hanya dapat menyunting/mengajukan ulang pengajuan miliknya saat status 'revision_requested'
--    - Operator TIDAK pernah bisa menetapkan status 'approved', 'rejected', atau 'revision_requested'
drop policy if exists approvals_operator_select on public.approvals;
create policy approvals_operator_select on public.approvals
  for select to authenticated
  using (agent_id = public.current_user_agent_id());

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
  );

drop policy if exists approvals_operator_cancel_own on public.approvals;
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
  );

-- 5. Tabel jejak audit perubahan status pengajuan (append-only)
create table if not exists public.approval_audit_logs (
  id uuid primary key default gen_random_uuid(),
  approval_id uuid not null references public.approvals(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete restrict,
  actor_user_id uuid references public.users(id) on delete set null,
  action text not null check (
    action in ('submitted', 'approved', 'rejected', 'revision_requested', 'resubmitted')
  ),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_approval_audit_logs_approval_created
  on public.approval_audit_logs(approval_id, created_at asc);

alter table public.approval_audit_logs enable row level security;

drop policy if exists approval_audit_logs_owner_select on public.approval_audit_logs;
create policy approval_audit_logs_owner_select on public.approval_audit_logs
  for select to authenticated
  using (public.is_owner());

drop policy if exists approval_audit_logs_owner_insert on public.approval_audit_logs;
create policy approval_audit_logs_owner_insert on public.approval_audit_logs
  for insert to authenticated
  with check (
    public.is_owner()
    and actor_user_id = auth.uid()
  );

drop policy if exists approval_audit_logs_operator_select on public.approval_audit_logs;
create policy approval_audit_logs_operator_select on public.approval_audit_logs
  for select to authenticated
  using (agent_id = public.current_user_agent_id());

drop policy if exists approval_audit_logs_operator_insert on public.approval_audit_logs;
create policy approval_audit_logs_operator_insert on public.approval_audit_logs
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and actor_user_id = auth.uid()
    and action in ('submitted', 'resubmitted')
  );

-- 6. Visibilitas nama/peran pelaku keputusan (mis. Owner) pada pengajuan milik agent operator
create or replace function public.is_approval_actor_visible(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and (
      exists (
        select 1
        from public.approvals a
        where a.agent_id = public.current_user_agent_id()
          and (a.requested_by = p_user_id or a.decided_by = p_user_id)
      )
      or exists (
        select 1
        from public.approval_audit_logs l
        where l.agent_id = public.current_user_agent_id()
          and l.actor_user_id = p_user_id
      )
    );
$$;

drop policy if exists users_operator_select_approval_actors on public.users;
create policy users_operator_select_approval_actors on public.users
  for select to authenticated
  using (public.is_approval_actor_visible(id));

-- Grants Data API eksplisit untuk tabel jejak audit
grant select on public.approval_audit_logs to anon;
grant select, insert on public.approval_audit_logs to authenticated;
grant select, insert, update, delete on public.approval_audit_logs to service_role;
