-- MuseOS keamanan T-03 (audit Neon High 16 Des 2026):
-- Bypass persetujuan tugas berisiko (risk_category) lewat Web API / PostgREST
-- langsung, TOCTOU di Agent API, dan pemakaian ulang approval lama sesudah
-- tugas dibuka kembali.
--
-- Perbaikan di level database (lapis terakhir, berlaku untuk semua jalur):
-- 1. approvals.consumed_at: approval 'approved' hanya berlaku SEKALI pakai
--    per siklus penyelesaian. Transisi tugas ke 'done' mengonsumsi approval
--    approved terbaru yang belum terpakai untuk task + kategori yang sama,
--    di dalam transaksi yang sama (trigger BEFORE UPDATE pada tasks).
--    Sesudah tugas dibuka kembali (done -> status lain), approval lama sudah
--    consumed sehingga tidak bisa dipakai lagi; wajib approval baru.
-- 2. Trigger trg_tasks_risk_approval_guard (BEFORE INSERT OR UPDATE tasks):
--    a. Sesi terautentikasi non-Owner (auth.uid() terisi, bukan owner) tidak
--       boleh mengubah risk_category sama sekali, termasuk mengosongkannya
--       menjadi null. Jalur internal service_role (auth.uid() null, mis.
--       Agent API yang memang menolak field risk_category) tetap boleh,
--       karena pembuatan/penandaan internal bukan jalur operator.
--    b. Transisi ke 'done' pada tugas dengan risk_category terisi wajib
--       memiliki approval 'approved' yang belum consumed untuk task_id dan
--       category = risk_category. Berlaku juga untuk service_role (Agent
--       API), sehingga celah balapan cek-lalu-update tertutup di database.
--       Pengecualian hanya sesi Owner sendiri (Owner adalah pemberi
--       persetujuan); bila ada approval belum terpakai, tetap dikonsumsi
--       agar tidak bisa dipakai ulang pada siklus berikutnya.
--    c. INSERT langsung berstatus 'done' dengan risk_category hanya boleh
--       dari sesi Owner (approval belum mungkin ada sebelum tugas lahir).
-- 3. lock_finalized_approval dilonggarkan sangat sempit: satu-satunya
--    perubahan yang diizinkan pada approval 'approved' adalah pengisian
--    consumed_at dari null menjadi terisi dengan seluruh kolom lain persis
--    sama. Tanpa ini trigger konsumsi di atas akan selalu ditolak kunci
--    keputusan final yang sudah ada sejak migrasi approvals_center.
--    Operator tetap tidak bisa menyentuh baris approved lewat PostgREST
--    karena RLS approvals_operator_resubmit_own hanya untuk
--    'revision_requested'; konsumsi hanya terjadi lewat trigger tasks
--    (SECURITY DEFINER) atau jalur internal/Owner.
-- 4. Backfill: approval approved untuk tugas yang SAAT INI sudah 'done'
--    dengan kategori sama dianggap sudah terpakai pada siklus berjalan,
--    lalu dikonsumsi, supaya membuka kembali tugas lama tidak menghidupkan
--    approval basi. Approval yang pernah terpakai lalu tugasnya sudah
--    dibuka kembali SEBELUM migrasi ini tidak bisa dikenali dari data yang
--    ada; approval seperti itu masih bisa dipakai satu kali lagi.

-- 1. Kolom konsumsi approval sekali pakai
alter table public.approvals
  add column if not exists consumed_at timestamptz;

alter table public.approvals
  drop constraint if exists approvals_consumed_at_check;
alter table public.approvals
  add constraint approvals_consumed_at_check check (
    consumed_at is null or status = 'approved'
  );

create index if not exists idx_approvals_task_category_unconsumed
  on public.approvals(task_id, category)
  where status = 'approved' and consumed_at is null;

