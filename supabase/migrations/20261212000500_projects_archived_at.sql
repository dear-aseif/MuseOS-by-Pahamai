-- MuseOS: Arsip papan proyek saat dihapus (kolom archived_at aditif pada public.projects).
-- Migrasi aditif: hanya menambah kolom nullable dan indeks parsial tanpa mengubah data lama.

alter table public.projects
  add column if not exists archived_at timestamptz;

create index if not exists idx_projects_active_not_archived
  on public.projects(status, created_at desc)
  where archived_at is null;
