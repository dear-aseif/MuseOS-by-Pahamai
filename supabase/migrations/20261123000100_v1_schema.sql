-- MuseOS Database Schema v1
-- Semua kolom waktu menggunakan timestamptz.
-- 14 tabel inti: users, agents, channels, channel_members, messages, projects,
-- tasks, task_comments, task_history, approvals, files, daily_reports,
-- api_tokens, audit_logs.

create extension if not exists pgcrypto;

-- Fungsi helper untuk memperbarui kolom updated_at otomatis
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. agents: 4 agent Muse (Elsa, Sam, Deva, Lulu)
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9_-]+$'),
  name text not null,
  division text not null,
  description text not null,
  brand_color text not null check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  is_orchestrator boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. users: profil aplikasi yang terhubung ke Supabase Auth (auth.users)
-- Aturan bisnis: satu akun operator hanya terikat ke tepat satu agent.
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  avatar_url text,
  role text not null check (role in ('owner', 'operator')),
  agent_id uuid references public.agents(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_operator_bound_to_one_agent check (
    (role = 'operator' and agent_id is not null)
    or (role = 'owner')
  )
);

-- 3. projects: proyek agency lintas atau khusus divisi
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  client_name text,
  status text not null default 'active' check (
    status in ('draft', 'active', 'on_hold', 'completed', 'archived')
  ),
  lead_agent_id uuid references public.agents(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  starts_at timestamptz,
  due_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. channels: channel divisi atau channel proyek
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  kind text not null check (kind in ('division', 'project', 'general')),
  agent_id uuid references public.agents(id) on delete set null,
  project_id uuid references public.projects(id) on delete cascade,
  is_archived boolean not null default false,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint channels_kind_scope_check check (
    (kind = 'division' and agent_id is not null and project_id is null)
    or (kind = 'project' and project_id is not null)
    or (kind = 'general' and project_id is null)
  )
);

-- 5. channel_members: keanggotaan user pada channel
create table if not exists public.channel_members (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  member_role text not null default 'member' check (
    member_role in ('owner', 'moderator', 'member')
  ),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  constraint channel_members_unique unique (channel_id, user_id)
);

-- 6. messages: pesan pada channel
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  sender_user_id uuid references public.users(id) on delete set null,
  sender_agent_id uuid references public.agents(id) on delete set null,
  parent_message_id uuid references public.messages(id) on delete set null,
  content text not null,
  message_type text not null default 'text' check (
    message_type in ('text', 'system', 'approval_request', 'file')
  ),
  metadata jsonb not null default '{}'::jsonb,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. tasks: daftar pekerjaan per divisi dan/atau proyek
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  agent_id uuid not null references public.agents(id) on delete restrict,
  assignee_user_id uuid references public.users(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  title text not null,
  description text,
  status text not null default 'backlog' check (
    status in ('backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled')
  ),
  priority text not null default 'medium' check (
    priority in ('low', 'medium', 'high', 'urgent')
  ),
  position integer not null default 0,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. task_comments: komentar pada task
create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_user_id uuid references public.users(id) on delete set null,
  author_agent_id uuid references public.agents(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. task_history: riwayat perubahan field task
create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  actor_agent_id uuid references public.agents(id) on delete set null,
  field_name text not null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

-- 10. approvals: antrean persetujuan aksi sensitif dari agent/operator ke Owner
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete restrict,
  project_id uuid references public.projects(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  channel_id uuid references public.channels(id) on delete set null,
  requested_by uuid references public.users(id) on delete set null,
  decided_by uuid references public.users(id) on delete set null,
  title text not null,
  description text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected', 'cancelled')
  ),
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. files: metadata berkas yang disimpan di Supabase Storage
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.agents(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  channel_id uuid references public.channels(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  uploaded_by uuid references public.users(id) on delete set null,
  storage_bucket text not null default 'museos-files',
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

-- 12. daily_reports: laporan harian masing-masing divisi agent
create table if not exists public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete restrict,
  author_user_id uuid references public.users(id) on delete set null,
  report_date date not null,
  summary text not null,
  highlights jsonb not null default '[]'::jsonb,
  blockers jsonb not null default '[]'::jsonb,
  next_actions jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (
    status in ('draft', 'submitted', 'reviewed')
  ),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_reports_agent_date_unique unique (agent_id, report_date)
);

-- 13. api_tokens: token integrasi eksternal/agent (disimpan dalam bentuk hash)
create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  name text not null,
  token_prefix text not null,
  token_hash text not null unique,
  scopes text[] not null default '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 14. audit_logs: catatan jejak audit sistem
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.users(id) on delete set null,
  actor_agent_id uuid references public.agents(id) on delete set null,
  agent_id uuid references public.agents(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

-- Indeks untuk query utama
create index if not exists idx_users_role on public.users(role);
create index if not exists idx_users_agent_id on public.users(agent_id);
create index if not exists idx_projects_lead_agent_id on public.projects(lead_agent_id);
create index if not exists idx_projects_status on public.projects(status);
create index if not exists idx_channels_agent_id on public.channels(agent_id);
create index if not exists idx_channels_project_id on public.channels(project_id);
create index if not exists idx_channel_members_user_id on public.channel_members(user_id);
create index if not exists idx_messages_channel_created_at on public.messages(channel_id, created_at desc);
create index if not exists idx_tasks_agent_status on public.tasks(agent_id, status);
create index if not exists idx_tasks_project_id on public.tasks(project_id);
create index if not exists idx_task_comments_task_id on public.task_comments(task_id, created_at asc);
create index if not exists idx_task_history_task_id on public.task_history(task_id, created_at desc);
create index if not exists idx_approvals_agent_status on public.approvals(agent_id, status);
create index if not exists idx_files_agent_id on public.files(agent_id);
create index if not exists idx_files_project_id on public.files(project_id);
create index if not exists idx_files_channel_id on public.files(channel_id);
create index if not exists idx_daily_reports_agent_date on public.daily_reports(agent_id, report_date desc);
create index if not exists idx_api_tokens_user_id on public.api_tokens(user_id);
create index if not exists idx_audit_logs_agent_created_at on public.audit_logs(agent_id, created_at desc);
create index if not exists idx_audit_logs_entity on public.audit_logs(entity_type, entity_id);

-- Trigger updated_at pada tabel yang memiliki kolom updated_at
drop trigger if exists trg_agents_updated_at on public.agents;
create trigger trg_agents_updated_at
  before update on public.agents
  for each row execute function public.set_updated_at();

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

drop trigger if exists trg_channels_updated_at on public.channels;
create trigger trg_channels_updated_at
  before update on public.channels
  for each row execute function public.set_updated_at();

drop trigger if exists trg_messages_updated_at on public.messages;
create trigger trg_messages_updated_at
  before update on public.messages
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_task_comments_updated_at on public.task_comments;
create trigger trg_task_comments_updated_at
  before update on public.task_comments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_approvals_updated_at on public.approvals;
create trigger trg_approvals_updated_at
  before update on public.approvals
  for each row execute function public.set_updated_at();

drop trigger if exists trg_daily_reports_updated_at on public.daily_reports;
create trigger trg_daily_reports_updated_at
  before update on public.daily_reports
  for each row execute function public.set_updated_at();
