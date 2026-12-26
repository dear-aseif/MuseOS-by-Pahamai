-- MuseOS: Kanal Umum Baru dengan Pilihan Anggota & Opsi Hanya Owner Menulis
--
-- Sifat migrasi:
-- - Aditif & aman untuk seluruh kanal yang sudah ada.
-- - Menambahkan kolom boolean owner_only_write (default false) pada public.channels.
-- - Memperbarui public.can_access_channel() agar kanal umum bawaan ('umum', 'pengumuman')
--   tetap dapat diakses semua pengguna aktif, sedangkan kanal umum baru menghormati
--   keanggotaan di channel_members (Owner tetap mengakses semua kanal).
-- - Menambahkan fungsi helper public.can_write_channel() dan menegakkan kebijakan
--   owner_only_write pada policy INSERT tabel messages untuk operator.

-- 1. Kolom aditif owner_only_write pada public.channels
alter table public.channels
  add column if not exists owner_only_write boolean not null default false;

-- 2. Perbarui can_access_channel() agar kanal umum baru menghormati channel_members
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
              or (
                c.kind = 'general'
                and (
                  (c.slug in ('umum', 'pengumuman') and public.current_user_role() is not null)
                  or public.is_channel_member(c.id)
                )
              )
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

-- 3. Helper keamanan tulis pesan: tolak operator pada kanal owner_only_write = true
create or replace function public.can_write_channel(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or (
      public.can_access_channel(p_channel_id)
      and exists (
        select 1
        from public.channels c
        where c.id = p_channel_id
          and coalesce(c.owner_only_write, false) = false
      )
    );
$$;

-- 4. Perbarui policy INSERT messages bagi operator agar memeriksa can_write_channel()
drop policy if exists messages_operator_insert on public.messages;
create policy messages_operator_insert on public.messages
  for insert to authenticated
  with check (
    public.can_write_channel(channel_id)
    and sender_user_id = auth.uid()
    and (
      sender_agent_id is null
      or sender_agent_id = public.current_user_agent_id()
    )
  );

-- 5. Perbarui sync_default_channel_memberships() agar operator baru hanya
--    otomatis bergabung ke kanal umum bawaan ('umum', 'pengumuman') dan divisi miliknya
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
  where (c.kind = 'general' and c.slug in ('umum', 'pengumuman'))
     or (c.kind = 'division' and c.agent_id = u.agent_id)
  on conflict (channel_id, user_id) do nothing;
end;
$$;