-- 2. Kunci keputusan final: izinkan HANYA pengisian consumed_at sekali
--    pada approval 'approved' tanpa mengubah kolom lain apa pun.
create or replace function public.lock_finalized_approval()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('approved', 'rejected') then
    if tg_op = 'UPDATE'
       and old.status = 'approved'
       and old.consumed_at is null
       and new.consumed_at is not null
       and new.id is not distinct from old.id
       and new.agent_id is not distinct from old.agent_id
       and new.project_id is not distinct from old.project_id
       and new.task_id is not distinct from old.task_id
       and new.channel_id is not distinct from old.channel_id
       and new.requested_by is not distinct from old.requested_by
       and new.decided_by is not distinct from old.decided_by
       and new.title is not distinct from old.title
       and new.description is not distinct from old.description
       and new.payload is not distinct from old.payload
       and new.status is not distinct from old.status
       and new.category is not distinct from old.category
       and new.decision_note is not distinct from old.decision_note
       and new.decided_at is not distinct from old.decided_at
       and new.created_at is not distinct from old.created_at
    then
      -- updated_at boleh ikut berubah oleh trigger set_updated_at.
      return new;
    end if;
    raise exception 'Pengajuan yang sudah diputuskan terkunci dan tidak dapat diubah lagi.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- 3. Backfill konsumsi untuk tugas berisiko yang sudah 'done' saat ini
update public.approvals a
set consumed_at = now()
where a.status = 'approved'
  and a.consumed_at is null
  and a.task_id is not null
  and exists (
    select 1
    from public.tasks t
    where t.id = a.task_id
      and t.status = 'done'
      and t.risk_category is not null
      and t.risk_category = a.category
  );

-- 4. Penjaga risk_category + gerbang approval pada public.tasks
create or replace function public.guard_task_risk_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_owner_session boolean;
  v_approval_id uuid;
begin
  -- Sesi Owner = JWT pengguna yang baris users-nya role 'owner' dan aktif.
  -- service_role / koneksi internal tidak punya auth.uid(), jadi bukan
  -- sesi Owner dan tetap wajib approval untuk menyelesaikan tugas berisiko.
  v_is_owner_session := auth.uid() is not null and public.is_owner();

  if tg_op = 'INSERT' then
    if new.status = 'done'
       and new.risk_category is not null
       and not v_is_owner_session then
      raise exception 'APPROVAL_REQUIRED: Tugas berisiko tidak dapat dibuat langsung berstatus selesai tanpa persetujuan Owner.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE: hanya Owner (atau jalur internal service_role) yang boleh
  -- mengubah penanda risiko, termasuk mengosongkannya menjadi null.
  if new.risk_category is distinct from old.risk_category
     and auth.uid() is not null
     and not v_is_owner_session then
    raise exception 'RISK_CATEGORY_FORBIDDEN: Hanya Owner yang dapat mengubah penanda risiko persetujuan (risk_category) tugas.'
      using errcode = '42501';
  end if;

  -- Transisi masuk ke 'done' pada tugas berisiko: wajib approval approved
  -- yang belum terpakai untuk tugas + kategori ini, lalu konsumsi di
  -- transaksi yang sama agar tidak bisa dipakai ulang siklus berikutnya.
  if old.status <> 'done'
     and new.status = 'done'
     and new.risk_category is not null then
    select a.id
      into v_approval_id
    from public.approvals a
    where a.task_id = new.id
      and a.category = new.risk_category
      and a.status = 'approved'
      and a.consumed_at is null
    order by a.decided_at desc nulls last, a.created_at desc
    limit 1
    for update;

    if v_approval_id is null and not v_is_owner_session then
      raise exception 'APPROVAL_REQUIRED: Tugas berisiko membutuhkan persetujuan Owner yang belum terpakai sebelum dapat diselesaikan.'
        using errcode = '42501';
    end if;

    if v_approval_id is not null then
      update public.approvals
      set consumed_at = now()
      where id = v_approval_id
        and consumed_at is null;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_risk_approval_guard on public.tasks;
create trigger trg_tasks_risk_approval_guard
  before insert or update on public.tasks
  for each row execute function public.guard_task_risk_approval();

-- 5. Helper cek approval untuk Web API: operator anggota proyek tidak dapat
--    melihat baris approvals milik agent rekan lewat RLS, jadi cek
--    "ada approval approved belum terpakai untuk tugas ini" disediakan
--    sebagai fungsi SECURITY DEFINER yang hanya menjawab boolean dan hanya
--    untuk pemanggil yang memang dapat mengakses tugas tersebut.
create or replace function public.has_unconsumed_task_approval(
  p_task_id uuid,
  p_category text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (public.is_owner() or public.can_access_task(p_task_id))
    and exists (
      select 1
      from public.approvals a
      where a.task_id = p_task_id
        and a.category = p_category
        and a.status = 'approved'
        and a.consumed_at is null
    );
$$;

revoke execute on function public.has_unconsumed_task_approval(uuid, text)
  from public, anon;
grant execute on function public.has_unconsumed_task_approval(uuid, text)
  to authenticated, service_role;
