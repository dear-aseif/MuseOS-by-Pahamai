-- MuseOS: Arsip tugas saat dihapus dari Papan Tugas (kolom archived_at aditif pada public.tasks).
-- Migrasi aditif: hanya menambah kolom nullable dan indeks parsial tanpa mengubah data lama.

alter table public.tasks
  add column if not exists archived_at timestamptz;

create index if not exists idx_tasks_project_active
  on public.tasks(project_id, created_at)
  where archived_at is null;
