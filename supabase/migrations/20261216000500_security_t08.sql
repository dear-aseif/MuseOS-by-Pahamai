-- T-08 (audit 16 Des 2026): upsert_push_subscription tidak boleh menimpa
-- langganan milik pemakai lain. Sebelumnya konflik endpoint memindahkan
-- user_id ke pemanggil terakhir, sehingga siapa pun yang tahu URL endpoint
-- push Owner bisa mengambil alih/mematikan notifikasi Owner.
-- Sekarang: hanya Owner aktif yang boleh mendaftar, dan konflik endpoint
-- milik pemakai lain ditolak (42501) tanpa mengubah baris tersebut.
-- Perangkat yang berpindah akun harus menghapus langganan lama dulu dari
-- akun lama (atau Owner menghapusnya), baru mendaftar ulang.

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

  if not exists (
    select 1
    from public.users
    where id = v_uid
      and role = 'owner'
      and is_active = true
  ) then
    raise exception 'Hanya Owner aktif yang boleh mendaftarkan langganan push.'
      using errcode = '42501';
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
    set p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent
    where public.push_subscriptions.user_id = v_uid
  returning id into v_id;

  if v_id is null then
    raise exception 'Endpoint langganan push sudah terdaftar untuk akun lain.'
      using errcode = '42501';
  end if;

  return v_id;
end;
$$;

revoke all on function public.upsert_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated, service_role;
