-- MuseOS Sentry Monitor: tabel public.sentry_alerts, tabel kejadian
-- public.sentry_alert_occurrences, dan fungsi atomik
-- public.record_sentry_alert untuk menampung webhook alert Sentry, dedup,
-- dan eskalasi terkendali.
--
-- Ambang ACC Owner:
--   - Kritis: level fatal, atau level error kategori database/auth/payment
--     sejak kejadian pertama, atau 3 kejadian dalam 10 menit.
--   - Eskalasi ulang: kejadian baru sesudah 60 menit sejak notifikasi
--     terakhir untuk alert kritis/error yang masih terjadi.
--   - Ringkasan harian dibaca agent lewat GET /api/agent/sentry-summary
--     untuk Briefing Pagi 06.00 WITA di kanal umum.
--
-- Dijalankan Owner di Supabase SQL Editor.
-- Nama query: 20261219000300_sentry_alerts
-- Idempoten: aman dijalankan ulang tanpa merusak data yang sudah ada.
-- Urutan aktivasi:
--   1. Jalankan migrasi ini di Supabase SQL Editor.
--   2. Pasang secret SENTRY_WEBHOOK_SECRET di Cloudflare Workers.
--   3. Deploy perubahan aplikasi sesudah kartu persetujuan Owner disetujui.

begin;

create table if not exists public.sentry_alerts (
  id uuid primary key default gen_random_uuid(),
  dedup_key text unique not null,
  sentry_issue_id text null,
  project_slug text null,
  title text not null check (char_length(title) <= 500),
  culprit text null check (culprit is null or char_length(culprit) <= 500),
  level text not null default 'error' check (
    level in ('fatal', 'error', 'warning', 'info', 'debug', 'unknown')
  ),
  critical_category text null check (
    critical_category is null
    or critical_category in ('database', 'auth', 'payment')
  ),
  status text not null default 'open' check (
    status in ('open', 'acknowledged', 'resolved')
  ),
  occurrence_count bigint not null default 1 check (occurrence_count >= 1),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_notified_at timestamptz null,
  escalation_count int not null default 0 check (escalation_count >= 0),
  last_request_id text null,
  approval_id uuid null references public.approvals(id) on delete set null,
  channel_message_id uuid null references public.messages(id) on delete set null,
  sentry_url text null check (sentry_url is null or char_length(sentry_url) <= 1000),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sentry_alerts_status_last_seen
  on public.sentry_alerts (status, last_seen_at desc);

create index if not exists idx_sentry_alerts_level_status
  on public.sentry_alerts (level, status);

-- Bila tabel sudah dibuat versi awal tanpa kolom kategori, tambahkan sekarang.
alter table public.sentry_alerts
  add column if not exists critical_category text null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sentry_alerts_critical_category_check'
      and conrelid = 'public.sentry_alerts'::regclass
  ) then
    alter table public.sentry_alerts
      add constraint sentry_alerts_critical_category_check check (
        critical_category is null
        or critical_category in ('database', 'auth', 'payment')
      );
  end if;
end
$$;

