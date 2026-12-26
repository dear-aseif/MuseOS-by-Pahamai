-- Pilot Satpam GLM Flash + Ronda 3 menit (mode shadow, pagar total $1).
-- Label dan catatan ronda hanya dicatat, tidak mengubah routing apa pun.
create table if not exists public.satpam_pilot_state (
  id integer primary key check (id = 1),
  enabled boolean not null default true,
  total_neurons numeric not null default 0,
  daily_neurons numeric not null default 0,
  daily_date date not null default (now() at time zone 'utc')::date,
  budget_exhausted_at timestamptz,
  last_ronda_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.satpam_pilot_state (id) values (1) on conflict (id) do nothing;

create table if not exists public.satpam_labels (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  event_id text,
  channel_slug text,
  sender_label text,
  content_preview text,
  target_agent text check (target_agent in ('elsa','sam','deva','lulu','hermes','owner','tidak_ada')),
  urgency text check (urgency in ('mendesak','biasa','sepele')),
  needs_wake boolean,
  reason text,
  model text not null default '@cf/zai-org/glm-4.7-flash',
  neurons numeric not null default 0,
  status text not null check (status in ('ok','failed','skipped_budget','skipped_daily','skipped_kill_switch')),
  error text,
  created_at timestamptz not null default now()
);
create index if not exists idx_satpam_labels_created on public.satpam_labels(created_at desc);

create table if not exists public.ronda_records (
  id uuid primary key default gen_random_uuid(),
  inbox_item_id uuid not null,
  agent_slug text not null,
  threshold_minutes integer not null check (threshold_minutes in (3,15,60)),
  note text not null,
  urgency text check (urgency in ('mendesak','biasa','sepele')),
  reason text,
  neurons numeric not null default 0,
  status text not null default 'ok' check (status in ('ok','failed','skipped_budget','skipped_daily','skipped_kill_switch')),
  created_at timestamptz not null default now(),
  constraint ronda_records_dedupe unique (inbox_item_id, threshold_minutes)
);
create index if not exists idx_ronda_records_created on public.ronda_records(created_at desc);

-- Reservasi atomik sebelum panggilan model: menegakkan kill switch,
-- sub-pagar 2.000 Neurons per hari UTC, dan pagar total $1
-- ($1 = 90.909 Neurons pada $0,011 per 1.000 Neurons).
create or replace function public.satpam_reserve(p_neurons numeric)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.satpam_pilot_state%rowtype;
  today_utc date := (now() at time zone 'utc')::date;
begin
  select * into s from public.satpam_pilot_state where id = 1 for update;
  if s.daily_date < today_utc then
    update public.satpam_pilot_state
      set daily_neurons = 0, daily_date = today_utc, updated_at = now()
      where id = 1;
    s.daily_neurons := 0;
  end if;
  if not s.enabled then
    return 'skipped_kill_switch';
  end if;
  if s.budget_exhausted_at is not null or s.total_neurons + p_neurons > 90909 then
    update public.satpam_pilot_state
      set budget_exhausted_at = coalesce(budget_exhausted_at, now()), updated_at = now()
      where id = 1;
    return 'skipped_budget';
  end if;
  if s.daily_neurons + p_neurons > 2000 then
    return 'skipped_daily';
  end if;
  update public.satpam_pilot_state
    set total_neurons = total_neurons + p_neurons,
        daily_neurons = daily_neurons + p_neurons,
        updated_at = now()
    where id = 1;
  return 'ok';
end;
$$;

-- Koreksi selisih antara estimasi reservasi dan Neurons aktual.
create or replace function public.satpam_adjust(p_delta numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.satpam_pilot_state
    set total_neurons = greatest(0, total_neurons + p_delta),
        daily_neurons = greatest(0, daily_neurons + p_delta),
        budget_exhausted_at = case
          when total_neurons + p_delta >= 90909 then coalesce(budget_exhausted_at, now())
          else budget_exhausted_at end,
        updated_at = now()
    where id = 1;
end;
$$;

revoke all on function public.satpam_reserve(numeric) from public, anon, authenticated;
revoke all on function public.satpam_adjust(numeric) from public, anon, authenticated;
grant execute on function public.satpam_reserve(numeric) to service_role;
grant execute on function public.satpam_adjust(numeric) to service_role;

alter table public.satpam_pilot_state enable row level security;
alter table public.satpam_labels enable row level security;
alter table public.ronda_records enable row level security;

drop policy if exists satpam_state_owner_select on public.satpam_pilot_state;
create policy satpam_state_owner_select on public.satpam_pilot_state
  for select to authenticated using (public.is_owner());
drop policy if exists satpam_labels_owner_select on public.satpam_labels;
create policy satpam_labels_owner_select on public.satpam_labels
  for select to authenticated using (public.is_owner());
drop policy if exists ronda_records_owner_select on public.ronda_records;
create policy ronda_records_owner_select on public.ronda_records
  for select to authenticated using (public.is_owner());

grant select on public.satpam_pilot_state, public.satpam_labels, public.ronda_records to authenticated;
grant select, insert, update, delete on public.satpam_pilot_state, public.satpam_labels, public.ronda_records to service_role;
