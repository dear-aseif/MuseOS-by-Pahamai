import type { SupabaseClient } from "@supabase/supabase-js";
import {
  VALID_APPROVAL_CATEGORIES,
  type ApprovalCategory,
  type ApprovalStatus,
  type ApprovalUserSummary,
} from "@/lib/workspace/approvals";
import {
  normalizeBoardStatus,
  type BoardColumnStatus,
  type TaskAgentSummary,
} from "@/lib/workspace/tasks";

export type InboxItemStatus = "unread" | "read" | "in_progress" | "done";
export type InboxSourceType = "task" | "handoff" | "approval_decision";
export type InboxApprovalDecision =
  | "approved"
  | "rejected"
  | "revision_requested";

export const INBOX_STATUS_OPTIONS: ReadonlyArray<{
  value: InboxItemStatus;
  label: string;
}> = [
  { value: "unread", label: "Belum dibaca" },
  { value: "read", label: "Dibaca" },
  { value: "in_progress", label: "Sedang Dikerjakan" },
  { value: "done", label: "Selesai" },
];

export const VALID_INBOX_STATUSES = new Set<string>(
  INBOX_STATUS_OPTIONS.map((o) => o.value)
);

export interface InboxProjectSummary {
  id: string;
  name: string;
  status: string;
}

export interface InboxTaskSummary {
  id: string;
  title: string;
  status: BoardColumnStatus;
  due_at: string | null;
}

export interface InboxHandoffSummary {
  id: string;
  status: string;
  note: string | null;
  from_agent: TaskAgentSummary | null;
}

export interface InboxApprovalSummary {
  id: string;
  title: string;
  category: ApprovalCategory;
  status: ApprovalStatus;
  decision: InboxApprovalDecision;
  decision_note: string | null;
  decided_at: string | null;
  decider: ApprovalUserSummary | null;
  skill_transfer_id: string | null;
}

export interface AgentInboxItem {
  id: string;
  agent_id: string;
  source_type: InboxSourceType;
  source_id: string;
  project_id: string | null;
  task_id: string | null;
  status: InboxItemStatus;
  read_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  project: InboxProjectSummary | null;
  task: InboxTaskSummary | null;
  handoff: InboxHandoffSummary | null;
  approval: InboxApprovalSummary | null;
}

interface RawInboxRow {
  id: string;
  agent_id: string;
  source_type: string;
  source_id: string;
  project_id: string | null;
  task_id: string | null;
  status: string;
  metadata?: Record<string, unknown> | null;
  read_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  project:
    | (InboxProjectSummary & { archived_at?: string | null })
    | Array<InboxProjectSummary & { archived_at?: string | null }>
    | null;
  task:
    | {
        id: string;
        title: string;
        status: string;
        due_at: string | null;
        archived_at?: string | null;
      }
    | Array<{
        id: string;
        title: string;
        status: string;
        due_at: string | null;
        archived_at?: string | null;
      }>
    | null;
}

