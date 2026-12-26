-- MuseOS Task 4: dukungan channel Pesan Pribadi (DM) dan RLS privasi 2 pihak
-- Tidak mengubah migrasi 1-7; memperluas constraint channels.kind, fungsi
-- can_access_channel(), serta menyediakan fungsi RPC aman untuk daftar target
-- DM dan pembuatan percakapan DM otomatis saat pertama kali dibuka.

-- 1. Perluas jenis channel agar mendukung 'dm' (tanpa tabel baru)
alter table public.channels
  drop constraint if exists channels_kind_check;

alter table public.channels
  add constraint channels_kind_check
  check (kind in ('division', 'project', 'general', 'dm'));

alter table public.channels
  drop constraint if exists channels_kind_scope_check;

alter table public.channels
  add constraint channels_kind_scope_check
  check (
    (kind = 'division' and agent_id is not null and project_id is null)
    or (kind = 'project' and project_id is not null)
    or (kind = 'general' and project_id is null)
    or (kind = 'dm' and agent_id is null and project_id is null)
  );

-- 2. Perbarui can_access_channel() agar channel 'dm' hanya bisa diakses oleh
--    dua pihak yang tercatat di channel_members (pengguna lain ditolak RLS).
create or replace function public.can_access_channel(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1
      from public.channels c
      where c.id = p_channel_id
        and (
          (c.kind = 'dm' and public.is_channel_member(c.id))
          or (
            c.kind <> 'dm'
            and (
              public.is_owner()
              or (c.kind = 'general' and public.current_user_role() is not null)
              or (c.kind = 'division' and c.agent_id = public.current_user_agent_id())
              or (c.kind = 'project' and public.is_channel_member(c.id))
            )
          )
        )
    );
$$;

-- 3. Daftar target DM untuk sidebar (hanya data identitas publik internal:
--    Owner + 4 agent aktif; tidak mengekspos email atau pesan).
--    - Owner melihat 4 agent (elsa, sam, deva, lulu).
--    - Operator melihat Owner + 3 agent lain.
create or replace function public.list_dm_targets()
returns table (
  target_key text,
  display_name text,
  subtitle text,
  brand_color text,
  is_owner boolean,
  is_orchestrator boolean,
  dm_slug text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me_role text;
  v_me_key text;
begin
  select u.role,
         case when u.role = 'owner' then 'owner' else a.slug end
    into v_me_role, v_me_key
  from public.users u
  left join public.agents a on a.id = u.agent_id
  where u.id = auth.uid()
    and u.is_active = true
  limit 1;

  if v_me_role is null or v_me_key is null then
    return;
  end if;

  -- Untuk Operator: tampilkan Owner di urutan teratas
  if v_me_role = 'operator' then
    return query
    select
      'owner'::text as target_key,
      u.full_name as display_name,
      'Owner'::text as subtitle,
      '#0F172A'::text as brand_color,
      true as is_owner,
      false as is_orchestrator,
      'dm-' || least(v_me_key, 'owner') || '-' || greatest(v_me_key, 'owner') as dm_slug
    from public.users u
    where u.role = 'owner'
      and u.is_active = true
    order by u.created_at asc
    limit 1;
  end if;

  -- Tampilkan semua agent aktif (kecuali agent milik operator sendiri)
  return query
  select
    a.slug as target_key,
    a.name as display_name,
    a.division as subtitle,
    a.brand_color as brand_color,
    false as is_owner,
    a.is_orchestrator as is_orchestrator,
    'dm-' || least(v_me_key, a.slug) || '-' || greatest(v_me_key, a.slug) as dm_slug
  from public.agents a
  where a.is_active = true
    and a.slug <> v_me_key
  order by
    case a.slug
      when 'elsa' then 1
      when 'sam' then 2
      when 'deva' then 3
      when 'lulu' then 4
      else 99
    end,
    a.name asc;
end;
$$;

-- 4. Buka atau buat channel DM kanonik antara pemanggil (auth.uid()) dan target.
--    Selalu mengikat auth.uid() sebagai salah satu pihak sehingga pengguna
--    tidak mungkin membuat atau menyusup ke DM milik dua pihak lain.
create or replace function public.get_or_create_dm_channel(p_target_key text)
returns table (
  channel_id uuid,
  channel_slug text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me_id uuid := auth.uid();
  v_me_key text;
  v_target_user_id uuid;
  v_target_key text := lower(trim(coalesce(p_target_key, '')));
  v_slug text;
  v_channel_id uuid;
  v_channel_name text;
begin
  if v_me_id is null then
    raise exception 'Belum login.';
  end if;

  select case when u.role = 'owner' then 'owner' else a.slug end
    into v_me_key
  from public.users u
  left join public.agents a on a.id = u.agent_id
  where u.id = v_me_id
    and u.is_active = true
  limit 1;

  if v_me_key is null then
    raise exception 'Akun pengguna tidak aktif atau belum terikat.';
  end if;

  if v_target_key = '' or v_target_key = v_me_key then
    raise exception 'Target pesan pribadi tidak valid.';
  end if;

  if v_target_key = 'owner' then
    select u.id
      into v_target_user_id
    from public.users u
    where u.role = 'owner'
      and u.is_active = true
    order by u.created_at asc
    limit 1;
  else
    select u.id
      into v_target_user_id
    from public.users u
    join public.agents a on a.id = u.agent_id
    where u.role = 'operator'
      and u.is_active = true
      and a.slug = v_target_key
      and a.is_active = true
    order by u.created_at asc
    limit 1;
  end if;

  if v_target_user_id is null or v_target_user_id = v_me_id then
    raise exception 'Pengguna tujuan belum tersedia.';
  end if;

  v_slug := 'dm-' || least(v_me_key, v_target_key) || '-' || greatest(v_me_key, v_target_key);
  v_channel_name := 'DM ' || least(v_me_key, v_target_key) || ' & ' || greatest(v_me_key, v_target_key);

  insert into public.channels (slug, name, description, kind, agent_id, project_id, created_by)
  values (
    v_slug,
    v_channel_name,
    'Percakapan pesan pribadi antara dua pihak.',
    'dm',
    null,
    null,
    v_me_id
  )
  on conflict (slug) do nothing;

  select c.id
    into v_channel_id
  from public.channels c
  where c.slug = v_slug
    and c.kind = 'dm'
  limit 1;

  insert into public.channel_members (channel_id, user_id, member_role)
  values
    (v_channel_id, v_me_id, 'member'),
    (v_channel_id, v_target_user_id, 'member')
  on conflict on constraint channel_members_unique do nothing;

  return query select v_channel_id, v_slug;
end;
$$;

revoke all on function public.list_dm_targets() from public, anon;
grant execute on function public.list_dm_targets() to authenticated;

revoke all on function public.get_or_create_dm_channel(text) from public, anon;
grant execute on function public.get_or_create_dm_channel(text) to authenticated;
