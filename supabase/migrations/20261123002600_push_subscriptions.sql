-- MuseOS Task 40: Langganan Web Push Persetujuan ke HP Owner (public.push_subscriptions)
-- Tidak mengubah migrasi 1 sampai 25 maupun skema/RLS tabel lain.
--
-- Kebijakan akses & keamanan:
-- - Endpoint dan kunci langganan (p256dh, auth) adalah data perangkat pemakai
--   sendiri dan tidak pernah ditampilkan ke pemakai lain.
-- - RLS aktif penuh pada public.push_subscriptions:
--   * Pemakai sesi (authenticated) hanya boleh SELECT, INSERT, UPDATE, dan DELETE
--     baris miliknya sendiri (user_id = auth.uid()).
--   * Tidak ada kebijakan maupun hak akses untuk role anon.
--   * Pengiriman notifikasi push dari server memakai service_role (melewati RLS
--     seperti pola log error dan pemeriksaan penyiapan).
-- - Fungsi public.upsert_push_subscription bersifat security definer agar
--   pendaftaran ulang endpoint yang sama oleh pemakai sesi berbeda (perangkat
--   berpindah akun) dapat mengikat endpoint tersebut ke auth.uid() pemakai
--   terakhir tanpa membuka akses baca/hapus ke baris pemakai lain.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text null,
  created_at timestamptz not null default now(),
  last_success_at timestamptz null
);

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_self_select on public.push_subscriptions;
create policy push_subscriptions_self_select on public.push_subscriptions
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists push_subscriptions_self_insert on public.push_subscriptions;
create policy push_subscriptions_self_insert on public.push_subscriptions
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists push_subscriptions_self_update on public.push_subscriptions;
create policy push_subscriptions_self_update on public.push_subscriptions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists push_subscriptions_self_delete on public.push_subscriptions;
create policy push_subscriptions_self_delete on public.push_subscriptions
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.push_subscriptions from public, anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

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
  if v_uid is null then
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
