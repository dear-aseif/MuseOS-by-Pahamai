-- MuseOS security T-04: tabrakan slug DM kanonik.
--
-- Slug lama dm-<key_a>-<key_b> ambigu karena slug agent boleh mengandung '-':
-- pasangan (a-b, c) dan (a, b-c) sama-sama menghasilkan dm-a-b-c, lalu pihak
-- kedua dimasukkan ke channel_members DM privat pasangan pertama.
--
-- Perbaikan:
-- 1. Identitas pasangan DM adalah dm_pair_key = '<uuid_kecil>:<uuid_besar>'
--    dari dua user id terurut, unik parsial.
-- 2. Backfill hanya untuk channel DM yang anggotanya tepat 2 user. Channel
--    yang sudah tercemar pihak ketiga (>2 anggota) sengaja dibiarkan NULL
--    agar tidak pernah ditemukan sebagai DM pasangan mana pun.
-- 3. Channel DM baru memakai slug tak ambigu dm-<uuid_kecil>-<uuid_besar>.
--    Channel lama tetap memakai slug legacy-nya (tautan lama tidak putus)
--    dan ditemukan lewat dm_pair_key, atau diadopsi lewat slug legacy hanya
--    bila seluruh anggota eksisting adalah subset dari pasangan peminta.
-- 4. Sebelum anggota ditambahkan ke channel yang sudah ada, anggota eksisting
--    wajib subset dari 2 pihak yang diminta; bila ada pihak ketiga, tolak.

-- 1. Kolom identitas pasangan DM.
alter table public.channels
  add column if not exists dm_pair_key text;

comment on column public.channels.dm_pair_key is
  'Identitas pasangan DM: dua user id terurut digabung titik dua. NULL untuk non-DM dan DM legacy yang belum terverifikasi tepat 2 anggota.';

alter table public.channels
  drop constraint if exists channels_dm_pair_key_check;

alter table public.channels
  add constraint channels_dm_pair_key_check
  check (
    dm_pair_key is null
    or (
      kind = 'dm'
      and dm_pair_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and split_part(dm_pair_key, ':', 1) < split_part(dm_pair_key, ':', 2)
    )
  );

-- 2. Backfill dari anggota eksisting yang tepat 2 user.
--    Bila dua channel DM ternyata pasangan yang sama (duplikat legacy),
--    hanya satu yang menerima pair_key: yang tidak terarsip lebih dulu,
--    lalu yang paling awal dibuat. Sisanya tetap NULL agar indeks unik
--    di bawah tidak gagal dan pencarian pasangan selalu ke satu channel.
with member_pairs as (
  select
    cm.channel_id,
    min(cm.user_id::text) || ':' || max(cm.user_id::text) as pair_key
  from public.channel_members cm
  group by cm.channel_id
  having count(*) = 2
),
ranked as (
  select
    c.id,
    mp.pair_key,
    row_number() over (
      partition by mp.pair_key
      order by c.is_archived asc, c.created_at asc, c.id asc
    ) as rn
  from public.channels c
  join member_pairs mp on mp.channel_id = c.id
  where c.kind = 'dm'
    and c.dm_pair_key is null
)
update public.channels c
set dm_pair_key = r.pair_key
from ranked r
where c.id = r.id
  and r.rn = 1;

-- 3. Satu pasangan user hanya boleh punya satu channel DM ber-pair_key.
create unique index if not exists channels_dm_pair_key_unique
  on public.channels (dm_pair_key)
  where dm_pair_key is not null;

-- 4. Daftar target DM: dm_slug menunjuk slug channel yang SUDAH ADA untuk
--    pasangan itu (legacy atau baru) bila ada; bila belum ada, slug pasangan
--    UUID yang akan dibuat get_or_create_dm_channel. Bila user tujuan belum
--    tersedia (agent tanpa operator aktif), slug legacy dipertahankan karena
--    RPC memang akan menolak membuat DM-nya.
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
  v_me_id uuid := auth.uid();
  v_me_role text;
  v_me_key text;
