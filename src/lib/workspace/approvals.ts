import type { SupabaseClient } from "@supabase/supabase-js";
import {
  stripPlatformFromSelect,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export type ApprovalCategory =
  | "content_publication"
  | "product_release"
  | "client_document"
  | "access_security"
  | "skill_install"
  | "other";

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "revision_requested"
  | "cancelled";

export type ApprovalAuditAction =
  | "submitted"
  | "approved"
  | "rejected"
  | "revision_requested"
  | "resubmitted";

export const APPROVAL_CATEGORIES: ReadonlyArray<{
  value: ApprovalCategory;
  label: string;
}> = [
  { value: "content_publication", label: "Publikasi Konten" },
  { value: "product_release", label: "Rilis Produk" },
  { value: "client_document", label: "Dokumen Klien" },
  { value: "access_security", label: "Perubahan Akses atau Keamanan" },
  { value: "skill_install", label: "Pemasangan Skill" },
  { value: "other", label: "Lainnya" },
];

export const VALID_APPROVAL_CATEGORIES = new Set<string>(
  APPROVAL_CATEGORIES.map((c) => c.value)
);

export const VALID_APPROVAL_STATUSES = new Set<string>([
  "pending",
  "approved",
  "rejected",
  "revision_requested",
  "cancelled",
]);

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "Menunggu",
  approved: "Disetujui",
  rejected: "Ditolak",
  revision_requested: "Revisi",
  cancelled: "Dibatalkan",
};

export const APPROVAL_AUDIT_LABELS: Record<ApprovalAuditAction, string> = {
  submitted: "Diajukan",
  approved: "Disetujui",
  rejected: "Ditolak",
  revision_requested: "Diminta Revisi",
  resubmitted: "Diajukan Ulang",
};

export interface ApprovalUserSummary {
  id: string;
  full_name: string;
  role: string;
}

export interface ApprovalTaskLink {
  id: string;
  title: string;
  project_id: string | null;
}

export interface ApprovalAuditLogItem {
  id: string;
  approval_id: string;
  agent_id: string;
  actor_user_id: string | null;
  action: ApprovalAuditAction;
  note: string | null;
  created_at: string;
  actor_user: ApprovalUserSummary | null;
}

export interface ApprovalItem {
  id: string;
  agent_id: string;
  project_id: string | null;
  task_id: string | null;
  title: string;
  category: ApprovalCategory;
  description: string | null;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | null;
  requester: ApprovalUserSummary | null;
  decider: ApprovalUserSummary | null;
  task: ApprovalTaskLink | null;
  audit_logs: ApprovalAuditLogItem[];
}

export interface SelectableTaskOption {
  id: string;
  title: string;
  project_id: string | null;
  project_name: string | null;
}

interface RawApprovalRow {
  id: string;
  agent_id: string;
  project_id: string | null;
  task_id: string | null;
  title: string;
  category: string;
  description: string | null;
  payload: Record<string, unknown> | null;
  status: string;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
  requester: ApprovalUserSummary | ApprovalUserSummary[] | null;
  decider: ApprovalUserSummary | ApprovalUserSummary[] | null;
  task: ApprovalTaskLink | ApprovalTaskLink[] | null;
}

interface RawAuditRow {
  id: string;
  approval_id: string;
  agent_id: string;
  actor_user_id: string | null;
  action: string;
  note: string | null;
  created_at: string;
  actor_user: ApprovalUserSummary | ApprovalUserSummary[] | null;
}

const APPROVAL_SELECT = `
  id,
  agent_id,
  project_id,
  task_id,
  title,
  category,
  description,
  payload,
  status,
  decision_note,
  decided_at,
  created_at,
  updated_at,
  agent:agents!approvals_agent_id_fkey(id, slug, name, platform, brand_color),
  requester:users!approvals_requested_by_fkey(id, full_name, role),
  decider:users!approvals_decided_by_fkey(id, full_name, role),
  task:tasks!approvals_task_id_fkey(id, title, project_id)
`;

