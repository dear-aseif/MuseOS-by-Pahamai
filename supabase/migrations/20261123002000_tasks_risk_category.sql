-- MuseOS Task 23: Penanda kategori risiko persetujuan pada public.tasks.
-- Tidak mengubah migrasi 1-19 dan tidak melonggarkan kebijakan RLS public.tasks.

alter table public.tasks
  add column if not exists risk_category text;

alter table public.tasks
  drop constraint if exists tasks_risk_category_check;

alter table public.tasks
  add constraint tasks_risk_category_check check (
    risk_category is null
    or risk_category in (
      'content_publication',
      'product_release',
      'client_document',
      'access_security',
      'other'
    )
  );
