-- MuseOS: RPC atomik ganti nama tampilan agent sekaligus nama operator
-- pendamping di tabel public.users ("Operator <Nama>").
-- Keputusan Owner 24 Des 2026 siang:
--   - Hanya nama tampilan yang berubah. Slug dan platform TIDAK berubah.
--   - Hanya Owner (public.is_owner()) yang boleh mengganti nama agent.
--
-- Urutan jalankan di Supabase SQL Editor:
--   1. Jalankan 20261224000100_agents_platform terlebih dahulu.
--   2. Jalankan migrasi ini (20261224000200_rename_agent_rpc).
--
-- Idempoten: aman dijalankan ulang.

begin;

create or replace function public.rename_agent_display_name(
  p_slug text,
  p_new_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_clean_slug text;
  v_clean_name text;
  v_agent record;
  v_operator_name text;
  v_updated_operators integer := 0;
begin
  if auth.uid() is null or not public.is_owner() then
    raise exception 'Hanya Owner yang dapat mengganti nama agent.'
      using errcode = '42501';
  end if;

  v_clean_slug := btrim(coalesce(p_slug, ''));
  if v_clean_slug = '' then
    raise exception 'Slug agent tidak valid.'
      using errcode = '22023';
  end if;

  v_clean_name := regexp_replace(btrim(coalesce(p_new_name, '')), '\s+', ' ', 'g');
  if v_clean_name = '' then
    raise exception 'Nama agent wajib diisi.'
      using errcode = '22023';
  end if;

  if char_length(v_clean_name) > 80 then
    raise exception 'Nama agent maksimal 80 karakter.'
      using errcode = '22023';
  end if;

  select id, slug, name
  into v_agent
  from public.agents
  where slug = v_clean_slug
    and is_active = true
  for update;

  if not found then
    raise exception 'Agent tidak ditemukan atau sudah tidak aktif.'
      using errcode = 'P0002';
  end if;

  v_operator_name := 'Operator ' || v_clean_name;

  update public.agents
  set name = v_clean_name,
      updated_at = now()
  where id = v_agent.id;

  update public.users
  set full_name = v_operator_name,
      updated_at = now()
  where role = 'operator'
    and agent_id = v_agent.id;

  get diagnostics v_updated_operators = row_count;

  return jsonb_build_object(
    'agent_id', v_agent.id,
    'slug', v_agent.slug,
    'name', v_clean_name,
    'operator_full_name', v_operator_name,
    'updated_operators', v_updated_operators
  );
end;
$$;

revoke all on function public.rename_agent_display_name(text, text) from public, anon;
grant execute on function public.rename_agent_display_name(text, text) to authenticated, service_role;

commit;