const APPROVAL_SELECT_LEGACY = stripPlatformFromSelect(APPROVAL_SELECT);

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeCategory(raw: string): ApprovalCategory {
  if (VALID_APPROVAL_CATEGORIES.has(raw)) {
    return raw as ApprovalCategory;
  }
  return "other";
}

function normalizeStatus(raw: string): ApprovalStatus {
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

function normalizeAction(raw: string): ApprovalAuditAction {
  if (
    raw === "submitted" ||
    raw === "approved" ||
    raw === "rejected" ||
    raw === "revision_requested" ||
    raw === "resubmitted"
  ) {
    return raw;
  }
  return "submitted";
}

export function categoryLabel(category: ApprovalCategory): string {
  return (
    APPROVAL_CATEGORIES.find((c) => c.value === category)?.label ?? "Lainnya"
  );
}

function mapRawApprovalRows(
  rows: RawApprovalRow[],
  auditMap: Map<string, ApprovalAuditLogItem[]>
): ApprovalItem[] {
  return rows.map((row) => ({
    id: row.id,
    agent_id: row.agent_id,
    project_id: row.project_id,
    task_id: row.task_id,
    title: row.title,
    category: normalizeCategory(row.category),
    description: row.description,
    payload:
      row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
        ? row.payload
        : {},
    status: normalizeStatus(row.status),
    decision_note: row.decision_note,
    decided_at: row.decided_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    agent: pickSingle(row.agent),
    requester: pickSingle(row.requester),
    decider: pickSingle(row.decider),
    task: pickSingle(row.task),
    audit_logs: auditMap.get(row.id) ?? [],
  }));
}

async function fetchAuditLogMap(
  supabase: SupabaseClient,
  approvalIds: string[]
): Promise<Map<string, ApprovalAuditLogItem[]>> {
  const auditMap = new Map<string, ApprovalAuditLogItem[]>();
  if (approvalIds.length === 0) {
    return auditMap;
  }

  const { data: auditData } = await supabase
    .from("approval_audit_logs")
    .select(
      `
      id,
      approval_id,
      agent_id,
      actor_user_id,
      action,
      note,
      created_at,
      actor_user:users!approval_audit_logs_actor_user_id_fkey(id, full_name, role)
    `
    )
    .in("approval_id", approvalIds)
    .order("created_at", { ascending: true });

  for (const rawAudit of (auditData ?? []) as unknown as RawAuditRow[]) {
    const list = auditMap.get(rawAudit.approval_id) ?? [];
    list.push({
      id: rawAudit.id,
      approval_id: rawAudit.approval_id,
      agent_id: rawAudit.agent_id,
      actor_user_id: rawAudit.actor_user_id,
      action: normalizeAction(rawAudit.action),
      note: rawAudit.note,
      created_at: rawAudit.created_at,
      actor_user: pickSingle(rawAudit.actor_user),
    });
    auditMap.set(rawAudit.approval_id, list);
  }

  return auditMap;
}

/**
 * Mengambil daftar pengajuan persetujuan beserta jejak auditnya di bawah RLS.
 * Untuk Owner: status 'pending' (Menunggu) diurutkan paling atas, lalu terbaru ke terlama.
 */
export async function fetchApprovalsWithAudit(
  supabase: SupabaseClient,
  isOwner: boolean
): Promise<{
  approvals: ApprovalItem[];
  pendingCount: number;
  error: string | null;
}> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("approvals")
        .select(APPROVAL_SELECT)
        .order("created_at", { ascending: false }),
    () =>
      supabase
        .from("approvals")
        .select(APPROVAL_SELECT_LEGACY)
        .order("created_at", { ascending: false })
  );

  if (error) {
    return { approvals: [], pendingCount: 0, error: error.message };
  }

  const rows = (data ?? []) as unknown as RawApprovalRow[];
  const auditMap = await fetchAuditLogMap(
    supabase,
    rows.map((r) => r.id)
  );

  let approvals = mapRawApprovalRows(rows, auditMap);

  if (isOwner) {
    approvals = [...approvals].sort((a, b) => {
      const aPending = a.status === "pending" ? 0 : 1;
      const bPending = b.status === "pending" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }

  const pendingCount = approvals.filter((a) => a.status === "pending").length;
  return { approvals, pendingCount, error: null };
}

/**
 * Mengambil daftar pengajuan persetujuan HANYA milik satu agent (untuk API agent).
 */
export async function fetchAgentApprovalsWithAudit(
  admin: SupabaseClient,
  agentId: string,
  options?: {
    status?: ApprovalStatus;
    category?: ApprovalCategory;
    limit?: number;
  }
): Promise<{
  approvals: ApprovalItem[];
  pendingCount: number;
  error: string | null;
}> {
  let query = admin
    .from("approvals")
    .select(APPROVAL_SELECT)
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false });

  if (options?.status) {
    query = query.eq("status", options.status);
  }
  if (options?.category) {
    query = query.eq("category", options.category);
  }
  if (options?.limit) {
    query = query.limit(options.limit);
  }

  const [{ data, error }, { count: pendingCountRaw }] = await Promise.all([
    query,
    admin
      .from("approvals")
      .select("id", { count: "exact", head: true })
      .eq("agent_id", agentId)
      .eq("status", "pending"),
  ]);

  if (error) {
    return { approvals: [], pendingCount: 0, error: error.message };
  }

  const rows = (data ?? []) as unknown as RawApprovalRow[];
  const auditMap = await fetchAuditLogMap(
    admin,
    rows.map((r) => r.id)
  );
  const approvals = mapRawApprovalRows(rows, auditMap);
  const pendingCount =
    typeof pendingCountRaw === "number"
      ? pendingCountRaw
      : approvals.filter((a) => a.status === "pending").length;

  return { approvals, pendingCount, error: null };
}

