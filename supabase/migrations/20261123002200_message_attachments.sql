-- MuseOS Task 25: Lampiran File di Chat MuseOS
-- Membuat tabel public.message_attachments, tabel staging server-only
-- public.pending_message_attachments, bucket privat Supabase Storage
-- 'message-attachments' (batas 10 MB = 10485760 byte), serta RLS ketat
-- berbasis public.can_access_channel.
-- Tidak mengubah migrasi 1 sampai 21 maupun skema tabel public.messages.

-- 1. Tabel lampiran pesan chat
create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by_user_id uuid null references public.users(id) on delete set null,
  uploaded_by_agent_id uuid null references public.agents(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_message_attachments_message_id
  on public.message_attachments(message_id, created_at asc);

alter table public.message_attachments enable row level security;

-- Hanya pengguna terautentikasi yang berhak mengakses kanal tempat pesan berada
-- yang boleh membaca metadata lampiran. Tidak ada policy INSERT/UPDATE/DELETE
-- untuk anon maupun authenticated; seluruh penulisan dilakukan lewat server.
drop policy if exists message_attachments_select on public.message_attachments;
create policy message_attachments_select on public.message_attachments
  for select to authenticated
  using (
    exists (
      select 1
      from public.messages m
      where m.id = message_attachments.message_id
        and m.deleted_at is null
        and public.can_access_channel(m.channel_id)
    )
  );

revoke all on public.message_attachments from anon;
revoke insert, update, delete on public.message_attachments from authenticated;
grant select on public.message_attachments to authenticated;
grant all on public.message_attachments to service_role;

-- 2. Tabel staging server-only untuk berkas yang baru diunggah sebelum ditempel
--    ke pesan chat (tidak dapat dibaca maupun ditulis langsung oleh klien).
create table if not exists public.pending_message_attachments (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by_user_id uuid null references public.users(id) on delete set null,
  uploaded_by_agent_id uuid null references public.agents(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint pending_message_attachments_uploader_check check (
    uploaded_by_user_id is not null or uploaded_by_agent_id is not null
  )
);

create index if not exists idx_pending_message_attachments_channel_created
  on public.pending_message_attachments(channel_id, created_at desc);

alter table public.pending_message_attachments enable row level security;

revoke all on public.pending_message_attachments from anon, authenticated;
grant all on public.pending_message_attachments to service_role;

-- 3. Bucket Storage privat khusus lampiran pesan chat (batas 10 MB = 10485760 byte)
insert into storage.buckets (id, name, public, file_size_limit)
values ('message-attachments', 'message-attachments', false, 10485760)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760;

-- 4. Helper validasi path objek Storage: format "{channel_id}/{attachment_id}-{safe_name}"
create or replace function public.can_access_message_attachment_path(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_channel_part text;
  v_file_part text;
  v_channel_id uuid;
begin
  if p_object_name is null or btrim(p_object_name) = '' then
    return false;
  end if;

  v_channel_part := split_part(p_object_name, '/', 1);
  v_file_part := split_part(p_object_name, '/', 2);

  if v_channel_part = '' or v_file_part = '' then
    return false;
  end if;

  begin
    v_channel_id := v_channel_part::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  if not exists (
    select 1
    from public.message_attachments ma
    join public.messages m on m.id = ma.message_id
    where ma.storage_path = p_object_name
      and m.channel_id = v_channel_id
      and m.deleted_at is null
  ) then
    return false;
  end if;

  return public.can_access_channel(v_channel_id);
end;
$$;

revoke all on function public.can_access_message_attachment_path(text) from public, anon;
grant execute on function public.can_access_message_attachment_path(text) to authenticated, service_role;

-- 5. Policy RLS pada storage.objects untuk bucket privat 'message-attachments':
--    hanya SELECT untuk pengguna terautentikasi yang berhak mengakses kanal pemilik pesan;
--    penulisan hanya lewat server (service_role).
drop policy if exists message_attachments_storage_select on storage.objects;
create policy message_attachments_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'message-attachments'
    and public.can_access_message_attachment_path(name)
  );
