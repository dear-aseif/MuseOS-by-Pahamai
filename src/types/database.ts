export type UserRole = "owner" | "operator";
export type ProjectStatus = "draft" | "active" | "on_hold" | "completed" | "archived";
export type ChannelKind = "division" | "project" | "general" | "dm";
export type ChannelMemberRole = "owner" | "moderator" | "member";
export type MessageType = "text" | "system" | "approval_request" | "file";
export type TaskStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "in_review"
  | "blocked"
  | "done"
  | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "cancelled";
export type DailyReportStatus = "draft" | "submitted" | "reviewed";

export interface AgentRow {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  division: string;
  description: string;
  brand_color: string;
  is_orchestrator: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole;
  agent_id: string | null;
  is_active: boolean;
  must_change_password?: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  client_name: string | null;
  status: ProjectStatus;
  lead_agent_id: string | null;
  created_by: string | null;
  starts_at: string | null;
  due_at: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: ChannelKind;
  agent_id: string | null;
  project_id: string | null;
  owner_only_write?: boolean;
  is_archived: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelMemberRow {
  id: string;
  channel_id: string;
  user_id: string;
  member_role: ChannelMemberRole;
  role_label?: string | null;
  joined_at: string;
  last_read_at: string | null;
}

export interface MessageRow {
  id: string;
  channel_id: string;
  sender_user_id: string | null;
  sender_agent_id: string | null;
  parent_message_id: string | null;
  content: string;
  message_type: MessageType;
  metadata: Record<string, unknown>;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: string;
  project_id: string | null;
  agent_id: string;
  assignee_user_id: string | null;
  created_by: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  due_at: string | null;
  completed_at: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCommentRow {
  id: string;
  task_id: string;
  author_user_id: string | null;
  author_agent_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface TaskHistoryRow {
  id: string;
  task_id: string;
  actor_user_id: string | null;
  actor_agent_id: string | null;
  field_name: string;
  old_value: unknown;
  new_value: unknown;
  created_at: string;
}

export interface ApprovalRow {
  id: string;
  agent_id: string;
  project_id: string | null;
  task_id: string | null;
  channel_id: string | null;
  requested_by: string | null;
  decided_by: string | null;
  title: string;
  description: string | null;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FileRow {
  id: string;
  agent_id: string | null;
  project_id: string | null;
  channel_id: string | null;
  task_id: string | null;
  uploaded_by: string | null;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface DailyReportRow {
  id: string;
  agent_id: string;
  author_user_id: string | null;
  report_date: string;
  summary: string;
  highlights: unknown[];
  blockers: unknown[];
  next_actions: unknown[];
  status: DailyReportStatus;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiTokenRow {
  id: string;
  user_id: string | null;
  agent_id: string | null;
  name: string;
  token_prefix: string;
  token_hash: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_agent_id: string | null;
  agent_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

export type LandingSignupInterest =
  | "coba_gratis"
  | "dibantu_pasang"
  | "kabari_versi_pro"
  | "starter_pack";

export interface LandingSignupRow {
  id: string;
  name: string;
  whatsapp: string;
  agent_count: number;
  main_problem: string;
  interest: LandingSignupInterest;
  ip_hash: string | null;
  created_at: string;
}
