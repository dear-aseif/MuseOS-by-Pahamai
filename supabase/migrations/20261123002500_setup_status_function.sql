-- MuseOS Task 38: Fungsi Pemeriksaan Status Penyiapan Cepat (public.get_setup_status)
-- Tidak mengubah migrasi 1 sampai 24 maupun skema/RLS tabel lain.
--
-- Kebijakan akses & keamanan:
-- - Fungsi public.get_setup_status() bersifat security definer (set search_path = public,
--   stable) agar dapat membaca metadata tabel inti, publikasi Realtime, dan hitungan
--   ringkas bootstrap/token tanpa membuka tabel internal ke klien.
-- - Seluruh hak eksekusi dicabut dari public, anon, dan authenticated; hanya service_role
--   (dipakai admin client di server pada halaman /status khusus Owner) yang berhak
--   memanggil fungsi ini.
-- - Fungsi ini hanya mengembalikan angka hitungan dan daftar nama tabel (tidak pernah
--   mengembalikan data sensitif, token, email, maupun nilai variabel lingkungan).

create or replace function public.get_setup_status()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'tables_found',
    (
      select count(*)::int
      from information_schema.tables
      where table_schema = 'public'
        and table_type = 'BASE TABLE'
        and table_name in (
          'users',
          'agents',
          'channels',
          'channel_members',
          'messages',
          'projects',
          'tasks',
          'agent_api_tokens',
          'app_error_logs',
          'agent_api_rate_limits'
        )
    ),
    'tables_expected',
    10,
    'realtime_tables',
    coalesce(
      (
        select jsonb_agg(tablename order by tablename)
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
      ),
      '[]'::jsonb
    ),
    'owner_count',
    (
      select count(*)::int
      from public.users
      where role = 'owner'
    ),
    'agent_count',
    (
      select count(*)::int
      from public.agents
    ),
    'active_token_count',
    (
      select count(*)::int
      from public.agent_api_tokens
      where is_active = true
        and revoked_at is null
        and (expires_at is null or expires_at > now())
    )
  );
$$;

revoke all on function public.get_setup_status() from public, anon, authenticated;
grant execute on function public.get_setup_status() to service_role;
