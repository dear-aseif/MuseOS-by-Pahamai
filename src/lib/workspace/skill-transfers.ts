import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";
import type { ApprovalStatus } from "@/lib/workspace/approvals";

export type SkillTransferStatus =
  | "offered"
  | "declined"
  | "accepted"
  | "audit_passed"
  | "audit_failed"
  | "awaiting_approval"
  | "approved"
  | "rejected"
  | "installed"
  | "install_failed";

export type SkillAuditRecommendation = "install" | "park" | "skip";

export const SKILL_TRANSFER_STATUS_LABELS: Record<SkillTransferStatus, string> = {
  offered: "Ditawarkan",
  declined: "Ditolak Penerima",
  accepted: "Diterima (Siap Audit)",
  audit_passed: "Audit Lolos",
  audit_failed: "Audit Gagal",
  awaiting_approval: "Menunggu Persetujuan Owner",
  approved: "Disetujui Owner",
  rejected: "Ditolak Owner",
  installed: "Terpasang",
  install_failed: "Gagal Pasang",
};

export const SKILL_AUDIT_RECOMMENDATION_LABELS: Record<
  SkillAuditRecommendation,
  string
> = {
  install: "Pasang",
  park: "Parkir",
  skip: "Lewati",
};

export const TERMINAL_SKILL_TRANSFER_STATUSES = new Set<SkillTransferStatus>([
  "declined",
  "audit_failed",
  "rejected",
  "installed",
]);

export interface SkillAuditReport {
  provenance: string;
  file_inventory: string[];
  binaries_found: string[];
  has_binary: boolean;
  binary_hard_stop: boolean;
  trigger_points: string;
  runtime_behavior: string;
  sandbox_tested: boolean;
  residual_risks: string;
  recommendation: SkillAuditRecommendation;
  unverified_notes?: string | null;
}

export interface SkillTransferApprovalSummary {
  id: string;
  title: string;
  status: ApprovalStatus;
  decision_note: string | null;
  decided_at: string | null;
}

export interface SkillTransferItem {
  id: string;
  from_agent_id: string;
  to_agent_id: string;
  skill_name: string;
  skill_version: string | null;
  offer_note: string | null;
  file_name: string;
  size_bytes: number;
  package_sha256: string;
  package_files: string[];
  status: SkillTransferStatus;
  responded_at: string | null;
  response_note: string | null;
  audit_passed: boolean;
  audit_has_binary: boolean;
  audit_recommendation: SkillAuditRecommendation | null;
  audit_report: SkillAuditReport | null;
  audited_at: string | null;
  approval_id: string | null;
  installed_version: string | null;
  installed_path: string | null;
  install_error: string | null;
  installed_at: string | null;
  created_at: string;
  updated_at: string;
  from_agent: TaskAgentSummary | null;
  to_agent: TaskAgentSummary | null;
  approval: SkillTransferApprovalSummary | null;
}

export interface ApprovalSkillAuditPayload {
  kind: "skill_transfer";
  skill_transfer_id: string;
  skill_name: string;
  skill_version: string | null;
  from_agent: { id: string; slug: string; name: string };
  to_agent: { id: string; slug: string; name: string };
  file_name: string;
  size_bytes: number;
  package_sha256: string;
  audit_summary: {
    provenance: string;
    file_inventory: string[];
    file_count: number;
    binaries_found: string[];
    has_binary: boolean;
    trigger_points: string;
    runtime_behavior: string;
    sandbox_tested: boolean;
    residual_risks: string;
    recommendation: SkillAuditRecommendation;
    audited_at: string | null;
  };
}

