-- MuseOS Diet CPU Shell: fungsi RPC batch aditif untuk membaca daftar agent_id
-- anggota pada banyak kanal sekaligus dalam satu panggilan database.
--
-- Sifat migrasi:
-- - 100% aditif (tidak mengubah tabel, kolom, indeks, trigger, atau fungsi lama).
-- - Menegakkan aturan akses yang sama persis dengan public.get_channel_member_agent_ids(uuid):
--   * Hanya kanal tidak terarsip yang boleh diakses pengguna (public.can_access_channel).
--   * Hanya operator aktif dengan agent_id tidak null.
--   * Untuk kanal DM, mengecualikan pengguna yang sedang masuk (auth.uid()).

create or replace function public.get_channels_member_agent_ids(p_channel_ids uuid[])
returns table (channel_id uuid, agent_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select distinct cm.channel_id, u.agent_id
  from unnest(coalesce(p_channel_ids, '{}'::uuid[])) as req(channel_id)
  join public.channels c
    on c.id = req.channel_id
   and c.is_archived = false
  join public.channel_members cm
    on cm.channel_id = c.id
  join public.users u
    on u.id = cm.user_id
  where public.can_access_channel(c.id)
    and u.role = 'operator'
    and u.is_active = true
    and u.agent_id is not null
    and (c.kind <> 'dm' or cm.user_id <> auth.uid());
$$;

revoke all on function public.get_channels_member_agent_ids(uuid[]) from public, anon;
grant execute on function public.get_channels_member_agent_ids(uuid[]) to authenticated;