interface RawHandoffLookupRow {
  id: string;
  status: string;
  note: string | null;
  from_agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

interface RawApprovalLookupRow {
  id: string;
  title: string;
  category: string;
  status: string;
  decision_note: string | null;
  decided_at: string | null;
  payload: Record<string, unknown> | null;
  decider: ApprovalUserSummary | ApprovalUserSummary[] | null;
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeInboxStatus(status: string): InboxItemStatus {
  if (
    status === "unread" ||
    status === "read" ||
    status === "in_progress" ||
    status === "done"
  ) {
    return status;
  }
  return "unread";
}

function normalizeInboxSourceType(raw: string): InboxSourceType {
  if (raw === "handoff") return "handoff";
  if (raw === "approval_decision") return "approval_decision";
  return "task";
}

function normalizeApprovalCategory(raw: unknown): ApprovalCategory {
  if (typeof raw === "string" && VALID_APPROVAL_CATEGORIES.has(raw)) {
    return raw as ApprovalCategory;
  }
  return "other";
}

function normalizeApprovalStatus(raw: unknown): ApprovalStatus {
  if (
    raw === "pending" ||
    raw === "approved" ||
    raw === "rejected" ||
    raw === "revision_requested" ||
    raw === "cancelled"
  ) {
    return raw;
  }
  return "pending";
}

function normalizeApprovalDecision(raw: unknown): InboxApprovalDecision {
  if (
    raw === "approved" ||
    raw === "rejected" ||
    raw === "revision_requested"
  ) {
    return raw;
  }
  return "approved";
}

function readMetadataObject(
  raw: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  return {};
}

export async function fetchAgentInboxItems(
  supabase: SupabaseClient,
  agentId: string
): Promise<{ items: AgentInboxItem[]; unreadCount: number; error: string | null }> {
  const { data, error } = await supabase
    .from("agent_inbox_items")
    .select(
      `
      id,
      agent_id,
      source_type,
      source_id,
      project_id,
      task_id,
      status,
      metadata,
      read_at,
      completed_at,
      created_at,
      updated_at,
      project:projects!agent_inbox_items_project_id_fkey(id, name, status, archived_at),
      task:tasks!agent_inbox_items_task_id_fkey(id, title, status, due_at, archived_at)
    `
    )
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false });

  if (error) {
    return { items: [], unreadCount: 0, error: error.message };
  }

  const rows = ((data ?? []) as unknown as RawInboxRow[]).filter((row) => {
    const sourceType = normalizeInboxSourceType(row.source_type);
    if (sourceType === "approval_decision") return true;
    const rawTask = pickSingle(row.task);
    if (rawTask?.archived_at) return false;
    const rawProject = pickSingle(row.project);
    if (rawProject && (rawProject.archived_at || rawProject.status === "archived")) {
      return false;
    }
    return true;
  });
  const handoffIds = rows
    .filter((r) => r.source_type === "handoff")
    .map((r) => r.source_id);
  const approvalIds = rows
    .filter((r) => r.source_type === "approval_decision")
    .map((r) => r.source_id);

  const handoffMap = new Map<string, InboxHandoffSummary>();
  const approvalMap = new Map<string, RawApprovalLookupRow>();

  await Promise.all([
    handoffIds.length > 0
      ? (async () => {
          const { data: handoffRows } = await supabase
            .from("task_handoffs")
            .select(
              `
              id,
              status,
              note,
              from_agent:agents!task_handoffs_from_agent_id_fkey(id, slug, name, brand_color)
            `
            )
            .in("id", handoffIds);

          for (const raw of (handoffRows ?? []) as unknown as RawHandoffLookupRow[]) {
            handoffMap.set(raw.id, {
              id: raw.id,
              status: raw.status,
              note: raw.note,
              from_agent: pickSingle(raw.from_agent),
            });
          }
        })()
      : Promise.resolve(),
    approvalIds.length > 0
      ? (async () => {
          const { data: approvalRows } = await supabase
            .from("approvals")
            .select(
              `
              id,
              title,
              category,
              status,
              decision_note,
              decided_at,
              payload,
              decider:users!approvals_decided_by_fkey(id, full_name, role)
            `
            )
            .in("id", approvalIds);

          for (const raw of (approvalRows ?? []) as unknown as RawApprovalLookupRow[]) {
            approvalMap.set(raw.id, raw);
          }
        })()
      : Promise.resolve(),
  ]);

