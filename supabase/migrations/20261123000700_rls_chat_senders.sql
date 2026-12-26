-- MuseOS Task 3: perbaikan RLS untuk menampilkan label pengirim pesan di channel
--
-- Celah yang ditemukan saat audit Task 3:
-- Pada migrasi 000200, policy users_operator_select_scoped hanya mengizinkan
-- Operator membaca baris users miliknya, rekan satu divisi, dan sesama anggota
-- channel proyek (kind = 'project'), serta policy agents_operator_select_own
-- hanya mengizinkan Operator membaca agent miliknya sendiri.
-- Akibatnya, saat Operator membaca pesan dari Owner atau dari Operator divisi
-- lain di channel umum (#umum, #pengumuman), join sender_user (users) dan
-- sender_agent (agents) mengembalikan NULL sehingga label pengirim tidak tampil.
--
-- Perbaikan (prinsip least privilege, tanpa mengubah migrasi 1-6):
-- Izinkan pengguna terautentikasi aktif membaca baris users/agents HANYA jika
-- user/agent tersebut tercatat sebagai pengirim pada pesan di channel yang
-- dapat diakses oleh pengguna aktif (can_access_channel). Channel terlarang
-- seperti #bisnis-elsa bagi Sam tetap tidak membocorkan pesan, user, maupun
-- agent divisinya.

create or replace function public.is_message_sender_in_accessible_channel(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and exists (
      select 1
      from public.messages m
      where m.sender_user_id = p_user_id
        and m.deleted_at is null
        and public.can_access_channel(m.channel_id)
    );
$$;

create or replace function public.is_agent_sender_in_accessible_channel(p_agent_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.current_user_role() is not null
    and exists (
      select 1
      from public.messages m
      where m.sender_agent_id = p_agent_id
        and m.deleted_at is null
        and public.can_access_channel(m.channel_id)
    );
$$;

drop policy if exists users_operator_select_chat_senders on public.users;
create policy users_operator_select_chat_senders on public.users
  for select to authenticated
  using (public.is_message_sender_in_accessible_channel(id));

drop policy if exists agents_operator_select_chat_senders on public.agents;
create policy agents_operator_select_chat_senders on public.agents
  for select to authenticated
  using (public.is_agent_sender_in_accessible_channel(id));
