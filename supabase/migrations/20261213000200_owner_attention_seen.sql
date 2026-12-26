-- MuseOS: tanda "sudah dilihat" Owner untuk komponen badge lonceng yang
-- sifatnya informasi (agent offline, error 24 jam). Badge hanya menghitung
-- selisih dari jumlah terakhir yang sudah dilihat Owner, jadi angka lonceng
-- hilang sesudah Owner membuka halamannya dan muncul lagi hanya bila ada
-- yang baru. Hambatan laporan memakai owner_read_at yang sudah ada;
-- persetujuan dan tugas lewat tenggat tetap dihitung sampai selesai.
create table if not exists public.owner_attention_seen (
  user_id uuid not null references public.users(id) on delete cascade,
  component text not null check (component in ('offline_agents', 'recent_errors')),
  seen_count integer not null default 0 check (seen_count >= 0),
  seen_at timestamptz not null default now(),
  primary key (user_id, component)
);
alter table public.owner_attention_seen enable row level security;
drop policy if exists owner_attention_seen_own_all on public.owner_attention_seen;
create policy owner_attention_seen_own_all on public.owner_attention_seen
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
