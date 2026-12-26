"use client";

import Link from "next/link";
import {
  previewDisabledProps,
  useAppSearchParams,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { useEffect, useState } from "react";
import {
  APPROVAL_AUDIT_LABELS,
  APPROVAL_CATEGORIES,
  APPROVAL_STATUS_LABELS,
  categoryLabel,
  type ApprovalCategory,
  type ApprovalItem,
  type ApprovalStatus,
  type SelectableTaskOption,
} from "@/lib/workspace/approvals";
import {
  extractApprovalSkillAuditPayload,
  formatPackageBytes,
  SKILL_AUDIT_RECOMMENDATION_LABELS,
  SKILL_TRANSFER_STATUS_LABELS,
  type SkillTransferItem,
  type SkillTransferStatus,
} from "@/lib/workspace/skill-transfers";
import { AgentDisplayName } from "@/components/agent-display-name";
import {
  formatActorDisplayName,
  formatAgentDisplayName,
} from "@/lib/workspace/agent-display-name";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

interface ApprovalsCenterProps {
  initialApprovals: ApprovalItem[];
  initialSkillTransfers: SkillTransferItem[];
  selectableTasks: SelectableTaskOption[];
  isOwner: boolean;
  operatorAgentName: string | null;
}

const SKILL_TRANSFER_BADGE_CLASS: Record<SkillTransferStatus, string> = {
  offered:
    "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/70",
  declined:
    "bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
  accepted:
    "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/70",
  audit_passed:
    "bg-teal-50 text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-800/70",
  audit_failed:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/70",
  awaiting_approval:
    "bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/70",
  approved:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70",
  rejected:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/70",
  installed:
    "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:ring-emerald-700",
  install_failed:
    "bg-orange-50 text-orange-800 ring-1 ring-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:ring-orange-800/70",
};

const STATUS_BADGE_CLASS: Record<ApprovalStatus, string> = {
  pending: "bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/70",
  approved: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70",
  rejected: "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/70",
  revision_requested: "bg-violet-50 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800/70",
  cancelled: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
};

function formatDateTimeWib(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function notifyOwnerPendingBadge(
  pendingCount: number,
  approvals?: ApprovalItem[]
) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("museos:approvals-pending-updated", {
        detail: { pendingCount, approvals },
      })
    );
  }
}

const VALID_STATUS_FILTERS = new Set<string>([
  "all",
  "pending",
  "revision_requested",
  "approved",
  "rejected",
]);

function parseStatusFilter(raw: string | null): "all" | ApprovalStatus {
  if (raw && VALID_STATUS_FILTERS.has(raw)) {
    return raw as "all" | ApprovalStatus;
  }
  return "all";
}