/**
 * Mengambil satu pengajuan persetujuan berdasarkan ID beserta jejak auditnya (untuk API agent).
 * Pemanggil wajib memverifikasi approval.agent_id === ctx.agent.id sebelum mengembalikannya.
 */
export async function fetchApprovalByIdAdmin(
  admin: SupabaseClient,
  approvalId: string
): Promise<{ approval: ApprovalItem | null; error: string | null }> {
  const { data, error } = await admin
    .from("approvals")
    .select(APPROVAL_SELECT)
    .eq("id", approvalId)
    .maybeSingle();

  if (error) {
    return { approval: null, error: error.message };
  }
  if (!data) {
    return { approval: null, error: null };
  }

  const row = data as unknown as RawApprovalRow;
  const auditMap = await fetchAuditLogMap(admin, [row.id]);
  const [approval] = mapRawApprovalRows([row], auditMap);
  return { approval: approval ?? null, error: null };
}

export async function fetchPendingApprovalsCount(
  supabase: SupabaseClient
): Promise<number> {
  const { count, error } = await supabase
    .from("approvals")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  if (error || typeof count !== "number") {
    return 0;
  }
  return count;
}

export async function fetchSelectableTasksForApproval(
  supabase: SupabaseClient
): Promise<SelectableTaskOption[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select(
      "id, title, project_id, project:projects!tasks_project_id_fkey(name, status, archived_at)"
    )
    .not("project_id", "is", null)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return (
    data as unknown as Array<{
      id: string;
      title: string;
      project_id: string | null;
      project:
        | { name: string; status?: string | null; archived_at?: string | null }
        | Array<{
            name: string;
            status?: string | null;
            archived_at?: string | null;
          }>
        | null;
    }>
  )
    .filter((row) => {
      const project = pickSingle(row.project);
      return !project || (!project.archived_at && project.status !== "archived");
    })
    .map((row) => {
      const project = pickSingle(row.project);
      return {
        id: row.id,
        title: row.title,
        project_id: row.project_id,
        project_name: project?.name ?? null,
      };
    });
}

export { APPROVAL_SELECT };