  const items: AgentInboxItem[] = rows.map((row) => {
    const project = pickSingle(row.project);
    const rawTask = pickSingle(row.task);
    const sourceType = normalizeInboxSourceType(row.source_type);

    let approvalSummary: InboxApprovalSummary | null = null;
    if (sourceType === "approval_decision") {
      const meta = readMetadataObject(row.metadata);
      const rawApproval = approvalMap.get(row.source_id) ?? null;

      const metaDecision =
        meta.decision === "approved" ||
        meta.decision === "rejected" ||
        meta.decision === "revision_requested"
          ? meta.decision
          : rawApproval?.status;

      const metaNote =
        Object.prototype.hasOwnProperty.call(meta, "decision_note")
          ? typeof meta.decision_note === "string"
            ? meta.decision_note
            : null
          : (rawApproval?.decision_note ?? null);

      const metaTitle =
        typeof meta.title === "string" && meta.title.trim() !== ""
          ? meta.title
          : (rawApproval?.title ?? "Pengajuan Persetujuan");

      const metaDecidedAt =
        typeof meta.decided_at === "string" && meta.decided_at.trim() !== ""
          ? meta.decided_at
          : (rawApproval?.decided_at ?? row.created_at);

      const payloadSkillTransferId =
        rawApproval?.payload &&
        typeof rawApproval.payload === "object" &&
        !Array.isArray(rawApproval.payload) &&
        typeof rawApproval.payload.skill_transfer_id === "string" &&
        rawApproval.payload.skill_transfer_id.trim() !== ""
          ? rawApproval.payload.skill_transfer_id.trim()
          : null;

      const metaSkillTransferId =
        typeof meta.skill_transfer_id === "string" &&
        meta.skill_transfer_id.trim() !== ""
          ? meta.skill_transfer_id.trim()
          : payloadSkillTransferId;

      const decision = normalizeApprovalDecision(metaDecision);
      approvalSummary = {
        id: row.source_id,
        title: metaTitle,
        category: normalizeApprovalCategory(
          meta.category ?? rawApproval?.category
        ),
        status: rawApproval
          ? normalizeApprovalStatus(rawApproval.status)
          : decision,
        decision,
        decision_note: metaNote,
        decided_at: metaDecidedAt,
        decider: rawApproval ? pickSingle(rawApproval.decider) : null,
        skill_transfer_id: metaSkillTransferId,
      };
    }

    return {
      id: row.id,
      agent_id: row.agent_id,
      source_type: sourceType,
      source_id: row.source_id,
      project_id: row.project_id,
      task_id: row.task_id,
      status: normalizeInboxStatus(row.status),
      read_at: row.read_at,
      completed_at: row.completed_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      project,
      task: rawTask
        ? {
            id: rawTask.id,
            title: rawTask.title,
            status: normalizeBoardStatus(rawTask.status),
            due_at: rawTask.due_at,
          }
        : null,
      handoff:
        sourceType === "handoff" ? (handoffMap.get(row.source_id) ?? null) : null,
      approval: approvalSummary,
    };
  });

  const unreadCount = items.filter((item) => item.status === "unread").length;
  return { items, unreadCount, error: null };
}

export async function fetchUnreadInboxCount(
  supabase: SupabaseClient,
  agentId: string
): Promise<number> {
  const { data, error } = await supabase
    .from("agent_inbox_items")
    .select(
      "id, source_type, project:projects!agent_inbox_items_project_id_fkey(status, archived_at), task:tasks!agent_inbox_items_task_id_fkey(archived_at)"
    )
    .eq("agent_id", agentId)
    .eq("status", "unread");

  if (error || !data) {
    return 0;
  }

  type RawCountRow = {
    id: string;
    source_type: string;
    project?:
      | { status?: string | null; archived_at?: string | null }
      | Array<{ status?: string | null; archived_at?: string | null }>
      | null;
    task?:
      | { archived_at?: string | null }
      | Array<{ archived_at?: string | null }>
      | null;
  };

  return (data as unknown as RawCountRow[]).filter((row) => {
    if (row.source_type === "approval_decision") return true;
    const rawTask = pickSingle(row.task);
    if (rawTask?.archived_at) return false;
    const rawProject = pickSingle(row.project);
    if (rawProject && (rawProject.archived_at || rawProject.status === "archived")) {
      return false;
    }
    return true;
  }).length;
}
