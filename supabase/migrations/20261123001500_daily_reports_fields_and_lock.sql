-- MuseOS Task 12: Laporan Harian Agent (4 kolom teks + kunci tanggal WITA Asia/Makassar).
-- Tidak mengubah migrasi 1-14 maupun menghapus kolom v1 pada public.daily_reports.

-- 1. Tambah empat kolom teks laporan harian pada public.daily_reports
alter table public.daily_reports
  add column if not exists completed_today text not null default '',
  add column if not exists in_progress text not null default '',
  add column if not exists blockers_text text not null default '',
  add column if not exists plan_tomorrow text not null default '';

-- 2. Helper tanggal hari ini dalam zona waktu Asia/Makassar (WITA)
create or replace function public.current_wita_date()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Makassar')::date;
$$;

-- 3. Perketat RLS operator pada public.daily_reports:
--    - SELECT: hanya laporan milik agent-nya sendiri (semua tanggal untuk riwayat)
--    - INSERT: hanya untuk agent-nya sendiri dan hanya pada tanggal hari ini WITA
--    - UPDATE: hanya untuk agent-nya sendiri dan hanya pada tanggal hari ini WITA
--      (laporan tanggal sebelumnya terkunci, hanya bisa dibaca)
drop policy if exists daily_reports_operator_select on public.daily_reports;
create policy daily_reports_operator_select on public.daily_reports
  for select to authenticated
  using (agent_id = public.current_user_agent_id());

drop policy if exists daily_reports_operator_insert on public.daily_reports;
create policy daily_reports_operator_insert on public.daily_reports
  for insert to authenticated
  with check (
    agent_id = public.current_user_agent_id()
    and author_user_id = auth.uid()
    and report_date = public.current_wita_date()
  );

drop policy if exists daily_reports_operator_update on public.daily_reports;
create policy daily_reports_operator_update on public.daily_reports
  for update to authenticated
  using (
    agent_id = public.current_user_agent_id()
    and report_date = public.current_wita_date()
  )
  with check (
    agent_id = public.current_user_agent_id()
    and report_date = public.current_wita_date()
  );

create index if not exists idx_daily_reports_date
  on public.daily_reports(report_date desc, agent_id);
