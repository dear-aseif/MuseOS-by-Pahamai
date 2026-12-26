-- MuseOS: laporan Support umum (kendala, bug, pertanyaan, saran).
create table if not exists public.support_reports (
  id uuid primary key default gen_random_uuid(),
  author_user_id uuid not null references public.users(id) on delete cascade,
  category text not null check (category in ('kendala', 'bug', 'pertanyaan', 'saran')),
  title text not null check (char_length(title) between 3 and 160),
  description text not null check (char_length(description) between 3 and 4000),
  status text not null default 'baru' check (status in ('baru', 'diproses', 'selesai')),
  created_at timestamptz not null default now()
);
create index if not exists idx_support_reports_created on public.support_reports(created_at desc);
alter table public.support_reports enable row level security;
drop policy if exists support_reports_owner_all on public.support_reports;
create policy support_reports_owner_all on public.support_reports
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists support_reports_author_select on public.support_reports;
create policy support_reports_author_select on public.support_reports
  for select to authenticated using (author_user_id = auth.uid());
drop policy if exists support_reports_author_insert on public.support_reports;
create policy support_reports_author_insert on public.support_reports
  for insert to authenticated with check (author_user_id = auth.uid());
