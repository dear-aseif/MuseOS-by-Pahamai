-- MuseOS Task 51: Transfer skill antar agent dengan gerbang audit pra-install dan persetujuan Owner.
-- 1. Menambahkan kategori 'skill_install' pada public.approvals (dan public.tasks.risk_category).
-- 2. Membuat tabel public.skill_transfers dengan mesin status ketat di level database.
-- 3. Membuat bucket privat Storage 'skill-packages' (batas 10 MB = 10485760 byte).
-- 4. Sinkronisasi otomatis keputusan Owner di public.approvals ke public.skill_transfers.
-- 5. RLS ketat: Owner melihat semua transfer, Operator hanya melihat transfer yang melibatkan agent-nya.
--    Penulisan hanya dilakukan lewat server (service_role).

-- 1. Longgarkan constraint kategori pada public.approvals dan public.tasks agar menerima 'skill_install'
do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
    where n.nspname = 'public'
      and t.relname = 'approvals'
      and c.contype = 'c'
      and a.attname = 'category'
  loop
    execute format(
      'alter table public.approvals drop constraint if exists %I',
      v_constraint_name
    );
  end loop;

  alter table public.approvals
    add constraint approvals_category_check check (
      category in (
        'content_publication',
        'product_release',
        'client_document',
        'access_security',
        'skill_install',
        'other'
      )
    );
end
$$;

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum = any(c.conkey)
    where n.nspname = 'public'
      and t.relname = 'tasks'
      and c.contype = 'c'
      and a.attname = 'risk_category'
  loop
    execute format(
      'alter table public.tasks drop constraint if exists %I',
      v_constraint_name
    );
  end loop;

  alter table public.tasks
    add constraint tasks_risk_category_check check (
      risk_category is null
      or risk_category in (
        'content_publication',
        'product_release',
        'client_document',
        'access_security',
        'skill_install',
        'other'
      )
    );
end
$$;

-- 2. Tabel transfer skill antar agent
create table if not exists public.skill_transfers (
  id uuid primary key default gen_random_uuid(),
  from_agent_id uuid not null references public.agents(id) on delete restrict,
  to_agent_id uuid not null references public.agents(id) on delete restrict,
  skill_name text not null check (char_length(btrim(skill_name)) between 1 and 120),
  skill_version text check (skill_version is null or char_length(btrim(skill_version)) between 1 and 64),
  offer_note text check (offer_note is null or char_length(offer_note) <= 1000),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null unique,
  package_sha256 text not null,
  package_files jsonb not null default '[]'::jsonb,
  status text not null default 'offered' check (
    status in (
      'offered',
      'declined',
      'accepted',
      'audit_passed',
      'audit_failed',
      'awaiting_approval',
      'approved',
      'rejected',
      'installed',
      'install_failed'
    )
  ),
  responded_at timestamptz,
  response_note text check (response_note is null or char_length(response_note) <= 1000),
  audit_passed boolean not null default false,
  audit_has_binary boolean not null default false,
  audit_recommendation text check (
    audit_recommendation is null
    or audit_recommendation in ('install', 'park', 'skip')
  ),
  audit_report jsonb,
  audited_at timestamptz,
  approval_id uuid references public.approvals(id) on delete set null,
  installed_version text check (installed_version is null or char_length(btrim(installed_version)) between 1 and 64),
  installed_path text check (installed_path is null or char_length(btrim(installed_path)) between 1 and 500),
  install_error text check (install_error is null or char_length(install_error) <= 1000),
  installed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint skill_transfers_distinct_agents check (from_agent_id <> to_agent_id)
);

create index if not exists idx_skill_transfers_created_at
  on public.skill_transfers(created_at desc);

create index if not exists idx_skill_transfers_from_agent
  on public.skill_transfers(from_agent_id, created_at desc);

create index if not exists idx_skill_transfers_to_agent
  on public.skill_transfers(to_agent_id, created_at desc);

create index if not exists idx_skill_transfers_approval_id
  on public.skill_transfers(approval_id)
  where approval_id is not null;

drop trigger if exists trg_skill_transfers_updated_at on public.skill_transfers;
create trigger trg_skill_transfers_updated_at
  before update on public.skill_transfers
  for each row execute function public.set_updated_at();

-- 3. Trigger penjaga mesin status transfer skill (menjamin tidak ada jalan pintas atau penghidupan ulang status final)
create or replace function public.guard_skill_transfer_transition()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_approval_status text;
  v_approval_category text;
  v_approval_agent_id uuid;