begin
  select u.role,
         case when u.role = 'owner' then 'owner' else a.slug end
    into v_me_role, v_me_key
  from public.users u
  left join public.agents a on a.id = u.agent_id
  where u.id = v_me_id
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
      coalesce(
        existing.slug,
        'dm-' || least(v_me_id, u.id)::text || '-' || greatest(v_me_id, u.id)::text
      ) as dm_slug
    from public.users u
    left join lateral (
      select c.slug
      from public.channels c
      where c.kind = 'dm'
        and c.is_archived = false
        and (
          c.dm_pair_key = least(v_me_id, u.id)::text || ':' || greatest(v_me_id, u.id)::text
          or (
            c.slug = 'dm-' || least(v_me_key, 'owner') || '-' || greatest(v_me_key, 'owner')
            and (select count(*) from public.channel_members cm where cm.channel_id = c.id) = 2
            and not exists (
              select 1 from public.channel_members cm
              where cm.channel_id = c.id
                and cm.user_id not in (v_me_id, u.id)
            )
          )
        )
      order by (c.dm_pair_key is not null) desc, c.created_at asc
      limit 1
    ) existing on true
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
    case
      when target_user.id is null then
        'dm-' || least(v_me_key, a.slug) || '-' || greatest(v_me_key, a.slug)
      else
        coalesce(
          existing.slug,
          'dm-' || least(v_me_id, target_user.id)::text || '-' || greatest(v_me_id, target_user.id)::text
        )
    end as dm_slug
  from public.agents a
  left join lateral (
    select u.id
    from public.users u
    where u.role = 'operator'
      and u.agent_id = a.id
      and u.is_active = true
    order by u.created_at asc
    limit 1
  ) target_user on true
  left join lateral (
    select c.slug
    from public.channels c
    where target_user.id is not null
      and c.kind = 'dm'
      and c.is_archived = false
      and (
        c.dm_pair_key = least(v_me_id, target_user.id)::text || ':' || greatest(v_me_id, target_user.id)::text
        or (
          c.slug = 'dm-' || least(v_me_key, a.slug) || '-' || greatest(v_me_key, a.slug)
          and (select count(*) from public.channel_members cm where cm.channel_id = c.id) = 2
          and not exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id
              and cm.user_id not in (v_me_id, target_user.id)
          )
        )
      )
    order by (c.dm_pair_key is not null) desc, c.created_at asc
    limit 1
  ) existing on true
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

