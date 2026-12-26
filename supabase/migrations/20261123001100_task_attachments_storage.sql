-- MuseOS Task 8: bucket privat lampiran tugas (Supabase Storage), indeks files.task_id,
-- policy storage.objects berbasis keanggotaan proyek, dan visibilitas nama penulis komentar/lampiran.
-- Tidak mengubah migrasi 1-10 maupun tabel inti v1.

-- 1. Indeks untuk daftar lampiran per tugas
create index if not exists idx_files_task_id
  on public.files(task_id, created_at asc);

-- 2. Perbarui helper visibilitas pelaku agar operator anggota proyek dapat membaca nama
--    penulis komentar tugas (task_comments) dan pengunggah lampiran (files), termasuk Owner.
create or replace function public.is_actor_in_accessible_project(p_user_id uuid)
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
        from public.project_activities pa
        where pa.actor_user_id = p_user_id
          and public.can_access_project(pa.project_id)
      )
      or exists (
        select 1
        from public.task_comments tc
        where tc.author_user_id = p_user_id
          and public.can_access_task(tc.task_id)
      )
      or exists (
        select 1
        from public.files f
        where f.uploaded_by = p_user_id
          and (
            (f.project_id is not null and public.can_access_project(f.project_id))
            or (f.task_id is not null and public.can_access_task(f.task_id))
          )
      )
    );
$$;

-- 3. Bucket privat khusus lampiran tugas (batas 10 MB = 10485760 byte)
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-attachments', 'task-attachments', false, 10485760)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760;

-- 4. Helper validasi path lampiran tugas di Storage: format "{project_id}/{task_id}/{file_name}"
create or replace function public.can_access_task_attachment_path(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_project_part text;
  v_task_part text;
  v_file_part text;
  v_project_id uuid;
  v_task_id uuid;
begin
  if p_object_name is null or btrim(p_object_name) = '' then
    return false;
  end if;

  v_project_part := split_part(p_object_name, '/', 1);
  v_task_part := split_part(p_object_name, '/', 2);
  v_file_part := split_part(p_object_name, '/', 3);

  if v_project_part = '' or v_task_part = '' or v_file_part = '' then
    return false;
  end if;

  begin
    v_project_id := v_project_part::uuid;
    v_task_id := v_task_part::uuid;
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

-- 5. Policy RLS pada storage.objects untuk bucket privat 'task-attachments'
drop policy if exists task_attachments_storage_select on storage.objects;
create policy task_attachments_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-attachments'
    and public.can_access_task_attachment_path(name)
  );

drop policy if exists task_attachments_storage_insert on storage.objects;
create policy task_attachments_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-attachments'
    and public.can_access_task_attachment_path(name)
  );

drop policy if exists task_attachments_storage_delete on storage.objects;
create policy task_attachments_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-attachments'
    and (
      public.is_owner()
      or (
        owner = auth.uid()
        and public.can_access_task_attachment_path(name)
      )
    )
  );
