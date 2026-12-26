-- MuseOS: Arsip kanal (archived_at) dan urutan permanen sidebar homepage (sort_order)
--
-- Sifat migrasi:
-- - Aditif & idempoten: hanya menambah kolom nullable dan indeks pendukung,
--   tidak mengubah data lama maupun memecah aplikasi sebelum dijalankan.
-- - Kolom public.channels.is_archived sudah ada sejak skema awal; kolom
--   archived_at melengkapi catatan waktu arsip secara konsisten dengan
--   public.tasks.archived_at dan public.projects.archived_at.
-- - Kolom sort_order ditambahkan pada public.channels (untuk bagian UMUM,
--   DIVISI, dan PROYEK) dan public.recurring_task_templates (untuk bagian
--   RUTINITAS) agar urutan drag susun ulang tersimpan permanen per bagian.

-- 1. Kolom archived_at dan sort_order pada public.channels
alter table public.channels
  add column if not exists archived_at timestamptz;

alter table public.channels
  add column if not exists sort_order integer;

-- Backfill ringan untuk kanal yang sudah terarsip sebelumnya
update public.channels
set archived_at = coalesce(archived_at, updated_at, now())
where is_archived = true
  and archived_at is null;

create index if not exists idx_channels_kind_sort_order
  on public.channels (kind, sort_order, name)
  where is_archived = false;

-- 2. Kolom sort_order pada public.recurring_task_templates (bagian RUTINITAS)
alter table public.recurring_task_templates
  add column if not exists sort_order integer;

create index if not exists idx_recurring_task_templates_sort_order
  on public.recurring_task_templates (sort_order, created_at);
