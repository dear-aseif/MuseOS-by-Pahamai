-- MuseOS: tambah kolom platform pada tabel public.agents.
-- Keputusan Owner 24 Des 2026 siang: platform disimpan sebagai data,
-- bukan lagi ditebak semata dari slug.
--
-- Urutan jalankan di Supabase SQL Editor:
--   1. Jalankan migrasi ini terlebih dahulu (20261224000100_agents_platform).
--   2. Lanjutkan dengan 20261224000200_rename_agent_rpc.
--
-- Idempoten: aman dijalankan ulang tanpa menimpa platform agent yang sudah diisi.

begin;

alter table public.agents
  add column if not exists platform text;

-- Isi awal agent lama dari tebakan yang sudah berlaku:
-- slug atau nama mengandung "hermes" (case-insensitive) menjadi Hermes,
-- selain itu Muse.
update public.agents
set platform = case
  when lower(coalesce(slug, '')) like '%hermes%'
    or lower(coalesce(name, '')) like '%hermes%'
  then 'Hermes'
  else 'Muse'
end
where platform is null or btrim(platform) = '';

alter table public.agents
  alter column platform set default 'Muse';

alter table public.agents
  alter column platform set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'agents_platform_length_check'
      and conrelid = 'public.agents'::regclass
  ) then
    alter table public.agents
      add constraint agents_platform_length_check
      check (char_length(btrim(platform)) between 1 and 60);
  end if;
end
$$;

commit;
