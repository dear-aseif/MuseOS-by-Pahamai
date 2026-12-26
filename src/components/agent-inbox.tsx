"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import {
  APPROVAL_STATUS_LABELS,
  categoryLabel as approvalCategoryLabel,
} from "@/lib/workspace/approvals";
import {
  INBOX_STATUS_OPTIONS,
  type AgentInboxItem,
  type InboxApprovalDecision,
  type InboxItemStatus,
} from "@/lib/workspace/inbox";
import { BOARD_COLUMNS, type BoardColumnStatus } from "@/lib/workspace/tasks";

interface AgentInboxProps {
  selectedAgent: WorkspaceAgent;
  allAgents: WorkspaceAgent[];
  initialItems: AgentInboxItem[];
  isReadOnly: boolean;
  selectedItemId?: string | null;
}

const INBOX_STATUS_BADGE: Record<InboxItemStatus, string> = {
  unread: "bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/70",
  read: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  in_progress: "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/70",
  done: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70",
};

const APPROVAL_DECISION_BADGE: Record<InboxApprovalDecision, string> = {
  approved:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/70",
  rejected:
    "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/70",
  revision_requested:
    "bg-violet-50 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800/70",
};

function inboxStatusLabel(status: InboxItemStatus): string {
  return (
    INBOX_STATUS_OPTIONS.find((opt) => opt.value === status)?.label ?? status
  );
}

function boardStatusLabel(status: BoardColumnStatus): string {
  return BOARD_COLUMNS.find((col) => col.status === status)?.label ?? status;
}

function formatDueDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatDateTimeWib(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function notifySidebarUnread(
  count: number,
  extra?: { readItemId?: string; items?: AgentInboxItem[] }
) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("museos:inbox-unread-updated", {
        detail: {
          unreadCount: count,
          readItemId: extra?.readItemId,
          items: extra?.items,
        },
      })
    );
  }
}

