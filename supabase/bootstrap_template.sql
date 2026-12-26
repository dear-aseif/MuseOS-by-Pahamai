-- MuseOS: TEMPLATE bootstrap akun (Task 1)
--
-- BUKAN migrasi. Jangan taruh di supabase/migrations dan jangan commit nilai asli.
-- Jalankan manual oleh Owner di Supabase Dashboard > SQL Editor (peran postgres)
-- SETELAH akun Auth dibuat lewat Dashboard > Authentication > Users > Add user
-- (centang "Auto Confirm User"). Ganti semua placeholder <...> dengan nilai asli
-- di editor saja, bukan di berkas ini.
--
-- Aturan: tepat 1 Owner (agent_id null) dan 1 Operator per agent, masing-masing
-- terikat ke tepat satu agent dari tabel agents (lihat kolom slug). Satu agent
-- satu akun operator.
-- Keanggotaan channel default (#umum, #pengumuman, channel divisi) dibuat otomatis
-- oleh trigger setelah baris users dimasukkan.

-- 1) OWNER
insert into public.users (id, email, full_name, role, agent_id)
select au.id, au.email, '<NAMA_LENGKAP_OWNER>', 'owner', null
from auth.users au
where au.email = '<EMAIL_OWNER>';

-- 2) OPERATOR (ulangi blok ini per agent, ganti email, nama, dan slug agent)
insert into public.users (id, email, full_name, role, agent_id)
select au.id, au.email, '<NAMA_LENGKAP_OPERATOR>', 'operator',
       (select a.id from public.agents a where a.slug = '<SLUG_AGENT>')
from auth.users au
where au.email = '<EMAIL_OPERATOR>';

-- 3) VERIFIKASI: harus 1 owner (agent_id kosong) dan tiap operator punya 1 agent berbeda.
select u.email, u.role, a.slug as agent, u.is_active
from public.users u
left join public.agents a on a.id = u.agent_id
order by u.role, a.slug;

-- 4) VERIFIKASI keanggotaan channel default (operator: umum, pengumuman, channel divisinya).
select u.email, c.slug as channel
from public.channel_members cm
join public.users u on u.id = cm.user_id
join public.channels c on c.id = cm.channel_id
order by u.email, c.slug;
