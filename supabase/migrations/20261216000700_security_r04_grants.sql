-- MuseOS keamanan R-04 (audit Neon High 16 Des 2026): cabut grant anon,
-- cabut EXECUTE helper RLS dari public/anon, tutup tulis operator ke
-- api_tokens legacy. Dijalankan Owner di Supabase SQL Editor,
-- nama query: 20261216000700_security_r04_grants
-- Idempoten: aman dijalankan ulang. Tidak mengubah data.
-- Catatan: dua sisa R-04 adalah kode, bukan migrasi: fallback
-- owner_only_write fail-open dan race approval 500 menjadi 409.

begin;

-- 1. Anon tidak perlu grant apa pun: semua akses lewat authenticated
--    (RLS) atau service_role (server). Form publik ditulis server-side.
revoke select on all tables in schema public from anon;
revoke usage, select on all sequences in schema public from anon;
alter default privileges in schema public revoke select on tables from anon;
alter default privileges in schema public revoke usage, select on sequences from anon;

-- 2. Helper RLS SECURITY DEFINER: authenticated tetap boleh (dipakai policy),
--    public dan anon dicabut.
revoke all on function public.current_user_role() from public, anon;
revoke all on function public.is_owner() from public, anon;
revoke all on function public.current_user_agent_id() from public, anon;
revoke all on function public.is_channel_member(uuid) from public, anon;
revoke all on function public.can_access_channel(uuid) from public, anon;
revoke all on function public.can_write_channel(uuid) from public, anon;
revoke all on function public.can_access_project(uuid) from public, anon;
revoke all on function public.can_access_task(uuid) from public, anon;
revoke all on function public.is_message_sender_in_accessible_channel(uuid) from public, anon;
revoke all on function public.is_agent_sender_in_accessible_channel(uuid) from public, anon;
revoke all on function public.is_agent_member_of_accessible_project(uuid) from public, anon;
revoke all on function public.is_actor_in_accessible_project(uuid) from public, anon;
revoke all on function public.is_approval_actor_visible(uuid) from public, anon;
revoke all on function public.is_shared_context_author(uuid) from public, anon;
revoke all on function public.is_shared_context_agent(uuid) from public, anon;
revoke all on function public.is_calendar_event_author(uuid) from public, anon;
revoke all on function public.is_calendar_event_agent(uuid) from public, anon;
revoke all on function public.current_wita_date() from public, anon;

grant execute on function public.current_user_role() to authenticated, service_role;
grant execute on function public.is_owner() to authenticated, service_role;
grant execute on function public.current_user_agent_id() to authenticated, service_role;
grant execute on function public.is_channel_member(uuid) to authenticated, service_role;
grant execute on function public.can_access_channel(uuid) to authenticated, service_role;
grant execute on function public.can_write_channel(uuid) to authenticated, service_role;
grant execute on function public.can_access_project(uuid) to authenticated, service_role;
grant execute on function public.can_access_task(uuid) to authenticated, service_role;
grant execute on function public.is_message_sender_in_accessible_channel(uuid) to authenticated, service_role;
grant execute on function public.is_agent_sender_in_accessible_channel(uuid) to authenticated, service_role;
grant execute on function public.is_agent_member_of_accessible_project(uuid) to authenticated, service_role;
grant execute on function public.is_actor_in_accessible_project(uuid) to authenticated, service_role;
grant execute on function public.is_approval_actor_visible(uuid) to authenticated, service_role;
grant execute on function public.is_shared_context_author(uuid) to authenticated, service_role;
grant execute on function public.is_shared_context_agent(uuid) to authenticated, service_role;
grant execute on function public.is_calendar_event_author(uuid) to authenticated, service_role;
grant execute on function public.is_calendar_event_agent(uuid) to authenticated, service_role;
grant execute on function public.current_wita_date() to authenticated, service_role;

-- 3. api_tokens legacy: operator hanya boleh membaca tokennya sendiri,
--    tulis hanya Owner (api_tokens_owner_all tetap) dan service_role.
drop policy if exists api_tokens_operator_insert on public.api_tokens;
drop policy if exists api_tokens_operator_update on public.api_tokens;
drop policy if exists api_tokens_operator_delete on public.api_tokens;

commit;
