-- MuseOS Task 6: perbaikan RLS untuk Papan Tugas Proyek (tasks & agents)
-- Tidak mengubah migrasi 1-8.
--
-- Celah yang ditemukan saat audit Task 6:
-- 1. Pada migrasi 000200, tasks_operator_insert_division dan
--    tasks_operator_update_division mensyaratkan agent_id = current_user_agent_id(),
--    sehingga Operator anggota proyek tidak bisa membuat tugas yang ditugaskan ke
--    anggota proyek lain atau memindahkan tugas milik rekan satu proyek.
-- 2. Pada migrasi 000200, tasks_operator_delete_division mengizinkan Operator
--    menghapus tugas divisinya; sesuai aturan Task 6, penghapusan tugas hanya
--    boleh dilakukan oleh Owner.
-- 3. Operator anggota proyek perlu membaca identitas agent rekan satu proyeknya
--    (nama, slug, divisi, warna identitas) untuk menampilkan penanggung jawab
--    pada kartu tugas dan pilihan penanggung jawab saat membuat/mengubah tugas.

-- 1. Hapus izin DELETE tugas bagi Operator (penghapusan tugas khusus Owner)
drop policy if exists tasks_operator_delete_division on public.tasks;

-- 2. Izinkan Operator anggota proyek membuat dan mengubah/memindahkan tugas
--    di dalam proyek yang dapat ia akses (termasuk tugas rekan satu proyek).
drop policy if exists tasks_operator_insert_project on public.tasks;
create policy tasks_operator_insert_project on public.tasks
  for insert to authenticated
  with check (
    project_id is not null
    and public.can_access_project(project_id)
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
  );

-- 3. Izinkan Operator membaca baris agents milik rekan anggota pada proyek
--    yang dapat ia akses (least privilege: non-anggota proyek tetap ditolak).
create or replace function public.is_agent_member_of_accessible_project(p_agent_id uuid)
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
      from public.users u
      join public.channel_members cm on cm.user_id = u.id
      join public.channels c on c.id = cm.channel_id
      where u.agent_id = p_agent_id
        and u.is_active = true
        and c.kind = 'project'
        and c.project_id is not null
        and public.can_access_project(c.project_id)
    );
$$;

drop policy if exists agents_operator_select_project_peers on public.agents;
create policy agents_operator_select_project_peers on public.agents
  for select to authenticated
  using (public.is_agent_member_of_accessible_project(id));
