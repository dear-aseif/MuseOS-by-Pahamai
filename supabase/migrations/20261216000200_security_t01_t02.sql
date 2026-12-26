-- Perbaikan T-01 (bypass must_change_password) dan T-02 (akun nonaktif
-- masih mengakses DM/proyek/Storage) dari audit keamanan 16 Des 2026.
--
-- 1. Trigger prevent_operator_privilege_escalation() kini juga mengunci
--    must_change_password dan email untuk non-Owner, jadi flag tidak bisa
--    dimatikan sendiri lewat PATCH PostgREST tanpa mengganti kata sandi.
--    Penghapusan flag yang sah berjalan lewat service_role
--    (POST /api/auth/complete-password-change, auth.uid() null) setelah
--    kata sandi terbukti berubah di server.
-- 2. current_user_role() dan current_user_agent_id() mengembalikan null
--    selama must_change_password = true: akun ber-kata-sandi-sementara
--    belum punya peran, sehingga policy RLS berbasis helper ini tertutup
--    termasuk untuk query PostgREST langsung, bukan hanya Web API.
--    Baris users milik sendiri tetap terbaca (policy id = auth.uid())
--    agar middleware, halaman reset, dan endpoint di atas bisa bekerja.
-- 3. is_channel_member() dan can_access_project() mensyaratkan
--    current_user_role() is not null, jadi keanggotaan kanal/proyek yang
--    belum dicabut tidak lagi membuka akses bagi akun nonaktif (atau yang
--    masih wajib ganti kata sandi) selama JWT-nya masih hidup.
-- 4. upsert_push_subscription() menolak akun tanpa peran aktif yang sama.
--
-- Seluruh definisi di bawah adalah definisi terakhir dari migrasi
-- sebelumnya (20261123000200_v1_rls.sql dan
-- 20261123002600_push_subscriptions.sql) ditambah syarat di atas saja.

-- Jaga-jaga bila migrasi kolom flag belum pernah jalan di instance ini;
-- trigger di bawah merujuk kolom tersebut.
alter table public.users
  add column if not exists must_change_password boolean not null default false;

-- 1. Peran dan ikatan agent hanya untuk akun aktif yang sudah mengganti
--    kata sandi sementara.
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.role
  from public.users u
  where u.id = auth.uid()
    and u.is_active = true
    and coalesce(u.must_change_password, false) = false
  limit 1;
$$;

create or replace function public.current_user_agent_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.agent_id
  from public.users u
  where u.id = auth.uid()
    and u.is_active = true
    and coalesce(u.must_change_password, false) = false
  limit 1;
$$;

-- 2. Keanggotaan kanal/proyek hanya berlaku untuk akun berperan aktif.
create or replace function public.is_channel_member(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() is not null
    and exists (
      select 1
      from public.channel_members cm
      where cm.channel_id = p_channel_id
        and cm.user_id = auth.uid()
    );
$$;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() is not null
    and (
      public.is_owner()
      or exists (
        select 1
        from public.projects p
        where p.id = p_project_id
          and (
            p.lead_agent_id = public.current_user_agent_id()
            or exists (
              select 1
              from public.channels c
              join public.channel_members cm on cm.channel_id = c.id
              where c.project_id = p.id
                and c.kind = 'project'
                and cm.user_id = auth.uid()
            )
          )
      )
    );
$$;

-- 3. Kunci must_change_password dan email untuk non-Owner, di samping
--    role, agent_id, dan is_active yang sudah dikunci sebelumnya.
create or replace function public.prevent_operator_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.role is distinct from old.role then
      raise exception 'Operator tidak diizinkan mengubah role akun.';
    end if;
    if new.agent_id is distinct from old.agent_id then
      raise exception 'Operator tidak diizinkan mengubah ikatan agent.';
    end if;
    if new.is_active is distinct from old.is_active then
      raise exception 'Operator tidak diizinkan mengubah status aktif akun.';
    end if;
    if new.must_change_password is distinct from old.must_change_password then
      raise exception 'Operator tidak diizinkan mengubah status wajib ganti kata sandi.';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Operator tidak diizinkan mengubah email akun.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_users_prevent_escalation on public.users;
create trigger trg_users_prevent_escalation
  before update on public.users
  for each row execute function public.prevent_operator_privilege_escalation();

-- 4. Langganan push hanya untuk akun berperan aktif.
create or replace function public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null or public.current_user_role() is null then
    raise exception 'Autentikasi diperlukan.' using errcode = '42501';
  end if;

  insert into public.push_subscriptions (
    user_id,
    endpoint,
    p256dh,
    auth,
    user_agent
  )
  values (
    v_uid,
    p_endpoint,
    p_p256dh,
    p_auth,
    p_user_agent
  )
  on conflict (endpoint) do update
    set user_id = v_uid,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.upsert_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated, service_role;