begin
  if new.from_agent_id is distinct from old.from_agent_id
     or new.to_agent_id is distinct from old.to_agent_id
     or new.storage_path is distinct from old.storage_path
     or new.package_sha256 is distinct from old.package_sha256 then
    raise exception 'Identitas pengirim, penerima, dan paket transfer skill tidak dapat diubah.';
  end if;

  if old.status in ('declined', 'audit_failed', 'rejected', 'installed') then
    raise exception 'Transfer skill berstatus akhir (%) terkunci dan tidak dapat dihidupkan kembali.', old.status;
  end if;

  if new.status = old.status then
    return new;
  end if;

  if old.status = 'offered' and new.status in ('accepted', 'declined') then
    return new;
  end if;

  if old.status = 'accepted' and new.status = 'audit_failed' then
    return new;
  end if;

  if old.status = 'accepted' and new.status = 'audit_passed' then
    if not new.audit_passed or new.audit_has_binary or new.audit_recommendation is distinct from 'install' then
      raise exception 'Status audit_passed membutuhkan audit lolos tanpa biner dengan rekomendasi pasang.';
    end if;
    return new;
  end if;

  if old.status in ('audit_passed', 'install_failed') and new.status = 'awaiting_approval' then
    if not new.audit_passed or new.audit_has_binary or new.audit_recommendation is distinct from 'install' then
      raise exception 'Pengajuan persetujuan membutuhkan audit pra-install yang lolos tanpa biner.';
    end if;
    if new.approval_id is null then
      raise exception 'Status awaiting_approval wajib menautkan pengajuan persetujuan.';
    end if;
    if old.status = 'install_failed' and new.approval_id is not distinct from old.approval_id then
      raise exception 'Pemasangan ulang setelah gagal wajib membuat pengajuan persetujuan baru.';
    end if;
    return new;
  end if;

  if old.status = 'awaiting_approval' and new.status in ('approved', 'rejected') then
    if new.approval_id is null then
      raise exception 'Keputusan persetujuan membutuhkan approval_id yang valid.';
    end if;
    select a.status, a.category, a.agent_id
      into v_approval_status, v_approval_category, v_approval_agent_id
    from public.approvals a
    where a.id = new.approval_id;

    if v_approval_category is distinct from 'skill_install'
       or v_approval_agent_id is distinct from new.to_agent_id
       or v_approval_status is distinct from new.status then
      raise exception 'Status transfer skill harus selaras dengan keputusan persetujuan Owner.';
    end if;
    return new;
  end if;

  if old.status = 'approved' and new.status in ('installed', 'install_failed') then
    if not new.audit_passed or new.audit_has_binary or new.audit_recommendation is distinct from 'install' then
      raise exception 'Pemasangan ditolak karena syarat audit pra-install tidak terpenuhi.';
    end if;
    if new.approval_id is null then
      raise exception 'Pemasangan ditolak karena persetujuan Owner tidak ditemukan.';
    end if;
    select a.status, a.category, a.agent_id
      into v_approval_status, v_approval_category, v_approval_agent_id
    from public.approvals a
    where a.id = new.approval_id;

    if v_approval_category is distinct from 'skill_install'
       or v_approval_agent_id is distinct from new.to_agent_id
       or v_approval_status is distinct from 'approved' then
      raise exception 'Pemasangan ditolak karena persetujuan Owner belum berstatus disetujui.';
    end if;
    return new;
  end if;

  raise exception 'Transisi status transfer skill tidak diizinkan: % -> %.', old.status, new.status;
end;
$$;

drop trigger if exists trg_skill_transfers_guard_transition on public.skill_transfers;
create trigger trg_skill_transfers_guard_transition
  before update on public.skill_transfers
  for each row execute function public.guard_skill_transfer_transition();

-- 4. Sinkronisasi otomatis keputusan Owner di public.approvals ke public.skill_transfers
create or replace function public.sync_approval_decision_to_skill_transfer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.category = 'skill_install'
     and new.status in ('approved', 'rejected')
     and new.status is distinct from old.status then
    update public.skill_transfers
    set status = new.status
    where approval_id = new.id
      and status = 'awaiting_approval';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_approvals_sync_skill_transfer on public.approvals;
create trigger trg_approvals_sync_skill_transfer
  after update of status on public.approvals
  for each row execute function public.sync_approval_decision_to_skill_transfer();

-- 5. RLS dan grants ketat untuk public.skill_transfers
alter table public.skill_transfers enable row level security;

drop policy if exists skill_transfers_owner_select on public.skill_transfers;
create policy skill_transfers_owner_select on public.skill_transfers
  for select to authenticated
  using (public.is_owner());

drop policy if exists skill_transfers_operator_select on public.skill_transfers;
create policy skill_transfers_operator_select on public.skill_transfers
  for select to authenticated
  using (
    from_agent_id = public.current_user_agent_id()
    or to_agent_id = public.current_user_agent_id()
  );

revoke all on public.skill_transfers from anon;
revoke insert, update, delete on public.skill_transfers from authenticated;
grant select on public.skill_transfers to authenticated;
grant all on public.skill_transfers to service_role;

-- 6. Bucket Storage privat khusus paket ZIP transfer skill (batas 10 MB = 10485760 byte)
--    Tidak ada policy tulis maupun baca langsung dari klien; seluruh unggah/unduh melalui server.
insert into storage.buckets (id, name, public, file_size_limit)
values ('skill-packages', 'skill-packages', false, 10485760)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760;