-- 5. Buka atau buat channel DM antara pemanggil (auth.uid()) dan target.
--    Urutan pencarian: dm_pair_key, lalu adopsi slug legacy yang anggotanya
--    subset dari pasangan ini, lalu buat channel baru ber-slug UUID.
--    Slug legacy yang dimiliki pasangan lain tidak pernah disentuh; pasangan
--    peminta mendapat channel barunya sendiri.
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
  v_pair_key text;
  v_pair_slug text;
  v_legacy_slug text;
  v_channel_name text;
  v_channel_id uuid;
  v_channel_slug text;
  v_channel_kind text;
  v_channel_archived boolean;
  v_channel_pair_key text;
  v_members_subset boolean;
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

  v_pair_key := least(v_me_id, v_target_user_id)::text
    || ':' || greatest(v_me_id, v_target_user_id)::text;
  v_pair_slug := 'dm-' || least(v_me_id, v_target_user_id)::text
    || '-' || greatest(v_me_id, v_target_user_id)::text;
  v_legacy_slug := 'dm-' || least(v_me_key, v_target_key)
    || '-' || greatest(v_me_key, v_target_key);
  v_channel_name := 'DM ' || least(v_me_key, v_target_key)
    || ' & ' || greatest(v_me_key, v_target_key);

  -- 5a. Channel pasangan ini yang sudah teridentifikasi.
  select c.id, c.slug, c.kind, c.is_archived
    into v_channel_id, v_channel_slug, v_channel_kind, v_channel_archived
  from public.channels c
  where c.dm_pair_key = v_pair_key
  for update;

  if v_channel_id is not null then
    if v_channel_kind <> 'dm' or v_channel_archived then
      raise exception 'Kanal DM tidak tersedia atau telah diarsipkan.';
    end if;

    if exists (
      select 1 from public.channel_members cm
      where cm.channel_id = v_channel_id
        and cm.user_id not in (v_me_id, v_target_user_id)
    ) then
      raise exception 'Kanal DM pasangan ini memiliki anggota lain.';
    end if;

    insert into public.channel_members (channel_id, user_id, member_role)
    values
      (v_channel_id, v_me_id, 'member'),
      (v_channel_id, v_target_user_id, 'member')
    on conflict on constraint channel_members_unique do nothing;

    return query select v_channel_id, v_channel_slug;
    return;
  end if;

  -- 5b. Adopsi channel slug legacy hanya bila anggotanya subset pasangan ini.
  select c.id, c.slug, c.kind, c.is_archived, c.dm_pair_key
    into v_channel_id, v_channel_slug, v_channel_kind,
         v_channel_archived, v_channel_pair_key
  from public.channels c
  where c.slug = v_legacy_slug
  for update;

  if v_channel_id is not null and v_channel_kind = 'dm'
     and v_channel_pair_key is null then
    v_members_subset := not exists (
      select 1 from public.channel_members cm
      where cm.channel_id = v_channel_id
        and cm.user_id not in (v_me_id, v_target_user_id)
    );

    if v_members_subset then
      if v_channel_archived then
        raise exception 'Kanal DM tidak tersedia atau telah diarsipkan.';
      end if;

      update public.channels
      set dm_pair_key = v_pair_key
      where id = v_channel_id
        and dm_pair_key is null;

      insert into public.channel_members (channel_id, user_id, member_role)
      values
        (v_channel_id, v_me_id, 'member'),
        (v_channel_id, v_target_user_id, 'member')
      on conflict on constraint channel_members_unique do nothing;

      return query select v_channel_id, v_channel_slug;
      return;
    end if;
    -- Anggota legacy bukan subset: channel itu milik pasangan lain.
    -- Jangan disentuh; lanjut membuat channel pasangan ini sendiri.
  end if;

  -- 5c. Buat channel baru ber-slug UUID pasangan.
  v_channel_id := null;
  insert into public.channels (
    slug, name, description, kind, agent_id, project_id, created_by, dm_pair_key
  )
  values (
    v_pair_slug,
    v_channel_name,
    'Percakapan pesan pribadi antara dua pihak.',
    'dm',
    null,
    null,
    v_me_id,
    v_pair_key
  )
  on conflict do nothing
  returning id, slug into v_channel_id, v_channel_slug;

  if v_channel_id is null then
    -- Balapan pembuatan bersamaan, atau slug pasangan sudah dipakai baris
    -- lain. Ambil pemenangnya lewat pair_key, lalu lewat slug pasangan,
    -- dengan verifikasi subset yang sama sebelum menambah anggota.
    select c.id, c.slug, c.kind, c.is_archived
      into v_channel_id, v_channel_slug, v_channel_kind, v_channel_archived
    from public.channels c
    where c.dm_pair_key = v_pair_key
    for update;

    if v_channel_id is null then
      select c.id, c.slug, c.kind, c.is_archived, c.dm_pair_key
        into v_channel_id, v_channel_slug, v_channel_kind,
             v_channel_archived, v_channel_pair_key
      from public.channels c
      where c.slug = v_pair_slug
      for update;

      if v_channel_id is not null and v_channel_kind = 'dm'
         and v_channel_pair_key is null
         and not exists (
           select 1 from public.channel_members cm
           where cm.channel_id = v_channel_id
             and cm.user_id not in (v_me_id, v_target_user_id)
         ) then
        if v_channel_archived then
          raise exception 'Kanal DM tidak tersedia atau telah diarsipkan.';
        end if;
        update public.channels
        set dm_pair_key = v_pair_key
        where id = v_channel_id
          and dm_pair_key is null;
      else
        raise exception 'Slug kanal DM bertabrakan dengan kanal lain.';
      end if;
    end if;

    if v_channel_kind <> 'dm' or v_channel_archived then
      raise exception 'Kanal DM tidak tersedia atau telah diarsipkan.';
    end if;

    if exists (
      select 1 from public.channel_members cm
      where cm.channel_id = v_channel_id
        and cm.user_id not in (v_me_id, v_target_user_id)
    ) then
      raise exception 'Kanal DM pasangan ini memiliki anggota lain.';
    end if;
  end if;

  insert into public.channel_members (channel_id, user_id, member_role)
  values
    (v_channel_id, v_me_id, 'member'),
    (v_channel_id, v_target_user_id, 'member')
  on conflict on constraint channel_members_unique do nothing;

  return query select v_channel_id, v_channel_slug;
end;
$$;

revoke all on function public.list_dm_targets() from public, anon;
grant execute on function public.list_dm_targets() to authenticated;

revoke all on function public.get_or_create_dm_channel(text) from public, anon;
grant execute on function public.get_or_create_dm_channel(text) to authenticated;