export function ApprovalsCenter({
  initialApprovals,
  initialSkillTransfers,
  selectableTasks,
  isOwner,
  operatorAgentName,
}: ApprovalsCenterProps) {
  const searchParams = useAppSearchParams();
  const isPreview = useIsPreview();
  const selectedApprovalId = searchParams.get("id");
  const statusParam = searchParams.get("status");
  const [approvals, setApprovals] = useState<ApprovalItem[]>(initialApprovals);
  const [skillTransfers, setSkillTransfers] = useState<SkillTransferItem[]>(
    initialSkillTransfers
  );
  const [expandedTransferIds, setExpandedTransferIds] = useState<
    Record<string, boolean>
  >({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilterState] = useState<"all" | ApprovalStatus>(
    () => parseStatusFilter(statusParam)
  );
  const [prevStatusParam, setPrevStatusParam] = useState<string | null>(statusParam);
  if (statusParam !== prevStatusParam) {
    setPrevStatusParam(statusParam);
    setStatusFilterState(parseStatusFilter(statusParam));
  }

  function setStatusFilter(next: "all" | ApprovalStatus) {
    setStatusFilterState(next);
    if (!isPreview && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "all") url.searchParams.delete("status");
      else url.searchParams.set("status", next);
      window.history.replaceState(null, "", url.toString());
    }
  }

  // State form buat pengajuan baru (Operator)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ApprovalCategory>("product_release");
  const [description, setDescription] = useState("");
  const [taskId, setTaskId] = useState("");
  const [creating, setCreating] = useState(false);

  // State keputusan Owner per item
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>(
    {}
  );
  const [decidingId, setDecidingId] = useState<string | null>(null);

  // State sunting & ajukan ulang (Operator saat status Revisi)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] =
    useState<ApprovalCategory>("product_release");
  const [editDescription, setEditDescription] = useState("");
  const [editTaskId, setEditTaskId] = useState("");
  const [editNote, setEditNote] = useState("");
  const [resubmitting, setResubmitting] = useState(false);

  // State panel detail & jejak audit yang dibuka
  const [expandedAuditIds, setExpandedAuditIds] = useState<
    Record<string, boolean>
  >({});

  // Polling sederhana setiap 5 detik seperti pola V1 lain
  useEffect(() => {
    if (isPreview) return;
    let active = true;

    async function pollApprovals() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const [appRes, transferRes] = await Promise.all([
          fetch("/api/approvals", { cache: "no-store" }),
          fetch("/api/skill-transfers", { cache: "no-store" }),
        ]);
        if (appRes.ok && active) {
          const data = (await appRes.json()) as {
            approvals?: ApprovalItem[];
            pendingCount?: number;
          };
          if (active && Array.isArray(data.approvals)) {
            setApprovals(data.approvals);
            if (isOwner && typeof data.pendingCount === "number") {
              notifyOwnerPendingBadge(data.pendingCount);
            }
          }
        }
        if (transferRes.ok && active) {
          const tData = (await transferRes.json()) as {
            transfers?: SkillTransferItem[];
          };
          if (active && Array.isArray(tData.transfers)) {
            setSkillTransfers(tData.transfers);
          }
        }
      } catch {
        // Abaikan kegagalan jaringan sementara pada polling
      }
    }

    const interval = setInterval(pollApprovals, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isOwner, isPreview]);

  async function handleCreateApproval(e: React.FormEvent) {
    e.preventDefault();
    if (isPreview) return;
    setErrorMsg(null);
    if (!title.trim() || !description.trim()) {
      setErrorMsg("Judul dan uraian pengajuan wajib diisi.");
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          task_id: taskId || null,
        }),
      });
      const data = (await res.json()) as {
        approvals?: ApprovalItem[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.approvals)) {
        setErrorMsg(data.error ?? "Gagal mengirim pengajuan persetujuan.");
        return;
      }

      setApprovals(data.approvals);
      setTitle("");
      setCategory("product_release");
      setDescription("");
      setTaskId("");
      setShowCreateForm(false);
      notifyOwnerPendingBadge(
        data.approvals.filter((a) => a.status === "pending").length,
        data.approvals
      );
    } catch {
      setErrorMsg("Koneksi terputus saat mengirim pengajuan.");
    } finally {
      setCreating(false);
    }
  }

  async function handleOwnerDecision(
    approvalId: string,
    decision: "approved" | "rejected" | "revision_requested"
  ) {
    if (isPreview) return;
    setDecidingId(approvalId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/approvals/${approvalId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          note: (decisionNotes[approvalId] ?? "").trim() || null,
        }),
      });
      const data = (await res.json()) as {
        approvals?: ApprovalItem[];
        pendingCount?: number;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.approvals)) {
        setErrorMsg(data.error ?? "Gagal menyimpan keputusan.");
        return;
      }

      setApprovals(data.approvals);
      try {
        const tRes = await fetch("/api/skill-transfers", { cache: "no-store" });
        if (tRes.ok) {
          const tData = (await tRes.json()) as {
            transfers?: SkillTransferItem[];
          };
          if (Array.isArray(tData.transfers)) {
            setSkillTransfers(tData.transfers);
          }
        }
      } catch {
        // Abaikan kegagalan penyegaran transfer sementara
      }
      setDecisionNotes((prev) => {
        const next = { ...prev };
        delete next[approvalId];
        return next;
      });
      if (typeof data.pendingCount === "number") {
        notifyOwnerPendingBadge(data.pendingCount, data.approvals);
      } else {
        notifyOwnerPendingBadge(
          data.approvals.filter((a) => a.status === "pending").length,
          data.approvals
        );
      }
    } catch {
      setErrorMsg("Koneksi terputus saat menyimpan keputusan.");
    } finally {
      setDecidingId(null);
    }
  }

  function startRevisionEdit(item: ApprovalItem) {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditDescription(item.description ?? "");
    setEditTaskId(item.task_id ?? "");
    setEditNote("");
    setErrorMsg(null);
  }

  async function handleResubmit(e: React.FormEvent, approvalId: string) {
    e.preventDefault();
    setErrorMsg(null);
    if (!editTitle.trim() || !editDescription.trim()) {
      setErrorMsg("Judul dan uraian pengajuan wajib diisi.");
      return;
    }

    setResubmitting(true);
    try {
      const res = await fetch(`/api/approvals/${approvalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          category: editCategory,
          description: editDescription.trim(),
          task_id: editTaskId || null,
          note: editNote.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        approvals?: ApprovalItem[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.approvals)) {
        setErrorMsg(data.error ?? "Gagal mengajukan ulang pengajuan.");
        return;
      }

      setApprovals(data.approvals);
      setEditingId(null);
      setExpandedAuditIds((prev) => ({ ...prev, [approvalId]: true }));
      notifyOwnerPendingBadge(
        data.approvals.filter((a) => a.status === "pending").length,
        data.approvals
      );
    } catch {
      setErrorMsg("Koneksi terputus saat mengajukan ulang.");
    } finally {
      setResubmitting(false);
    }
  }

  const selectedApproval = selectedApprovalId
    ? (approvals.find((a) => a.id === selectedApprovalId) ?? null)
    : null;
  const pendingCount = approvals.filter((a) => a.status === "pending").length;
  const visibleApprovals = selectedApproval
    ? [selectedApproval]
    : statusFilter === "all"
      ? approvals
      : approvals.filter((a) => a.status === statusFilter);

  return (
    <div className="mx-auto max-w-4xl space-y-6" data-testid="approvals-center">
      {/* Header Pusat Persetujuan */}
      <PageHeader
        testId="approvals-page-header"
        icon={
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <path d="M9 12.75 11.25 15 15 9.75" />
            <rect x="4" y="4" width="16" height="16" rx="4" />
          </svg>
        }
        title="Pusat Persetujuan"
        description={
          isOwner
            ? "Semua pengajuan persetujuan dari seluruh agent. Pengajuan berstatus Menunggu tampil paling atas dan menyegar setiap 5 detik."
            : `Daftar pengajuan persetujuan milik ${operatorAgentName ?? "agent Anda"} beserta riwayat keputusan Owner.`
        }
        rightSlot={
          <>
            <span
              className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60"
              data-testid="approvals-pending-summary"
            >
              {pendingCount} Menunggu
            </span>
            {!isOwner ? (
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm((prev) => !prev);
                  setErrorMsg(null);
                }}
                data-testid="open-create-approval-btn"
                className={buttonClasses("primary", "base", "base", "text-xs!")}
              >
                {showCreateForm ? "Tutup Form" : "Buat Pengajuan"}
              </button>
            ) : null}
          </>
        }
      />

      {/* Tab status Pusat Persetujuan */}
      <div
        role="tablist"
        aria-label="Filter status persetujuan"
        data-testid="approvals-tabs"
        className="flex items-end gap-5 overflow-x-auto border-b border-[var(--border-subtle)]"
      >
        {(
          [
            ["all", "Semua"],
            ["pending", "Menunggu"],
            ["revision_requested", "Revisi"],
            ["approved", "Disetujui"],
            ["rejected", "Ditolak"],
          ] as const
        ).map(([key, label]) => {
          const count =
            key === "all"
              ? approvals.length
              : approvals.filter((a) => a.status === key).length;
          const active = statusFilter === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`approvals-tab-${key}`}
              onClick={() => setStatusFilter(key)}
              className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 text-sm transition ${
                active
                  ? "border-[var(--text-primary)] font-medium text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {label}
              <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {errorMsg ? (
        <div
          role="alert"
          data-testid="approvals-error"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Form Pengajuan Baru (khusus Operator) */}
      {!isOwner && showCreateForm ? (
        <form
          onSubmit={handleCreateApproval}
          data-testid="approval-create-form"
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
            Pengajuan Persetujuan Baru
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="approval-title"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Judul Pengajuan
              </label>
              <input
                id="approval-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mis. Rilis fitur v1.2 ke produksi"
                data-testid="approval-title-input"
                className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:text-slate-100 dark:focus:border-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="approval-category"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Kategori
              </label>
              <select
                id="approval-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ApprovalCategory)
                }
                data-testid="approval-category-select"
                className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
              >
                {APPROVAL_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="approval-desc"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Uraian
            </label>
            <textarea
              id="approval-desc"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan konteks, dampak, dan hal yang perlu disetujui Owner..."
              data-testid="approval-desc-input"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          <div>
            <label
              htmlFor="approval-task"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Tautan Tugas (Opsional)
            </label>
            <select
              id="approval-task"
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              data-testid="approval-task-select"
              className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
            >
              <option value="">Tanpa tautan tugas</option>
              {selectableTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.project_name ? `[${t.project_name}] ${t.title}` : t.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating}
              data-testid="approval-submit-btn"
              className={buttonClasses("primary", "base", "base", "text-xs!")}
            >
              {creating ? "Mengirim..." : "Kirim Pengajuan"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Penanda permintaan terpilih dari sidebar Persetujuan */}
      {selectedApproval ? (
        <div
          data-testid="approval-selected-banner"
          data-approval-id={selectedApproval.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
        >
          <span>
            Menampilkan detail pengajuan terpilih:{" "}
            <strong className="font-semibold text-slate-950 dark:text-slate-50">
              {selectedApproval.title}
            </strong>
          </span>
          <Link
            href="/approvals"
            data-testid="approval-show-all-link"
            className="font-semibold text-slate-900 hover:underline dark:text-slate-100"
          >
            Lihat semua pengajuan
          </Link>
        </div>
      ) : null}

      {/* Daftar Pengajuan */}
      {visibleApprovals.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900"
          data-testid="approvals-empty-state"
        >
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {approvals.length === 0
              ? "Belum ada pengajuan persetujuan."
              : "Tidak ada pengajuan pada filter status ini."}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isOwner
              ? "Pengajuan baru dari para operator akan muncul otomatis di sini."
              : "Gunakan tombol Buat Pengajuan untuk mengajukan persetujuan ke Owner."}
          </p>
        </div>
      ) : (
        <ul className="space-y-4" data-testid="approvals-list">
          {visibleApprovals.map((item) => {
            const isFinalLocked =
              item.status === "approved" || item.status === "rejected";
            const isRevision = item.status === "revision_requested";
            const isPending = item.status === "pending";
            const auditExpanded = Boolean(expandedAuditIds[item.id]);
            const isEditingThis = editingId === item.id;

            return (
              <li
                key={item.id}
                data-testid="approval-card"
                data-approval-id={item.id}
                data-approval-status={item.status}
                className={`rounded-2xl border bg-white p-4 shadow-xs sm:p-5 dark:bg-slate-900 ${
                  isPending ? "border-amber-300/80 dark:border-amber-700/70" : "border-slate-200 dark:border-slate-800"
                }`}
              >
                {/* Meta header */}
                <div className="flex flex-wrap items-center gap-2">
                  {item.agent ? (
                    <span
                      className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{ "--agent-color": item.agent.brand_color } as React.CSSProperties}
                      data-testid="approval-agent-badge"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: item.agent.brand_color }}
                        aria-hidden="true"
                      />
                      <AgentDisplayName
                        agent={item.agent}
                        platformClassName="font-normal opacity-75"
                      />
                    </span>
                  ) : null}

                  <span
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    data-testid="approval-category-badge"
                  >
                    {categoryLabel(item.category)}
                  </span>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASS[item.status]}`}
                    data-testid="approval-status-badge"
                  >
                    {APPROVAL_STATUS_LABELS[item.status]}
                  </span>

                  {isFinalLocked ? (
                    <span
                      className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950"
                      data-testid="approval-locked-badge"
                    >
                      Terkunci
                    </span>
                  ) : null}

                  <span className="text-[12px] text-slate-400 sm:ml-auto dark:text-slate-400">
                    {formatDateTimeWib(item.created_at)} WITA
                  </span>
                </div>

                {/* Konten utama atau form revisi */}
                {isEditingThis ? (
                  <form
                    onSubmit={(e) => handleResubmit(e, item.id)}
                    data-testid="approval-revision-form"
                    className="mt-4 space-y-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3.5 dark:border-violet-800/70 dark:bg-violet-950/35"
                  >
                    <p className="text-xs font-bold text-violet-900 dark:text-violet-200">
                      Sunting Pengajuan dan Ajukan Ulang
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        data-testid="approval-edit-title-input"
                        className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as ApprovalCategory)
                        }
                        data-testid="approval-edit-category-select"
                        className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {APPROVAL_CATEGORIES.map((cat) => (
                          <option key={cat.value} value={cat.value}>
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      rows={3}
                      required
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      data-testid="approval-edit-desc-input"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Catatan revisi (opsional)"
                      data-testid="approval-resubmit-note-input"
                      className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        disabled={resubmitting}
                        data-testid="approval-resubmit-btn"
                        className={buttonClasses("secondary", "base", "base", "text-xs!")}
                      >
                        {resubmitting ? "Mengajukan..." : "Ajukan Ulang"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-3">
                    <h3
                      className="text-base font-bold text-slate-950 dark:text-slate-50"
                      data-testid="approval-title"
                    >
                      {item.title}
                    </h3>
                    {(() => {
                      const skillAudit =
                        item.category === "skill_install"
                          ? extractApprovalSkillAuditPayload(item.payload)
                          : null;
                      if (skillAudit) {
                        const audit = skillAudit.audit_summary;
                        return (
                          <div
                            className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                            data-testid="approval-skill-audit-summary"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Ringkasan Audit Pra-Install
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                                    audit.has_binary
                                      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  }`}
                                >
                                  {audit.has_binary
                                    ? `Biner terdeteksi (${audit.binaries_found.length})`
                                    : "0 biner"}
                                </span>
                                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[12px] font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                                  Sandbox:{" "}
                                  {audit.sandbox_tested ? "Teruji" : "Belum"}
                                </span>
                                <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                                  Rekomendasi:{" "}
                                  {
                                    SKILL_AUDIT_RECOMMENDATION_LABELS[
                                      audit.recommendation
                                    ]
                                  }
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                              <span>
                                Skill:{" "}
                                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                                  {skillAudit.skill_name}
                                  {skillAudit.skill_version
                                    ? ` v${skillAudit.skill_version}`
                                    : ""}
                                </strong>
                              </span>
                              <span>
                                Alur:{" "}
                                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                                  {formatAgentDisplayName(skillAudit.from_agent)} ke{" "}
                                  {formatAgentDisplayName(skillAudit.to_agent)}
                                </strong>
                              </span>
                              <span>
                                Paket: {skillAudit.file_name} (
                                {formatPackageBytes(skillAudit.size_bytes)})
                              </span>
                            </div>

                            <dl className="grid gap-2 text-xs sm:grid-cols-2">
                              <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700/80">
                                <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                  Asal-usul
                                </dt>
                                <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                                  {audit.provenance}
                                </dd>
                              </div>
                              <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700/80">
                                <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                  Inventaris File ({audit.file_count} berkas)
                                </dt>
                                <dd className="mt-1 flex flex-wrap gap-1">
                                  {audit.file_inventory.slice(0, 8).map((f) => (
                                    <code
                                      key={f}
                                      className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                    >
                                      {f}
                                    </code>
                                  ))}
                                  {audit.file_inventory.length > 8 ? (
                                    <span className="text-[12px] text-slate-500">
                                      +{audit.file_inventory.length - 8} lainnya
                                    </span>
                                  ) : null}
                                </dd>
                              </div>
                              <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700/80">
                                <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                  Titik Pemicu
                                </dt>
                                <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                                  {audit.trigger_points}
                                </dd>
                              </div>
                              <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700/80">
                                <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                  Perilaku Runtime
                                </dt>
                                <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                                  {audit.runtime_behavior}
                                </dd>
                              </div>
                              <div className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/80 sm:col-span-2 dark:bg-slate-900 dark:ring-slate-700/80">
                                <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                  Risiko Sisa
                                </dt>
                                <dd className="mt-0.5 text-slate-800 dark:text-slate-200">
                                  {audit.residual_risks}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        );
                      }
                      return item.description ? (
                        <p
                          className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300"
                          data-testid="approval-description"
                        >
                          {item.description}
                        </p>
                      ) : null;
                    })()}

                    <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      {item.task && item.task.project_id ? (
                        <Link
                          href={`/projects/${item.task.project_id}/tasks/${item.task.id}`}
                          className="font-semibold text-sky-700 hover:underline dark:text-sky-300"
                        >
                          Tugas terkait: {item.task.title}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                )}

                {/* Ringkasan keputusan Owner (bila sudah diputuskan / diminta revisi) */}
                {item.decided_at ? (
                  <div
                    className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
                    data-testid="approval-decision-box"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        Keputusan: {APPROVAL_STATUS_LABELS[item.status]}
                      </span>
                      <span aria-hidden="true">/</span>
                      <span data-testid="approval-decider-name">
                        {item.decider?.full_name ?? "Owner"}
                      </span>
                      <span aria-hidden="true">/</span>
                      <span
                        className="text-slate-500 dark:text-slate-400"
                        data-testid="approval-decided-at"
                      >
                        {formatDateTimeWib(item.decided_at)} WITA
                      </span>
                    </div>
                    {item.decision_note ? (
                      <p
                        className="mt-1.5 text-slate-800 dark:text-slate-200"
                        data-testid="approval-decision-note"
                      >
                        Catatan: {item.decision_note}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Kontrol Keputusan Owner (khusus Owner pada status Menunggu) */}
                {isOwner && isPending ? (
                  <div
                    className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800"
                    data-testid="approval-decision-controls"
                  >
                    <input
                      type="text"
                      readOnly={isPreview}
                      {...previewDisabledProps(isPreview)}
                      value={decisionNotes[item.id] ?? ""}
                      onChange={(e) => {
                        if (isPreview) return;
                        setDecisionNotes((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }));
                      }}
                      placeholder="Catatan keputusan untuk operator (opsional)..."
                      data-testid="approval-decision-note-input"
                      className="min-h-10 w-full rounded-xl border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:text-slate-100 dark:focus:border-slate-400"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={decidingId === item.id}
                        {...previewDisabledProps(isPreview)}
                        onClick={() => handleOwnerDecision(item.id, "approved")}
                        data-testid="approval-approve-btn"
                        className={buttonClasses("secondary", "base", "base", "text-xs!")}
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        disabled={decidingId === item.id}
                        {...previewDisabledProps(isPreview)}
                        onClick={() =>
                          handleOwnerDecision(item.id, "revision_requested")
                        }
                        data-testid="approval-revision-btn"
                        className={buttonClasses("outline", "base", "base", "text-xs!")}
                      >
                        Minta Revisi
                      </button>
                      <button
                        type="button"
                        disabled={decidingId === item.id}
                        {...previewDisabledProps(isPreview)}
                        onClick={() => handleOwnerDecision(item.id, "rejected")}
                        data-testid="approval-reject-btn"
                        className={buttonClasses("secondary-destructive", "base", "base", "text-xs!")}
                      >
                        Tolak
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Footer aksi: tombol Sunting Revisi (Operator) + toggle Jejak Audit */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAuditIds((prev) => ({
                        ...prev,
                        [item.id]: !prev[item.id],
                      }))
                    }
                    data-testid="approval-audit-toggle"
                    className="text-xs font-semibold text-slate-600 hover:text-slate-950 hover:underline dark:text-slate-400 dark:hover:text-white"
                  >
                    {auditExpanded
                      ? `Sembunyikan Jejak Audit (${item.audit_logs.length})`
                      : `Lihat Jejak Audit (${item.audit_logs.length})`}
                  </button>

                  {!isOwner && isRevision && !isEditingThis ? (
                    <button
                      type="button"
                      onClick={() => startRevisionEdit(item)}
                      data-testid="approval-edit-revision-btn"
                      className="inline-flex min-h-9 items-center justify-center rounded-lg bg-violet-600 px-3.5 text-xs font-semibold text-white hover:bg-violet-700"
                    >
                      Sunting &amp; Ajukan Ulang
                    </button>
                  ) : null}
                </div>

                {/* Panel Jejak Audit */}
                {auditExpanded ? (
                  <div
                    className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                    data-testid="approval-audit-panel"
                  >
                    <h4 className="text-xs font-bold tracking-wide text-slate-600 uppercase dark:text-slate-400">
                      Jejak Audit Keputusan
                    </h4>
                    {item.audit_logs.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Belum ada catatan jejak audit.
                      </p>
                    ) : (
                      <ol
                        className="mt-2.5 space-y-2"
                        data-testid="approval-audit-list"
                      >
                        {item.audit_logs.map((log) => (
                          <li
                            key={log.id}
                            data-testid="approval-audit-item"
                            data-audit-action={log.action}
                            className="flex flex-col gap-0.5 rounded-lg bg-white px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200/70 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700/80"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {APPROVAL_AUDIT_LABELS[log.action]}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                oleh{" "}
                                {formatActorDisplayName({
                                  agent:
                                    log.actor_user?.role === "owner"
                                      ? null
                                      : item.agent,
                                  user: log.actor_user,
                                  fallback: "Pengguna",
                                })}
                              </span>
                              <time
                                dateTime={log.created_at}
                                className="text-[12px] text-slate-400 sm:ml-auto dark:text-slate-400"
                              >
                                {formatDateTimeWib(log.created_at)} WITA
                              </time>
                            </div>
                            {log.note ? (
                              <p className="text-slate-600 dark:text-slate-400">
                                Catatan: {log.note}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Bagian Transfer Skill antar Agent (satu tempat dengan daftar persetujuan) */}
      {!selectedApproval ? (
        <section
          aria-labelledby="skill-transfers-heading"
          data-testid="skill-transfers-section"
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3
                id="skill-transfers-heading"
                className="text-base font-bold tracking-tight text-slate-950 dark:text-slate-50"
              >
                Transfer Skill antar Agent
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isOwner
                  ? "Semua transfer paket skill antar agent, hasil gerbang audit pra-install, dan status keputusan Owner."
                  : `Transfer skill yang melibatkan ${operatorAgentName ?? "agent Anda"} (semua paket wajib melewati audit pra-install dan persetujuan Owner).`}
              </p>
            </div>
            <span
              className="self-start rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 sm:self-auto dark:bg-slate-800 dark:text-slate-300"
              data-testid="skill-transfers-count"
            >
              {skillTransfers.length} Transfer
            </span>
          </div>

          {skillTransfers.length === 0 ? (
            <div
              className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-700"
              data-testid="skill-transfers-empty"
            >
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Belum ada transfer skill antar agent.
              </p>
            </div>
          ) : (
            <ul
              className="mt-4 space-y-3"
              data-testid="skill-transfers-list"
            >
              {skillTransfers.map((transfer) => {
                const expanded = Boolean(expandedTransferIds[transfer.id]);
                const audit = transfer.audit_report;
                return (
                  <li
                    key={transfer.id}
                    data-testid="skill-transfer-card"
                    data-transfer-id={transfer.id}
                    data-transfer-status={transfer.status}
                    className={`rounded-xl border p-3.5 sm:p-4 ${
                      transfer.status === "awaiting_approval"
                        ? "border-amber-300/80 bg-amber-50/30 dark:border-amber-700/70 dark:bg-amber-950/15"
                        : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {transfer.from_agent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                          style={
                            {
                              "--agent-color": transfer.from_agent.brand_color,
                            } as React.CSSProperties
                          }
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: transfer.from_agent.brand_color,
                            }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={transfer.from_agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : null}

                      <span className="text-xs font-semibold text-slate-400">
                        ke
                      </span>

                      {transfer.to_agent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                          style={
                            {
                              "--agent-color": transfer.to_agent.brand_color,
                            } as React.CSSProperties
                          }
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: transfer.to_agent.brand_color,
                            }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={transfer.to_agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : null}

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${SKILL_TRANSFER_BADGE_CLASS[transfer.status]}`}
                        data-testid="skill-transfer-status-badge"
                      >
                        {SKILL_TRANSFER_STATUS_LABELS[transfer.status]}
                      </span>

                      <span className="text-[12px] text-slate-400 sm:ml-auto">
                        {formatDateTimeWib(transfer.created_at)} WITA
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h4
                          className="text-sm font-bold text-slate-950 dark:text-slate-50"
                          data-testid="skill-transfer-name"
                        >
                          {transfer.skill_name}
                          {transfer.skill_version
                            ? ` v${transfer.skill_version}`
                            : ""}
                        </h4>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Paket: {transfer.file_name} (
                          {formatPackageBytes(transfer.size_bytes)},{" "}
                          {transfer.package_files.length} berkas)
                        </p>
                      </div>

                      {transfer.approval_id ? (
                        <Link
                          href={`/approvals?id=${encodeURIComponent(transfer.approval_id)}`}
                          data-testid="skill-transfer-approval-link"
                          className="inline-flex min-h-8 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Lihat Kartu Persetujuan
                        </Link>
                      ) : null}
                    </div>

                    {/* Ringkasan audit, keputusan, dan pemasangan */}
                    <div className="mt-2.5 grid gap-2 text-xs sm:grid-cols-2">
                      <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-800">
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          Hasil Audit Pra-Install
                        </span>
                        <p
                          className="mt-0.5 font-medium text-slate-800 dark:text-slate-200"
                          data-testid="skill-transfer-audit-line"
                        >
                          {!audit
                            ? transfer.status === "declined"
                              ? "Tidak diaudit (tawaran ditolak penerima)."
                              : "Belum diaudit oleh penerima."
                            : transfer.audit_has_binary
                              ? `Gagal (HARD STOP biner: ${audit.binaries_found.join(", ") || "biner terdeteksi"}).`
                              : transfer.audit_passed
                                ? `Lolos (0 biner, sandbox teruji, rekomendasi ${
                                    transfer.audit_recommendation
                                      ? SKILL_AUDIT_RECOMMENDATION_LABELS[
                                          transfer.audit_recommendation
                                        ]
                                      : "Pasang"
                                  }).`
                                : `Gagal (rekomendasi ${
                                    transfer.audit_recommendation
                                      ? SKILL_AUDIT_RECOMMENDATION_LABELS[
                                          transfer.audit_recommendation
                                        ]
                                      : "Lewati"
                                  }).`}
                        </p>
                      </div>

                      <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-800">
                        <span className="font-semibold text-slate-500 dark:text-slate-400">
                          Keputusan dan Pemasangan
                        </span>
                        <p
                          className="mt-0.5 font-medium text-slate-800 dark:text-slate-200"
                          data-testid="skill-transfer-decision-line"
                        >
                          {transfer.status === "installed"
                            ? `Terpasang v${transfer.installed_version ?? "-"} di ${transfer.installed_path ?? "-"}`
                            : transfer.status === "install_failed"
                              ? `Gagal pasang: ${transfer.install_error ?? "Kesalahan tidak diketahui"}`
                              : transfer.approval
                                ? `${APPROVAL_STATUS_LABELS[transfer.approval.status]}${
                                    transfer.approval.decision_note
                                      ? ` (${transfer.approval.decision_note})`
                                      : ""
                                  }`
                                : transfer.status === "rejected"
                                  ? "Ditolak Owner"
                                  : transfer.status === "approved"
                                    ? "Disetujui Owner, siap dipasang penerima"
                                    : "Belum diajukan ke Owner"}
                        </p>
                      </div>
                    </div>

                    {audit ? (
                      <div className="mt-2.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTransferIds((prev) => ({
                              ...prev,
                              [transfer.id]: !prev[transfer.id],
                            }))
                          }
                          data-testid="skill-transfer-audit-toggle"
                          className="text-xs font-semibold text-slate-600 hover:text-slate-950 hover:underline dark:text-slate-400 dark:hover:text-white"
                        >
                          {expanded
                            ? "Sembunyikan Rincian Audit"
                            : "Lihat Rincian Audit"}
                        </button>

                        {expanded ? (
                          <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                            <div>
                              <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                Asal-usul
                              </dt>
                              <dd className="text-slate-800 dark:text-slate-200">
                                {audit.provenance}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                Titik Pemicu
                              </dt>
                              <dd className="text-slate-800 dark:text-slate-200">
                                {audit.trigger_points}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                Perilaku Runtime
                              </dt>
                              <dd className="text-slate-800 dark:text-slate-200">
                                {audit.runtime_behavior}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-semibold text-slate-500 dark:text-slate-400">
                                Risiko Sisa
                              </dt>
                              <dd className="text-slate-800 dark:text-slate-200">
                                {audit.residual_risks}
                              </dd>
                            </div>
                          </dl>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