-- Satu baris per kejadian agar jendela 3-dalam-10-menit dan ringkasan
-- 24 jam Briefing Pagi dihitung dari waktu kejadian sebenarnya,
-- bukan perkiraan jendela tetap.
create table if not exists public.sentry_alert_occurrences (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.sentry_alerts(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  request_id text null
);

create index if not exists idx_sentry_alert_occurrences_alert_time
  on public.sentry_alert_occurrences (alert_id, occurred_at desc);
create index if not exists idx_sentry_alert_occurrences_time
  on public.sentry_alert_occurrences (occurred_at desc);

alter table public.sentry_alert_occurrences enable row level security;

drop policy if exists sentry_alert_occurrences_owner_select
  on public.sentry_alert_occurrences;
create policy sentry_alert_occurrences_owner_select
  on public.sentry_alert_occurrences
  for select to authenticated
  using (public.is_owner());

revoke all on public.sentry_alert_occurrences from anon;
revoke insert, update, delete, truncate, trigger, references
  on public.sentry_alert_occurrences from authenticated;
grant select on public.sentry_alert_occurrences to authenticated;
grant all on public.sentry_alert_occurrences to service_role;

drop trigger if exists trg_sentry_alerts_updated_at on public.sentry_alerts;
create trigger trg_sentry_alerts_updated_at
  before update on public.sentry_alerts
  for each row execute function public.set_updated_at();

alter table public.sentry_alerts enable row level security;

-- Hanya Owner yang dapat membaca tabel sentry_alerts.
-- Penulisan hanya lewat server menggunakan service_role.
drop policy if exists sentry_alerts_owner_select on public.sentry_alerts;
create policy sentry_alerts_owner_select on public.sentry_alerts
  for select to authenticated
  using (public.is_owner());

revoke all on public.sentry_alerts from anon;
revoke insert, update, delete, truncate, trigger, references
  on public.sentry_alerts from authenticated;
grant select on public.sentry_alerts to authenticated;
grant all on public.sentry_alerts to service_role;

-- Buang tanda tangan lama dan baru agar migrasi aman dijalankan ulang
-- sesudah versi mana pun terpasang (tipe return berubah).
drop function if exists public.record_sentry_alert(
  text, text, text, text, text, text, text, jsonb, text, timestamptz
);
drop function if exists public.record_sentry_alert(
  text, text, text, text, text, text, text, text, jsonb, text, timestamptz
);

create function public.record_sentry_alert(
  p_dedup_key text,
  p_sentry_issue_id text default null,
  p_project_slug text default null,
  p_title text default 'Alert Sentry',
  p_culprit text default null,
  p_level text default 'error',
  p_critical_category text default null,
  p_sentry_url text default null,
  p_payload jsonb default '{}'::jsonb,
  p_request_id text default null,
  p_now timestamptz default now()
)
returns table (
  id uuid,
  dedup_key text,
  sentry_issue_id text,
  project_slug text,
  title text,
  culprit text,
  level text,
  critical_category text,
  status text,
  occurrence_count bigint,
  first_seen_at timestamptz,
  last_seen_at timestamptz,
  last_notified_at timestamptz,
  escalation_count int,
  last_request_id text,
  approval_id uuid,
  channel_message_id uuid,
  sentry_url text,
  is_new boolean,
  is_duplicate_delivery boolean,
  should_notify boolean,
  is_critical boolean,
  recent_count_10m int,
  is_reescalation boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_dedup_key text := nullif(btrim(coalesce(p_dedup_key, '')), '');
  v_issue_id text := nullif(btrim(coalesce(p_sentry_issue_id, '')), '');
  v_project_slug text := nullif(btrim(coalesce(p_project_slug, '')), '');
  v_title_input text := nullif(btrim(coalesce(p_title, '')), '');
  v_title text := left(coalesce(v_title_input, 'Alert Sentry'), 500);
  v_culprit text := case
    when p_culprit is not null and btrim(p_culprit) <> '' then left(btrim(p_culprit), 500)
    else null
  end;
  v_level text := case
    when lower(btrim(coalesce(p_level, ''))) in ('fatal', 'error', 'warning', 'info', 'debug', 'unknown')
      then lower(btrim(p_level))
    else 'unknown'
  end;
  v_category text := case
    when lower(btrim(coalesce(p_critical_category, ''))) in ('database', 'auth', 'payment')
      then lower(btrim(p_critical_category))
    else null
  end;
  v_sentry_url text := case
    when p_sentry_url is not null and btrim(p_sentry_url) <> '' then left(btrim(p_sentry_url), 1000)
    else null
  end;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_request_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_row public.sentry_alerts%rowtype;
  v_old_rank int;
  v_new_rank int;
  v_merged_level text;
  v_merged_category text;
  v_merged_status text;
  v_new_count bigint;
  v_recent_10m int := 0;
  v_should_notify boolean := false;
  v_is_new boolean := false;
  v_is_duplicate boolean := false;
  v_is_critical boolean := false;
  v_is_reescalation boolean := false;
begin
  if v_dedup_key is null then
    raise exception 'p_dedup_key wajib diisi';
  end if;

  -- Kunci transaksi per dedup_key agar upsert, hitungan, dan keputusan notifikasi atomik.
  perform pg_advisory_xact_lock(hashtextextended(v_dedup_key, 0));

  select *
  into v_row
  from public.sentry_alerts sa
  where sa.dedup_key = v_dedup_key
  for update;

  if not found then
    v_is_new := true;
    v_is_duplicate := false;
    v_should_notify := true;

    insert into public.sentry_alerts (
      dedup_key,
      sentry_issue_id,
      project_slug,
      title,
      culprit,
      level,
      critical_category,
      status,
      occurrence_count,
      first_seen_at,
      last_seen_at,
      last_notified_at,
      escalation_count,
      last_request_id,
      sentry_url,
      payload,
      created_at,
      updated_at
    )
    values (
      v_dedup_key,
      v_issue_id,
      v_project_slug,
      v_title,
      v_culprit,
      v_level,
      v_category,
      'open',
      1,
      v_now,
      v_now,
      v_now,
      1,
      v_request_id,
      v_sentry_url,
      v_payload,
      v_now,
      v_now
    )
    returning * into v_row;

    insert into public.sentry_alert_occurrences (alert_id, occurred_at, request_id)
    values (v_row.id, v_now, v_request_id);

    v_recent_10m := 1;
    -- Kritis ACC: fatal, atau error database/auth/payment sejak kejadian pertama.
    v_is_critical := (v_row.level = 'fatal')
      or (v_row.level = 'error' and v_row.critical_category is not null);
  elsif v_request_id is not null and v_row.last_request_id = v_request_id then
    -- Delivery ulang dengan Request-ID yang sama: tidak menaikkan hitungan.
    v_is_new := false;
    v_is_duplicate := true;
    v_should_notify := false;
    v_is_critical := false;

    select count(*)::int
    into v_recent_10m
    from public.sentry_alert_occurrences so
    where so.alert_id = v_row.id
      and so.occurred_at > v_now - interval '10 minutes';
  else
    v_is_new := false;
    v_is_duplicate := false;
    v_new_count := v_row.occurrence_count + 1;

    v_old_rank := case v_row.level
      when 'fatal' then 5
      when 'error' then 4
      when 'warning' then 3
      when 'info' then 2
      when 'debug' then 1
      else 0
    end;
    v_new_rank := case v_level
      when 'fatal' then 5
      when 'error' then 4
      when 'warning' then 3
      when 'info' then 2
      when 'debug' then 1
      else 0
    end;
    v_merged_level := case
      when v_new_rank >= v_old_rank then v_level
      else v_row.level
    end;
    v_merged_category := coalesce(v_category, v_row.critical_category);

    -- Status resolved kembali open (regression); acknowledged tetap.
    v_merged_status := case
      when v_row.status = 'resolved' then 'open'
      else v_row.status
    end;

    insert into public.sentry_alert_occurrences (alert_id, occurred_at, request_id)
    values (v_row.id, v_now, v_request_id);

    -- Bersihkan kejadian lama alert ini; ringkasan briefing cukup 24 jam,
    -- disimpan 30 hari untuk penelusuran.
    delete from public.sentry_alert_occurrences so
    where so.alert_id = v_row.id
      and so.occurred_at < v_now - interval '30 days';

    select count(*)::int
    into v_recent_10m
    from public.sentry_alert_occurrences so
    where so.alert_id = v_row.id
      and so.occurred_at > v_now - interval '10 minutes';

    -- Kritis ACC: fatal, error database/auth/payment, atau 3 dalam 10 menit.
    v_is_critical := (v_merged_level = 'fatal')
      or (
        v_merged_level = 'error'
        and (v_merged_category is not null or v_recent_10m >= 3)
      );

    -- Eskalasi ulang ACC: masih terjadi sesudah 60 menit sejak notifikasi
    -- terakhir, untuk alert kritis atau level error/fatal.
    v_is_reescalation := (
      (v_is_critical or v_merged_level in ('error', 'fatal'))
      and (
        v_row.last_notified_at is null
        or (v_now - v_row.last_notified_at) >= interval '60 minutes'
      )
    );

    v_should_notify := (
      -- Regression: alert resolved muncul lagi.
      v_row.status = 'resolved'
      -- Baru melewati ambang burst 3 dalam 10 menit.
      or (v_merged_level in ('error', 'fatal') and v_recent_10m = 3)
      -- Baru naik ke fatal.
      or (v_merged_level = 'fatal' and v_row.level <> 'fatal')
      -- Baru terdeteksi kategori kritis database/auth/payment.
      or (
        v_merged_level = 'error'
        and v_merged_category is not null
        and v_row.critical_category is null
      )
      -- Eskalasi ulang sesudah 60 menit.
      or v_is_reescalation
    );

    update public.sentry_alerts sa
    set
      sentry_issue_id = coalesce(v_issue_id, sa.sentry_issue_id),
      project_slug = coalesce(v_project_slug, sa.project_slug),
      title = case when v_title_input is not null then v_title else sa.title end,
      culprit = coalesce(v_culprit, sa.culprit),
      level = v_merged_level,
      critical_category = v_merged_category,
      status = v_merged_status,
      occurrence_count = v_new_count,
      last_seen_at = v_now,
      last_notified_at = case when v_should_notify then v_now else sa.last_notified_at end,
      escalation_count = case when v_should_notify then sa.escalation_count + 1 else sa.escalation_count end,
      last_request_id = coalesce(v_request_id, sa.last_request_id),
      sentry_url = coalesce(v_sentry_url, sa.sentry_url),
      payload = case when v_payload <> '{}'::jsonb then v_payload else sa.payload end,
      updated_at = v_now
    where sa.id = v_row.id
    returning * into v_row;

    -- Flag eskalasi ulang hanya bermakna bila notifikasi benar terkirim.
    v_is_reescalation := v_is_reescalation and v_should_notify;
  end if;

  return query
  select
    v_row.id,
    v_row.dedup_key,
    v_row.sentry_issue_id,
    v_row.project_slug,
    v_row.title,
    v_row.culprit,
    v_row.level,
    v_row.critical_category,
    v_row.status,
    v_row.occurrence_count,
    v_row.first_seen_at,
    v_row.last_seen_at,
    v_row.last_notified_at,
    v_row.escalation_count,
    v_row.last_request_id,
    v_row.approval_id,
    v_row.channel_message_id,
    v_row.sentry_url,
    v_is_new,
    v_is_duplicate,
    v_should_notify,
    v_is_critical,
    v_recent_10m,
    v_is_reescalation;
end;
$$;

revoke all on function public.record_sentry_alert(
  text, text, text, text, text, text, text, text, jsonb, text, timestamptz
) from public;
revoke execute on function public.record_sentry_alert(
  text, text, text, text, text, text, text, text, jsonb, text, timestamptz
) from anon, authenticated;
grant execute on function public.record_sentry_alert(
  text, text, text, text, text, text, text, text, jsonb, text, timestamptz
) to service_role;

commit;

-- Verifikasi sesudah migrasi dijalankan di Supabase SQL Editor:
--
-- 1. Cek tabel dan kolom:
--    select column_name, data_type, is_nullable
--    from information_schema.columns
--    where table_schema = 'public' and table_name = 'sentry_alerts'
--    order by ordinal_position;
--
-- 2. Cek RLS aktif dan policy hanya SELECT untuk authenticated (Owner):
--    select relrowsecurity, relforcerowsecurity
--    from pg_class
--    where oid = 'public.sentry_alerts'::regclass;
--
--    select policyname, cmd, roles, qual
--    from pg_policies
--    where schemaname = 'public' and tablename = 'sentry_alerts';
--
-- 3. Cek tabel kejadian untuk jendela 10 menit dan ringkasan briefing:
--    select count(*) from public.sentry_alert_occurrences;
--
-- 4. Cek grant tabel (anon kosong, authenticated hanya SELECT, service_role penuh):
--    select grantee, privilege_type
--    from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'sentry_alerts'
--    order by grantee, privilege_type;
--
-- 5. Cek fungsi dan hak eksekusi (hanya service_role):
--    select routine_name, security_type
--    from information_schema.routines
--    where routine_schema = 'public' and routine_name = 'record_sentry_alert';
--
--    select grantee, privilege_type
--    from information_schema.routine_privileges
--    where routine_schema = 'public' and routine_name = 'record_sentry_alert'
--    order by grantee, privilege_type;
