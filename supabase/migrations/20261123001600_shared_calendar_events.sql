-- MuseOS Task 16: Kalender Bersama (public.calendar_events) dengan RLS ketat.
-- Tidak mengubah migrasi 1-15 maupun tabel inti v1.
-- Tanggal acara disimpan sebagai date (WITA) dan jam opsional sebagai time (WITA);
-- kolom audit waktu tetap menggunakan timestamptz.

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  event_date date not null,
  event_time time,
  category text not null check (
    category in ('content', 'maintenance', 'other')
  ),
  description text,
  project_id uuid references public.projects(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_by_agent_id uuid references public.agents(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_calendar_events_date_time
  on public.calendar_events(event_date asc, event_time asc nulls last);

create index if not exists idx_calendar_events_category
  on public.calendar_events(category);

drop trigger if exists trg_calendar_events_updated_at on public.calendar_events;
create trigger trg_calendar_events_updated_at
  before update on public.calendar_events
  for each row execute function public.set_updated_at();

-- RLS public.calendar_events (mengikuti pola public.shared_contexts Task 11):
-- - Semua anggota workspace (Owner & semua Operator) dapat membaca semua acara bersama
-- - Owner: baca, buat, sunting, hapus acara apa pun
-- - Operator: baca semua, buat acara baru, sunting & hapus hanya acara miliknya sendiri
-- - Jika proyek terkait diisi oleh Operator, proyek tersebut harus dapat diakses Operator
alter table public.calendar_events enable row level security;

drop policy if exists calendar_events_owner_all on public.calendar_events;
create policy calendar_events_owner_all on public.calendar_events
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists calendar_events_authenticated_select on public.calendar_events;
create policy calendar_events_authenticated_select on public.calendar_events
  for select to authenticated
  using (public.current_user_role() is not null);

drop policy if exists calendar_events_operator_insert on public.calendar_events;
create policy calendar_events_operator_insert on public.calendar_events
  for insert to authenticated
  with check (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
    and (
      created_by_agent_id is null
      or created_by_agent_id = public.current_user_agent_id()
    )
    and (
      project_id is null
      or public.can_access_project(project_id)
    )
  );

drop policy if exists calendar_events_operator_update_own on public.calendar_events;
create policy calendar_events_operator_update_own on public.calendar_events
  for update to authenticated
  using (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
  )
  with check (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
    and (
      project_id is null
      or public.can_access_project(project_id)
    )
  );

drop policy if exists calendar_events_operator_delete_own on public.calendar_events;
create policy calendar_events_operator_delete_own on public.calendar_events
  for delete to authenticated
  using (
    public.current_user_role() = 'operator'
    and created_by = auth.uid()
  );

-- Visibilitas nama pembuat dan agent pembuat pada halaman Kalender Bersama
create or replace function public.is_calendar_event_author(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and exists (
      select 1
      from public.calendar_events ce
      where ce.created_by = p_user_id
    );
$$;

drop policy if exists users_select_calendar_event_authors on public.users;
create policy users_select_calendar_event_authors on public.users
  for select to authenticated
  using (public.is_calendar_event_author(id));

create or replace function public.is_calendar_event_agent(p_agent_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and exists (
      select 1
      from public.calendar_events ce
      where ce.created_by_agent_id = p_agent_id
    );
$$;

drop policy if exists agents_select_calendar_event_authors on public.agents;
create policy agents_select_calendar_event_authors on public.agents
  for select to authenticated
  using (public.is_calendar_event_agent(id));

-- Grants Data API eksplisit
grant select on public.calendar_events to anon;
grant select, insert, update, delete on public.calendar_events to authenticated, service_role;
