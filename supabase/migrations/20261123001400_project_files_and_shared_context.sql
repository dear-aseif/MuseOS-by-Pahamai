-- MuseOS Task 11: File Proyek (direct project files di bucket privat yang sama)
-- dan halaman Konteks Bersama (public.shared_contexts) dengan RLS ketat.
-- Tidak mengubah migrasi 1-13 maupun tabel inti v1.
-- Semua kolom waktu menggunakan timestamptz.

-- 1. Perluas helper Storage path agar mendukung:
--    a) Lampiran tugas: "{project_id}/{task_id}/{file_name}" (Task 8)
--    b) File langsung proyek: "{project_id}/project/{file_name}" (Task 11)
create or replace function public.can_access_task_attachment_path(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_project_part text;
  v_second_part text;
  v_file_part text;
  v_project_id uuid;
  v_task_id uuid;
begin
  if p_object_name is null or btrim(p_object_name) = '' then
    return false;
  end if;

  v_project_part := split_part(p_object_name, '/', 1);
  v_second_part := split_part(p_object_name, '/', 2);
  v_file_part := split_part(p_object_name, '/', 3);

  if v_project_part = '' or v_second_part = '' or v_file_part = '' then
    return false;
  end if;

  begin
    v_project_id := v_project_part::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  if v_second_part = 'project' then
    if not exists (
      select 1
      from public.projects p
      where p.id = v_project_id
    ) then
      return false;
    end if;

    return public.is_owner() or public.can_access_project(v_project_id);
  end if;

  begin
    v_task_id := v_second_part::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  if not exists (
    select 1
    from public.tasks t
    where t.id = v_task_id
      and t.project_id = v_project_id
  ) then
    return false;
  end if;

  return public.is_owner() or public.can_access_project(v_project_id);
end;
$$;

-- 2. Tabel Konteks Bersama (pengetahuan bersama seluruh workspace)
create table if not exists public.shared_contexts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (
    category in (
      'brand_guide',
      'sop',
      'account_list',
      'important_links',
      'other'
    )
  ),
  content text not null,
  external_url text,
  created_by uuid references public.users(id) on delete set null,
  created_by_agent_id uuid references public.agents(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shared_contexts_category_updated
  on public.shared_contexts(category, updated_at desc);

create index if not exists idx_shared_contexts_updated
  on public.shared_contexts(updated_at desc);

drop trigger if exists trg_shared_contexts_updated_at on public.shared_contexts;
create trigger trg_shared_contexts_updated_at
  before update on public.shared_contexts
  for each row execute function public.set_updated_at();

-- 3. RLS public.shared_contexts:
--    - Semua anggota workspace (Owner & semua Operator) dapat membaca semua entri
--    - Owner: baca, buat, sunting, hapus entri apa pun
--    - Operator: baca semua, buat entri baru, sunting & hapus hanya entri miliknya sendiri
alter table public.shared_contexts enable row level security;

drop policy if exists shared_contexts_owner_all on public.shared_contexts;
create policy shared_contexts_owner_all on public.shared_contexts
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists shared_contexts_authenticated_select on public.shared_contexts;
create policy shared_contexts_authenticated_select on public.shared_contexts
  for select to authenticated
  using (public.current_user_role() is not null);

drop policy if exists shared_contexts_operator_insert on public.shared_contexts;
create policy shared_contexts_operator_insert on public.shared_contexts
  for insert to authenticated
  with check (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
    and (
      created_by_agent_id is null
      or created_by_agent_id = public.current_user_agent_id()
    )
  );

drop policy if exists shared_contexts_operator_update_own on public.shared_contexts;
create policy shared_contexts_operator_update_own on public.shared_contexts
  for update to authenticated
  using (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
  )
  with check (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
  );

drop policy if exists shared_contexts_operator_delete_own on public.shared_contexts;
create policy shared_contexts_operator_delete_own on public.shared_contexts
  for delete to authenticated
  using (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
  );

-- 4. Visibilitas nama penulis dan agent penulis pada halaman Konteks Bersama
create or replace function public.is_shared_context_author(p_user_id uuid)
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
      from public.shared_contexts sc
      where sc.created_by = p_user_id
    );
$$;

drop policy if exists users_select_shared_context_authors on public.users;
create policy users_select_shared_context_authors on public.users
  for select to authenticated
  using (public.is_shared_context_author(id));

create or replace function public.is_shared_context_agent(p_agent_id uuid)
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
      from public.shared_contexts sc
      where sc.created_by_agent_id = p_agent_id
    );
$$;

drop policy if exists agents_select_shared_context_authors on public.agents;
create policy agents_select_shared_context_authors on public.agents
  for select to authenticated
  using (public.is_shared_context_agent(id));

-- Grants Data API eksplisit
grant select on public.shared_contexts to anon;
grant select, insert, update, delete on public.shared_contexts to authenticated, service_role;
