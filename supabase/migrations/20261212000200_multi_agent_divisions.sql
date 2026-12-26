-- MuseOS: Dukungan Divisi Multi-Agent & Peran Per Anggota
--
-- Sifat migrasi:
-- - Aditif & aman untuk data yang sudah ada.
-- - Menambahkan kolom opsional role_label pada channel_members untuk menyimpan
--   peran khusus per anggota dalam sebuah divisi (mis. "Lead Konten", "Editor").
-- - Melonggarkan constraint channels_kind_scope_check agar channel kind = 'division'
--   boleh memiliki agent_id = null (divisi multi-agent yang anggotanya dicatat
--   di channel_members), sementara divisi lama 1-agent tetap berlaku penuh.
-- - Memperbarui public.can_access_channel() agar operator anggota divisi di
--   channel_members dapat mengakses kanal divisi tersebut.
-- - Memperbarui public.sync_default_channel_memberships() agar keanggotaan
--   divisi multi-agent tidak ikut terhapus saat baris users diperbarui.

-- 1. Kolom aditif peran per anggota pada channel_members
alter table public.channel_members
  add column if not exists role_label text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'channel_members_role_label_length_check'
      and conrelid = 'public.channel_members'::regclass
  ) then
    alter table public.channel_members
      add constraint channel_members_role_label_length_check
      check (role_label is null or char_length(role_label) <= 80);
  end if;
end;
$$;

-- 2. Longgarkan scope check channels agar division boleh multi-agent (agent_id null)
alter table public.channels
  drop constraint if exists channels_kind_scope_check;

alter table public.channels
  add constraint channels_kind_scope_check
  check (
    (kind = 'division' and project_id is null)
    or (kind = 'project' and project_id is not null)
    or (kind = 'general' and project_id is null)
    or (kind = 'dm' and agent_id is null and project_id is null)
  );

-- 3. Perbarui can_access_channel() agar divisi multi-agent bisa diakses
--    oleh seluruh operator yang terdaftar di channel_members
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
              or (
                c.kind = 'division'
                and (
                  c.agent_id = public.current_user_agent_id()
                  or public.is_channel_member(c.id)
                )
              )
              or (c.kind = 'project' and public.is_channel_member(c.id))
            )
          )
        )
    );
$$;

-- 4. Perbarui sync_default_channel_memberships() agar tidak menghapus keanggotaan
--    divisi multi-agent milik operator aktif
create or replace function public.sync_default_channel_memberships(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  u public.users%rowtype;
begin
  select * into u from public.users where id = p_user_id;
  if not found then
    return;
  end if;

  -- Hanya bersihkan keanggotaan general/division bila user bukan lagi operator aktif.
  -- Untuk operator aktif, keanggotaan divisi tambahan (multi-agent) tetap dipertahankan.
  if u.role <> 'operator' or u.is_active = false then
    delete from public.channel_members cm
    using public.channels c
    where cm.channel_id = c.id
      and cm.user_id = u.id
      and c.kind in ('general', 'division');
    return;
  end if;

  insert into public.channel_members (channel_id, user_id, member_role)
  select c.id, u.id, 'member'
  from public.channels c
  where c.kind = 'general'
     or (c.kind = 'division' and c.agent_id = u.agent_id)
  on conflict (channel_id, user_id) do nothing;
end;
$$;