export function AgentInbox({
  selectedAgent,
  allAgents,
  initialItems,
  isReadOnly,
  selectedItemId = null,
}: AgentInboxProps) {
  const searchParams = useSearchParams();
  const activeItemId = searchParams.get("item") ?? selectedItemId;
  const [items, setItems] = useState<AgentInboxItem[]>(initialItems);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | InboxItemStatus>(
    "all"
  );
  const autoMarkedRef = useRef<Set<string>>(new Set());

  // Polling sederhana setiap 5 detik seperti pola chat V1
  useEffect(() => {
    let active = true;

    async function pollInbox() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch(
          `/api/inbox?agent_id=${encodeURIComponent(selectedAgent.id)}`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          items?: AgentInboxItem[];
          unreadCount?: number;
        };
        if (!active || !Array.isArray(data.items)) return;
        setItems(data.items);
        if (!isReadOnly && typeof data.unreadCount === "number") {
          notifySidebarUnread(data.unreadCount, { items: data.items });
        }
      } catch {
        // Abaikan kegagalan jaringan sementara pada polling
      }
    }

    const interval = setInterval(pollInbox, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [selectedAgent.id, isReadOnly]);

  const handleStatusChange = useCallback(
    async (itemId: string, nextStatus: InboxItemStatus) => {
      if (isReadOnly) return;
      setUpdatingId(itemId);
      setErrorMsg(null);

      try {
        const res = await fetch(`/api/inbox/${itemId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        });
        const data = (await res.json()) as {
          item?: {
            id: string;
            status: InboxItemStatus;
            read_at: string | null;
            completed_at: string | null;
            updated_at: string;
          };
          unreadCount?: number;
          error?: string;
        };

        if (!res.ok || !data.item) {
          setErrorMsg(data.error ?? "Gagal memperbarui status item Inbox.");
          return;
        }

        setItems((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: data.item!.status,
                  read_at: data.item!.read_at,
                  completed_at: data.item!.completed_at,
                  updated_at: data.item!.updated_at,
                }
              : it
          )
        );

        if (typeof data.unreadCount === "number") {
          notifySidebarUnread(data.unreadCount, {
            readItemId: nextStatus !== "unread" ? itemId : undefined,
          });
        }
      } catch {
        setErrorMsg("Koneksi terputus saat memperbarui status item.");
      } finally {
        setUpdatingId(null);
      }
    },
    [isReadOnly]
  );

  const selectedItem = activeItemId
    ? (items.find((it) => it.id === activeItemId) ?? null)
    : null;

  // Tandai item sebagai dibaca saat dibuka lewat ?item=<id> (khusus Operator pemilik inbox)
  useEffect(() => {
    if (isReadOnly || !selectedItem) return;
    if (selectedItem.status !== "unread") return;
    if (autoMarkedRef.current.has(selectedItem.id)) return;
    autoMarkedRef.current.add(selectedItem.id);
    void handleStatusChange(selectedItem.id, "read");
  }, [isReadOnly, selectedItem, handleStatusChange]);

  const unreadCount = items.filter((i) => i.status === "unread").length;
  const visibleItems = selectedItem
    ? [selectedItem]
    : statusFilter === "all"
      ? items
      : items.filter((i) => i.status === statusFilter);

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="agent-inbox">
      {/* Header Inbox + pemilih agent khusus Owner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-xs"
              style={{ backgroundColor: selectedAgent.brand_color }}
              aria-hidden="true"
            >
              {getAgentDisplayParts(selectedAgent).baseName.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50"
                  data-testid="inbox-heading"
                >
                  Inbox <AgentDisplayName agent={selectedAgent} />
                </h2>
                {isReadOnly ? (
                  <span
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    data-testid="inbox-readonly-badge"
                  >
                    Mode Lihat Saja
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Antrean tugas yang ditugaskan, serah terima menunggu, dan
                keputusan persetujuan Owner. Menyegar otomatis setiap 5 detik.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              data-testid="inbox-unread-summary"
            >
              {unreadCount} Belum dibaca
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {items.length} Total
            </span>
          </div>
        </div>

        {isReadOnly && allAgents.length > 0 ? (
          <div
            className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800"
            role="navigation"
            aria-label="Pilih Inbox Agent"
            data-testid="inbox-agent-switcher"
          >
            {allAgents.map((agent) => {
              const isSelected = agent.id === selectedAgent.id;
              return (
                <Link
                  key={agent.id}
                  href={`/inbox?agent=${agent.slug}`}
                  data-testid={`inbox-agent-tab-${agent.slug}`}
                  aria-current={isSelected ? "page" : undefined}
                  className={`inline-flex min-h-9 items-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    isSelected
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: agent.brand_color }}
                    aria-hidden="true"
                  />
                  <AgentDisplayName
                    agent={agent}
                    platformClassName="font-normal opacity-75"
                  />
                </Link>
              );
            })}
          </div>
        ) : null}

        {/* Filter status ringkas */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              statusFilter === "all"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Semua ({items.length})
          </button>
          {INBOX_STATUS_OPTIONS.map((opt) => {
            const count = items.filter((i) => i.status === opt.value).length;
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          data-testid="inbox-error"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Penanda detail item terpilih dari sidebar Chat */}
      {selectedItem ? (
        <div
          data-testid="inbox-selected-detail"
          data-item-id={selectedItem.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
        >
          <span>
            Menampilkan detail item Inbox terpilih:{" "}
            <strong className="font-semibold text-slate-950 dark:text-slate-50">
              {selectedItem.source_type === "approval_decision"
                ? (selectedItem.approval?.title ?? "Keputusan persetujuan")
                : (selectedItem.task?.title ?? "Tugas proyek")}
            </strong>
          </span>
          <Link
            href="/inbox"
            data-testid="inbox-show-all-link"
            className="font-semibold text-slate-900 hover:underline dark:text-slate-100"
          >
            Lihat semua item
          </Link>
        </div>
      ) : null}

      {/* Daftar item antrean */}
      {visibleItems.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900"
          data-testid="inbox-empty-state"
        >
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {items.length === 0
              ? `Inbox ${formatAgentDisplayName(selectedAgent)} masih kosong.`
              : "Tidak ada item pada filter status ini."}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tugas yang ditugaskan, serah terima menunggu, dan keputusan
            persetujuan Owner akan muncul otomatis di sini.
          </p>
        </div>
      ) : (
        <ul className="space-y-3" data-testid="inbox-list">
          {visibleItems.map((item) => {
            const isHandoff = item.source_type === "handoff";
            const isApprovalDecision = item.source_type === "approval_decision";
            const isUnread = item.status === "unread";
            const approvalInfo = item.approval;
            const itemTitle = isApprovalDecision
              ? (approvalInfo?.title ?? "Keputusan Persetujuan")
              : (item.task?.title ?? "Tugas proyek");
            const projectName = item.project?.name ?? "Proyek";
            const itemHref = isApprovalDecision
              ? `/approvals?id=${encodeURIComponent(item.source_id)}`
              : item.project_id && item.task_id
                ? `/projects/${item.project_id}/tasks/${item.task_id}`
                : "/inbox";
            const boardHref = item.project_id
              ? `/projects/${item.project_id}/board`
              : "/projects";
            const fromAgent = item.handoff?.from_agent ?? null;
            const sourceBadgeClass = isHandoff
              ? "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300"
              : isApprovalDecision
                ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                : "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300";
            const sourceBadgeLabel = isHandoff
              ? "Serah Terima Menunggu"
              : isApprovalDecision
                ? "Keputusan Persetujuan"
                : "Tugas";

            return (
              <li
                key={item.id}
                data-testid="inbox-item"
                data-item-id={item.id}
                data-source-type={item.source_type}
                data-inbox-status={item.status}
                className={`rounded-2xl border bg-white p-4 shadow-xs transition-colors dark:bg-slate-900 ${
                  isUnread
                    ? "border-amber-300/80 bg-amber-50/20 dark:border-amber-700/70 dark:bg-amber-950/25"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isUnread ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                          aria-label="Belum dibaca"
                        />
                      ) : null}

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${sourceBadgeClass}`}
                        data-testid="inbox-item-source-badge"
                      >
                        {sourceBadgeLabel}
                      </span>

                      {isApprovalDecision && approvalInfo ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${APPROVAL_DECISION_BADGE[approvalInfo.decision]}`}
                          data-testid="inbox-item-approval-decision"
                        >
                          {APPROVAL_STATUS_LABELS[approvalInfo.decision]}
                        </span>
                      ) : null}

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${INBOX_STATUS_BADGE[item.status]}`}
                        data-testid="inbox-item-status-badge"
                      >
                        {inboxStatusLabel(item.status)}
                      </span>

                      <span className="text-[12px] text-slate-400 dark:text-slate-400">
                        {formatDateTimeWib(item.created_at)} WIB
                      </span>
                    </div>

                    <h3 className="mt-2 text-sm font-bold text-slate-950 dark:text-slate-50">
                      <Link
                        href={itemHref}
                        data-testid="inbox-item-link"
                        className="hover:text-slate-700 hover:underline dark:hover:text-slate-300"
                      >
                        {itemTitle}
                      </Link>
                    </h3>

                    {isApprovalDecision && approvalInfo ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Kategori: {approvalCategoryLabel(approvalInfo.category)}
                        </span>

                        {approvalInfo.decider ? (
                          <>
                            <span aria-hidden="true">/</span>
                            <span>
                              Diputuskan oleh {approvalInfo.decider.full_name}
                            </span>
                          </>
                        ) : null}

                        {item.project ? (
                          <>
                            <span aria-hidden="true">/</span>
                            <span
                              className="font-medium text-slate-700 dark:text-slate-300"
                              data-testid="inbox-item-project"
                            >
                              Proyek: {item.project.name}
                            </span>
                          </>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <span
                          className="font-medium text-slate-700 dark:text-slate-300"
                          data-testid="inbox-item-project"
                        >
                          Proyek: {projectName}
                        </span>

                        {!isHandoff && item.task ? (
                          <>
                            <span aria-hidden="true">/</span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              Papan: {boardStatusLabel(item.task.status)}
                            </span>
                          </>
                        ) : null}

                        {!isHandoff && item.task?.due_at ? (
                          <>
                            <span aria-hidden="true">/</span>
                            <span className="text-[12px] text-slate-500 dark:text-slate-400">
                              Tenggat: {formatDueDate(item.task.due_at)}
                            </span>
                          </>
                        ) : null}

                        {isHandoff && fromAgent ? (
                          <>
                            <span aria-hidden="true">/</span>
                            <span className="inline-flex items-center gap-1">
                              Dari:
                              <span
                                className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold"
                                style={{ "--agent-color": fromAgent.brand_color } as React.CSSProperties}
                                data-testid="inbox-item-handoff-sender"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: fromAgent.brand_color }}
                                  aria-hidden="true"
                                />
                                <AgentDisplayName
                                  agent={fromAgent}
                                  platformClassName="font-normal opacity-75"
                                />
                              </span>
                            </span>
                          </>
                        ) : null}
                      </div>
                    )}

                    {isHandoff && item.handoff?.note ? (
                      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                        Catatan: {item.handoff.note}
                      </p>
                    ) : null}

                    {isApprovalDecision && approvalInfo?.decision_note ? (
                      <p
                        data-testid="inbox-item-approval-note"
                        className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                      >
                        Catatan Owner: {approvalInfo.decision_note}
                      </p>
                    ) : null}
                  </div>

                  {/* Kontrol status (khusus Operator pemilik agent) + tautan cepat */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    {!isReadOnly ? (
                      <label className="flex w-full items-center gap-2 sm:w-auto">
                        <span className="sr-only">Status item Inbox</span>
                        <select
                          value={item.status}
                          disabled={updatingId === item.id}
                          onChange={(e) =>
                            handleStatusChange(
                              item.id,
                              e.target.value as InboxItemStatus
                            )
                          }
                          data-testid="inbox-status-select"
                          className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none disabled:opacity-50 sm:w-44 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-slate-400"
                        >
                          {INBOX_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    {isHandoff ? (
                      <Link
                        href={boardHref}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 px-3 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-300 dark:hover:bg-violet-900/60"
                      >
                        Buka Papan
                      </Link>
                    ) : null}

                    {isApprovalDecision ? (
                      <Link
                        href={itemHref}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                      >
                        Lihat Persetujuan
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
