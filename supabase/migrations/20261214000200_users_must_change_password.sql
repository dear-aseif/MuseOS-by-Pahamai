-- Wajib ganti kata sandi sementara operator pada login pertama.
-- Kolom default false agar akun Owner dan operator yang sudah ada tidak terganggu.
-- Saat Owner membuat akun operator baru lewat POST /api/agents, kolom diisi true.
alter table public.users
  add column if not exists must_change_password boolean not null default false;
