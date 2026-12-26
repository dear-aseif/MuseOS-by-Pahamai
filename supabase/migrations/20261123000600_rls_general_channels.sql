-- MuseOS Task 1: perbaikan RLS (ditemukan saat perancangan pengujian)
--
-- Celah: can_access_channel() pada migrasi 000200 hanya mengizinkan Operator
-- untuk channel kind 'division' (milik agent-nya) dan 'project' (anggota).
-- Channel kind 'general' (#umum, #pengumuman) tidak punya jalur akses sama
-- sekali, sehingga hanya Owner yang dapat melihatnya. Operator seharusnya
-- melihat channel general selama akunnya aktif.
--
-- Perbaikan: definisi ulang fungsi (create or replace), tanpa mengedit migrasi
-- lama. Semua policy channels, channel_members, dan messages yang memakai
-- can_access_channel() otomatis ikut benar.
--
-- Catatan keamanan: akses general hanya untuk user aktif yang ada di tabel users
-- (current_user_role() null bila tidak ada baris atau tidak aktif), jadi akun
-- Auth yang belum diikat Owner tetap tidak melihat apa pun.

create or replace function public.can_access_channel(p_channel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_owner()
    or exists (
      select 1
      from public.channels c
      where c.id = p_channel_id
        and (
          (c.kind = 'general' and public.current_user_role() is not null)
          or (c.kind = 'division' and c.agent_id = public.current_user_agent_id())
          or (c.kind = 'project' and public.is_channel_member(c.id))
        )
    );
$$;
