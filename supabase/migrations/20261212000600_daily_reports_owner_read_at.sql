-- MuseOS: Tandai Dibaca laporan harian oleh Owner (kolom owner_read_at aditif pada public.daily_reports).
-- Migrasi aditif: hanya menambah kolom nullable dan indeks parsial tanpa mengubah data lama.
-- Owner sudah dapat UPDATE lewat policy daily_reports_owner_all, jadi tidak perlu policy baru.

alter table public.daily_reports
  add column if not exists owner_read_at timestamptz;

create index if not exists idx_daily_reports_unread_by_owner
  on public.daily_reports(report_date desc)
  where owner_read_at is null;
