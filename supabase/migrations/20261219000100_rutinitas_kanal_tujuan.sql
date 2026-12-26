-- MuseOS Rutinitas: kartu perintah, kanal tujuan laporan, dan riwayat hasil (19 Des 2026).
-- Aditif & idempoten: aman dijalankan ulang. Tidak mengubah tabel daily_reports
-- atau data tugas lama. RLS mengikuti pola tabel recurring_task_templates.

begin;

-- 1. Tambah kolom kanal tujuan dan jenis rutinitas pada recurring_task_templates
alter table public.recurring_task_templates
  add column if not exists output_channel_slug text;

alter table public.recurring_task_templates
  add column if not exists routine_kind text not null default 'tugas';

alter table public.recurring_task_templates
  drop constraint if exists recurring_task_templates_routine_kind_check;

alter table public.recurring_task_templates
  add constraint recurring_task_templates_routine_kind_check
  check (routine_kind in ('pesan', 'tugas'));

-- 2. Tabel riwayat hasil rutinitas (routine_runs)
create table if not exists public.routine_runs (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.recurring_task_templates(id) on delete cascade,
  scheduled_for timestamptz not null,
  status text not null default 'menunggu'
    check (status in ('terkirim', 'gagal', 'menunggu')),
  message_id uuid references public.messages(id) on delete set null,
  channel_slug text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_routine_runs_template_scheduled
  on public.routine_runs(template_id, scheduled_for);

create index if not exists idx_routine_runs_template_created
  on public.routine_runs(template_id, scheduled_for desc, created_at desc);

alter table public.routine_runs enable row level security;

drop policy if exists routine_runs_owner_all on public.routine_runs;
create policy routine_runs_owner_all on public.routine_runs
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists routine_runs_operator_select on public.routine_runs;
create policy routine_runs_operator_select on public.routine_runs
  for select to authenticated
  using (
    public.current_user_role() = 'operator'
    and exists (
      select 1
      from public.recurring_task_templates t
      where t.id = template_id
        and public.can_access_project(t.project_id)
    )
  );

drop policy if exists routine_runs_operator_insert on public.routine_runs;
create policy routine_runs_operator_insert on public.routine_runs
  for insert to authenticated
  with check (
    public.current_user_role() = 'operator'
    and exists (
      select 1
      from public.recurring_task_templates t
      where t.id = template_id
        and public.can_access_project(t.project_id)
    )
    and (
      message_id is null
      or exists (
        select 1
        from public.messages m
        where m.id = message_id
          and public.can_access_channel(m.channel_id)
      )
    )
  );

drop policy if exists routine_runs_operator_update on public.routine_runs;
create policy routine_runs_operator_update on public.routine_runs
  for update to authenticated
  using (
    public.current_user_role() = 'operator'
    and exists (
      select 1
      from public.recurring_task_templates t
      where t.id = template_id
        and public.can_access_project(t.project_id)
    )
  )
  with check (
    public.current_user_role() = 'operator'
    and exists (
      select 1
      from public.recurring_task_templates t
      where t.id = template_id
        and public.can_access_project(t.project_id)
    )
    and (
      message_id is null
      or exists (
        select 1
        from public.messages m
        where m.id = message_id
          and public.can_access_channel(m.channel_id)
      )
    )
  );

-- Mengikuti R-04: tidak ada grant untuk public/anon.
revoke all on public.routine_runs from public, anon;
grant select, insert, update, delete on public.routine_runs to authenticated, service_role;

commit;