export interface RawSkillTransferRow {
  id: string;
  from_agent_id: string;
  to_agent_id: string;
  skill_name: string;
  skill_version: string | null;
  offer_note: string | null;
  file_name: string;
  size_bytes: number | string;
  storage_path?: string;
  package_sha256: string;
  package_files: unknown;
  status: string;
  responded_at: string | null;
  response_note: string | null;
  audit_passed: boolean;
  audit_has_binary: boolean;
  audit_recommendation: string | null;
  audit_report: unknown;
  audited_at: string | null;
  approval_id: string | null;
  installed_version: string | null;
  installed_path: string | null;
  install_error: string | null;
  installed_at: string | null;
  created_at: string;
  updated_at: string;
  from_agent: TaskAgentSummary | TaskAgentSummary[] | null;
  to_agent: TaskAgentSummary | TaskAgentSummary[] | null;
  approval:
    | {
        id: string;
        title: string;
        status: string;
        decision_note: string | null;
        decided_at: string | null;
      }
    | Array<{
        id: string;
        title: string;
        status: string;
        decision_note: string | null;
        decided_at: string | null;
      }>
    | null;
}

export const SKILL_TRANSFER_SELECT = `
  id,
  from_agent_id,
  to_agent_id,
  skill_name,
  skill_version,
  offer_note,
  file_name,
  size_bytes,
  package_sha256,
  package_files,
  status,
  responded_at,
  response_note,
  audit_passed,
  audit_has_binary,
  audit_recommendation,
  audit_report,
  audited_at,
  approval_id,
  installed_version,
  installed_path,
  install_error,
  installed_at,
  created_at,
  updated_at,
  from_agent:agents!skill_transfers_from_agent_id_fkey(id, slug, name, brand_color),
  to_agent:agents!skill_transfers_to_agent_id_fkey(id, slug, name, brand_color),
  approval:approvals!skill_transfers_approval_id_fkey(id, title, status, decision_note, decided_at)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

const VALID_TRANSFER_STATUSES = new Set<string>(
  Object.keys(SKILL_TRANSFER_STATUS_LABELS)
);

export function normalizeSkillTransferStatus(raw: string): SkillTransferStatus {
  if (VALID_TRANSFER_STATUSES.has(raw)) {
    return raw as SkillTransferStatus;
  }
  return "offered";
}

export function normalizeAuditRecommendation(
  raw: unknown
): SkillAuditRecommendation | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "install" || cleaned === "pasang") return "install";
  if (cleaned === "park" || cleaned === "parkir") return "park";
  if (cleaned === "skip" || cleaned === "lewati") return "skip";
  return null;
}

function normalizeApprovalStatusValue(raw: string): ApprovalStatus {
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

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function normalizeAuditReport(raw: unknown): SkillAuditReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rec = normalizeAuditRecommendation(obj.recommendation) ?? "skip";
  return {
    provenance: typeof obj.provenance === "string" ? obj.provenance : "",
    file_inventory: normalizeStringArray(obj.file_inventory),
    binaries_found: normalizeStringArray(obj.binaries_found),
    has_binary: Boolean(obj.has_binary),
    binary_hard_stop: Boolean(obj.binary_hard_stop),
    trigger_points:
      typeof obj.trigger_points === "string" ? obj.trigger_points : "",
    runtime_behavior:
      typeof obj.runtime_behavior === "string" ? obj.runtime_behavior : "",
    sandbox_tested: Boolean(obj.sandbox_tested),
    residual_risks:
      typeof obj.residual_risks === "string" ? obj.residual_risks : "",
    recommendation: rec,
    unverified_notes:
      typeof obj.unverified_notes === "string" ? obj.unverified_notes : null,
  };
}

export function normalizeSkillTransferRow(
  row: RawSkillTransferRow
): SkillTransferItem {
  const rawApproval = pickSingle(row.approval);
  return {
    id: row.id,
    from_agent_id: row.from_agent_id,
    to_agent_id: row.to_agent_id,
    skill_name: row.skill_name,
    skill_version: row.skill_version,
    offer_note: row.offer_note,
    file_name: row.file_name,
    size_bytes: Number(row.size_bytes ?? 0),
    package_sha256: row.package_sha256,
    package_files: normalizeStringArray(row.package_files),
    status: normalizeSkillTransferStatus(row.status),
    responded_at: row.responded_at,
    response_note: row.response_note,
    audit_passed: Boolean(row.audit_passed),
    audit_has_binary: Boolean(row.audit_has_binary),
    audit_recommendation: normalizeAuditRecommendation(row.audit_recommendation),
    audit_report: normalizeAuditReport(row.audit_report),
    audited_at: row.audited_at,
    approval_id: row.approval_id,
    installed_version: row.installed_version,
    installed_path: row.installed_path,
    install_error: row.install_error,
    installed_at: row.installed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    from_agent: pickSingle(row.from_agent),
    to_agent: pickSingle(row.to_agent),
    approval: rawApproval
      ? {
          id: rawApproval.id,
          title: rawApproval.title,
          status: normalizeApprovalStatusValue(rawApproval.status),
          decision_note: rawApproval.decision_note,
          decided_at: rawApproval.decided_at,
        }
      : null,
  };
}

export function extractApprovalSkillAuditPayload(
  payload: Record<string, unknown> | null | undefined
): ApprovalSkillAuditPayload | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  if (payload.kind !== "skill_transfer") {
    return null;
  }
  const auditSummary = payload.audit_summary;
  if (!auditSummary || typeof auditSummary !== "object" || Array.isArray(auditSummary)) {
    return null;
  }
  const summaryObj = auditSummary as Record<string, unknown>;
  const fromAgent = payload.from_agent as Record<string, unknown> | undefined;
  const toAgent = payload.to_agent as Record<string, unknown> | undefined;
  const rec = normalizeAuditRecommendation(summaryObj.recommendation) ?? "install";

  return {
    kind: "skill_transfer",
    skill_transfer_id:
      typeof payload.skill_transfer_id === "string"
        ? payload.skill_transfer_id
        : "",
    skill_name:
      typeof payload.skill_name === "string" ? payload.skill_name : "",
    skill_version:
      typeof payload.skill_version === "string" ? payload.skill_version : null,
    from_agent: {
      id: typeof fromAgent?.id === "string" ? fromAgent.id : "",
      slug: typeof fromAgent?.slug === "string" ? fromAgent.slug : "",
      name: typeof fromAgent?.name === "string" ? fromAgent.name : "Pengirim",
    },
    to_agent: {
      id: typeof toAgent?.id === "string" ? toAgent.id : "",
      slug: typeof toAgent?.slug === "string" ? toAgent.slug : "",
      name: typeof toAgent?.name === "string" ? toAgent.name : "Penerima",
    },
    file_name: typeof payload.file_name === "string" ? payload.file_name : "",
    size_bytes: Number(payload.size_bytes ?? 0),
    package_sha256:
      typeof payload.package_sha256 === "string" ? payload.package_sha256 : "",
    audit_summary: {
      provenance:
        typeof summaryObj.provenance === "string" ? summaryObj.provenance : "",
      file_inventory: normalizeStringArray(summaryObj.file_inventory),
      file_count: Number(
        summaryObj.file_count ??
          normalizeStringArray(summaryObj.file_inventory).length
      ),
      binaries_found: normalizeStringArray(summaryObj.binaries_found),
      has_binary: Boolean(summaryObj.has_binary),
      trigger_points:
        typeof summaryObj.trigger_points === "string"
          ? summaryObj.trigger_points
          : "",
      runtime_behavior:
        typeof summaryObj.runtime_behavior === "string"
          ? summaryObj.runtime_behavior
          : "",
      sandbox_tested: Boolean(summaryObj.sandbox_tested),
      residual_risks:
        typeof summaryObj.residual_risks === "string"
          ? summaryObj.residual_risks
          : "",
      recommendation: rec,
      audited_at:
        typeof summaryObj.audited_at === "string" ? summaryObj.audited_at : null,
    },
  };
}

/**
 * Memuat daftar transfer skill di bawah RLS pengguna aktif.
 * - Owner melihat semua transfer.
 * - Operator hanya melihat transfer yang menyangkut agent miliknya.
 */
export async function fetchSkillTransfers(
  supabase: SupabaseClient
): Promise<{ transfers: SkillTransferItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("skill_transfers")
    .select(SKILL_TRANSFER_SELECT)
    .order("created_at", { ascending: false });

  if (error) {
    return { transfers: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawSkillTransferRow[];
  return {
    transfers: rows.map(normalizeSkillTransferRow),
    error: null,
  };
}

export function formatPackageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return `${Math.max(0, Math.round(bytes))} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
