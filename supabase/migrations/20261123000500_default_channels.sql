-- MuseOS Task 1: channel default + keanggotaan default
-- Idempotent: aman dijalankan pada database yang masih kosong dari channel,
-- dan aman diulang (on conflict do nothing).
--
-- Catatan desain: channel_members mengikat USER (bukan agent). Karena akun dibuat
-- Owner setelah migrasi ini, keanggotaan default dibuat otomatis oleh trigger
-- pada tabel users (insert, atau perubahan role/agent_id/is_active), plus backfill
-- untuk baris users yang sudah ada saat migrasi dijalankan.
--   * #umum dan #pengumuman: semua operator (satu per agent).
--   * channel divisi: operator yang terikat ke agent pemilik divisi tersebut.
--   * Owner melihat semua lewat is_owner(), tidak perlu menjadi anggota.

insert into public.channels (slug, name, description, kind, agent_id)
values
  ('umum', 'umum', 'Ruang bersama seluruh tim dan agent.', 'general', null),
  ('pengumuman', 'pengumuman', 'Pengumuman resmi dari Owner untuk seluruh tim.', 'general', null)
on conflict (slug) do nothing;

insert into public.channels (slug, name, description, kind, agent_id)
select v.slug, v.name, v.description, 'division', a.id
from (values
  ('bisnis-elsa',    'bisnis-elsa',    'Divisi Business Development & Internal (Elsa).', 'elsa'),
  ('produk-sam',     'produk-sam',     'Divisi Product Development (Sam).',              'sam'),
  ('marketing-deva', 'marketing-deva', 'Divisi Marketing & Social Media (Deva).',        'deva'),
  ('security-lulu',  'security-lulu',  'Divisi Cybersecurity, Maintenance & Debugging (Lulu).', 'lulu')
) as v(slug, name, description, agent_slug)
join public.agents a on a.slug = v.agent_slug
on conflict (slug) do nothing;

-- Sinkronisasi keanggotaan default untuk satu user.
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

  -- Bersihkan keanggotaan default lama yang tidak lagi berlaku
  -- (hanya channel general dan division; channel proyek tidak disentuh).
  delete from public.channel_members cm
  using public.channels c
  where cm.channel_id = c.id
    and cm.user_id = u.id
    and (
      (c.kind = 'general' and (u.role <> 'operator' or u.is_active = false))
      or (c.kind = 'division' and (
            u.role <> 'operator'
            or u.is_active = false
            or c.agent_id is distinct from u.agent_id
          ))
    );

  if u.role = 'operator' and u.is_active = true then
    insert into public.channel_members (channel_id, user_id, member_role)
    select c.id, u.id, 'member'
    from public.channels c
    where c.kind = 'general'
       or (c.kind = 'division' and c.agent_id = u.agent_id)
    on conflict (channel_id, user_id) do nothing;
  end if;
end;
$$;

create or replace function public.trg_users_sync_default_channels()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.sync_default_channel_memberships(new.id);
  return new;
end;
$$;

drop trigger if exists trg_users_sync_default_channels on public.users;
create trigger trg_users_sync_default_channels
  after insert or update of role, agent_id, is_active on public.users
  for each row execute function public.trg_users_sync_default_channels();

-- Fungsi sinkronisasi hanya untuk dipakai trigger dan Owner lewat SQL editor,
-- bukan untuk dipanggil bebas lewat Data API.
revoke all on function public.sync_default_channel_memberships(uuid) from public, anon, authenticated;
revoke all on function public.trg_users_sync_default_channels() from public, anon, authenticated;

-- Backfill untuk user yang sudah ada saat migrasi dijalankan.
select public.sync_default_channel_memberships(id) from public.users;
