-- Perbaikan S-10 dan S-13 dari audit keamanan Neon High 16 Des 2026.
--
-- S-10: approval kategori skill_install hanya boleh approved/rejected.
-- Status revision_requested untuk kategori itu ditolak di level DB, dan
-- kategori tidak bisa diubah masuk/keluar skill_install sesudah dibuat,
-- jadi jalur PATCH PostgREST langsung pun tertutup. Paket yang perlu
-- diubah wajib diajukan ulang sebagai paket baru agar diaudit ulang.
--
-- S-13: avatar_url hanya boleh menunjuk endpoint avatar MuseOS sendiri.
-- URL eksternal lama (potensi tracking pixel) dinull-kan, lalu check
-- constraint mengunci formatnya untuk semua jalur tulis termasuk
-- PostgREST langsung oleh operator.

-- S-13: bersihkan avatar eksternal yang sudah terlanjur tersimpan.
update public.users
set avatar_url = null
where avatar_url is not null
  and avatar_url !~ '^/api/avatars/[A-Za-z0-9-]+(\?v=[0-9]+)?$';

alter table public.users
  drop constraint if exists users_avatar_url_internal_only;
alter table public.users
  add constraint users_avatar_url_internal_only
  check (
    avatar_url is null
    or avatar_url ~ '^/api/avatars/[A-Za-z0-9-]+(\?v=[0-9]+)?$'
  );

-- S-10: kunci integritas approval skill_install.
create or replace function public.guard_skill_install_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.category = 'skill_install' and new.status = 'revision_requested' then
    raise exception 'skill_install approval cannot be revision_requested'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    if (old.category = 'skill_install') is distinct from (new.category = 'skill_install') then
      raise exception 'approval category cannot change into or out of skill_install'
        using errcode = '23514';
    end if;

    if old.category = 'skill_install'
       and old.status = 'revision_requested'
       and new.status = 'pending' then
      raise exception 'skill_install approval cannot be resubmitted from revision'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_approvals_guard_skill_install on public.approvals;
create trigger trg_approvals_guard_skill_install
  before insert or update on public.approvals
  for each row
  execute function public.guard_skill_install_approval();
