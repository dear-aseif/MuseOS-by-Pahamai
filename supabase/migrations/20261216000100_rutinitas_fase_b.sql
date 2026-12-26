-- MuseOS Rutinitas Fase B (inti aman, 16 Des 2026):
-- pola harian, cakupan penanggung jawab (agent tertentu / semua agent),
-- jam tenggat WITA. Aditif saja: tabel daily_reports tidak disentuh,
-- agent_id lama tetap jangkar supaya data dan kode lama tetap jalan.

-- 1. Pola harian
alter table public.recurring_task_templates
  drop constraint if exists recurring_task_templates_recurrence_type_check;
alter table public.recurring_task_templates
  add constraint recurring_task_templates_recurrence_type_check
  check (recurrence_type in ('daily', 'weekly', 'monthly'));

alter table public.recurring_task_templates
  drop constraint if exists recurring_templates_schedule_check;
alter table public.recurring_task_templates
  add constraint recurring_templates_schedule_check check (
    recurrence_type = 'daily'
    or (recurrence_type = 'weekly' and day_of_week is not null)
    or (recurrence_type = 'monthly' and day_of_month is not null)
  );

-- 2. Cakupan penanggung jawab + daftar agent terpilih + jam tenggat WITA
alter table public.recurring_task_templates
  add column if not exists assignee_scope text not null default 'specific'
    check (assignee_scope in ('specific', 'all'));
alter table public.recurring_task_templates
  add column if not exists agent_ids uuid[] not null default '{}';
alter table public.recurring_task_templates
  add column if not exists due_time time;

-- Isi awal agent_ids dari agent_id lama supaya rutinitas lama identik.
update public.recurring_task_templates
  set agent_ids = array[agent_id]
  where agent_ids = '{}';

-- 3. Dedupe tugas hasil rutinitas per agent per periode
--    (sebelumnya per template per tanggal, memblokir multi-agent).
drop index if exists public.idx_tasks_template_occurrence;
create unique index if not exists idx_tasks_template_occurrence_agent
  on public.tasks(template_id, template_occurrence_date, agent_id)
  where template_id is not null and template_occurrence_date is not null;
