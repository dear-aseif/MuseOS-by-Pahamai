-- MuseOS Task 55: Notifikasi Inbox Keputusan Persetujuan untuk Agent Pengaju
-- 1. Memperluas public.agent_inbox_items agar menerima source_type = 'approval_decision',
--    membolehkan project_id dan task_id bernilai NULL khusus item keputusan persetujuan
--    (termasuk pengajuan tanpa proyek maupun persetujuan pemasangan skill dari transfer skill),
--    serta menyimpan snapshot keputusan/catatan Owner pada kolom metadata (jsonb).
-- 2. Menjaga integritas kolom sumber (termasuk metadata) di trigger guard_agent_inbox_item_update.
-- 3. Memperbarui RLS operator pada public.agent_inbox_items agar operator pemilik agent pengaju
--    dapat membaca (termasuk menerima dorongan Supabase Realtime bel pintu) dan memperbarui
--    status item keputusan persetujuan miliknya sendiri, sambil tetap menegakkan can_access_project
--    untuk item 'task' dan 'handoff'.
-- 4. Menambah trigger trg_approvals_sync_agent_inbox pada public.approvals agar setiap keputusan
--    Owner ('approved', 'rejected', 'revision_requested') di semua jalur pengajuan otomatis
--    membuat item inbox baru ('unread') untuk agent pengaju dan membangunkan bel pintu Realtime.

-- 1. Kolom metadata & pelonggaran NOT NULL pada project_id dan task_id
alter table public.agent_inbox_items
  alter column project_id drop not null,
  alter column task_id drop not null;

alter table public.agent_inbox_items
  add column if not exists metadata jsonb not null default '{}'::jsonb;

-- 2. Perbarui constraint source_type agar menerima 'approval_decision'
do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
    where n.nspname = 'public'
      and t.relname = 'agent_inbox_items'
      and c.contype = 'c'
      and a.attname = 'source_type'
  loop
    execute format(
      'alter table public.agent_inbox_items drop constraint if exists %I',
      v_constraint_name
    );
  end loop;

  alter table public.agent_inbox_items
    add constraint agent_inbox_items_source_type_check check (
      source_type in ('task', 'handoff', 'approval_decision')
    );
end
$$;

-- Pastikan item 'task' dan 'handoff' tetap wajib memiliki project_id dan task_id
alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_source_links_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_source_links_check check (
    source_type = 'approval_decision'
    or (project_id is not null and task_id is not null)
  );

-- 3. Perbarui trigger penjaga agar kolom metadata juga tidak dapat diubah operator
create or replace function public.guard_agent_inbox_item_update()
returns trigger
language plpgsql
as $$
begin
  if new.agent_id is distinct from old.agent_id
     or new.source_type is distinct from old.source_type
     or new.source_id is distinct from old.source_id
     or new.project_id is distinct from old.project_id
     or new.task_id is distinct from old.task_id
     or new.metadata is distinct from old.metadata then
    raise exception 'Kolom sumber item Inbox tidak dapat diubah.';
  end if;
  return new;
end;
$$;

-- 4. Perbarui RLS operator pada public.agent_inbox_items
--    - 'approval_decision': cukup cocok dengan agent_id milik operator sendiri (termasuk
--      ketika project_id bernilai NULL seperti pengajuan umum atau pemasangan skill).
--    - 'task' dan 'handoff': tetap wajib cocok agent_id dan lolos public.can_access_project(project_id).
drop policy if exists agent_inbox_items_operator_select on public.agent_inbox_items;
create policy agent_inbox_items_operator_select on public.agent_inbox_items
  for select to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and (
      source_type = 'approval_decision'
      or (project_id is not null and public.can_access_project(project_id))
    )
  );

drop policy if exists agent_inbox_items_operator_update on public.agent_inbox_items;
create policy agent_inbox_items_operator_update on public.agent_inbox_items
  for update to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and (
      source_type = 'approval_decision'
      or (project_id is not null and public.can_access_project(project_id))
    )
  )
  with check (
    agent_id = public.current_user_agent_id()
    and (
      source_type = 'approval_decision'
      or (project_id is not null and public.can_access_project(project_id))
    )
  );

-- 5. Trigger sinkronisasi otomatis keputusan Owner di public.approvals ke public.agent_inbox_items
--    Berlaku untuk semua jalur pengajuan persetujuan (umum, bertaut tugas, maupun skill_install).
--    Menghapus item keputusan lama untuk approval_id yang sama terlebih dahulu (mis. sesudah revisi)
--    lalu menyisipkan baris baru agar selalu memicu event INSERT pada publikasi Realtime bel pintu.
create or replace function public.sync_approval_decision_to_agent_inbox()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_skill_transfer_id text;
  v_metadata jsonb;
begin
  if tg_op = 'DELETE' then
    delete from public.agent_inbox_items
    where source_type = 'approval_decision'
      and source_id = old.id;
    return old;
  end if;

  if new.status in ('approved', 'rejected', 'revision_requested')
     and new.status is distinct from old.status
     and new.agent_id is not null then
    v_skill_transfer_id := nullif(btrim(coalesce(new.payload ->> 'skill_transfer_id', '')), '');
    v_metadata := jsonb_build_object(
      'approval_id', new.id,
      'title', new.title,
      'category', new.category,
      'decision', new.status,
      'decision_note', new.decision_note,
      'decided_at', new.decided_at,
      'decided_by', new.decided_by,
      'skill_transfer_id', v_skill_transfer_id
    );

    delete from public.agent_inbox_items
    where agent_id = new.agent_id
      and source_type = 'approval_decision'
      and source_id = new.id;

    insert into public.agent_inbox_items (
      agent_id,
      source_type,
      source_id,
      project_id,
      task_id,
      status,
      metadata
    )
    values (
      new.agent_id,
      'approval_decision',
      new.id,
      new.project_id,
      new.task_id,
      'unread',
      v_metadata
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_approvals_sync_agent_inbox on public.approvals;
create trigger trg_approvals_sync_agent_inbox
  after update of status or delete on public.approvals
  for each row execute function public.sync_approval_decision_to_agent_inbox();
