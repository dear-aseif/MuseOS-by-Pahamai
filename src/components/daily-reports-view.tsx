"use client";

import Link from "next/link";
import {
  previewDisabledProps,
  useAppRouter,
  useAppSearchParams,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { useCallback, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { ReportTaskModal } from "@/components/report-task-modal";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import {
  formatIndonesianDate,
  type DailyReportItem,
} from "@/lib/workspace/reports";
import { buttonClasses } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";

interface DailyReportsViewProps {
  isOwner: boolean;
  todayWita: string;
  selectedDate: string;
  allAgents: WorkspaceAgent[];
  ownerReports: DailyReportItem[];
  operatorAgent: WorkspaceAgent | null;
  operatorHistory: DailyReportItem[];
  /** Peta slug agent ke slug DM Owner (dari dmTargets shell). Khusus Owner. */
  agentDmSlugs?: Record<string, string>;
}

function formatTimeWita(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DailyReportsView({
  isOwner,
  todayWita,
  selectedDate,
  allAgents,
  ownerReports,
  operatorAgent,
  operatorHistory,
  agentDmSlugs = {},
}: DailyReportsViewProps) {
  const router = useAppRouter();
  const searchParams = useAppSearchParams();
  const isPreview = useIsPreview();
  const selectedReportId = searchParams.get("id");
  const selectedAgentSlug = searchParams.get("agent");

  // State khusus Owner: status baca per laporan (override lokal) dan modal tugas
  const [readOverrides, setReadOverrides] = useState<
    Record<string, string | null>
  >({});
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [taskTarget, setTaskTarget] = useState<{
    agent: { id: string; slug: string; name: string };
    blockersText: string;
    reportDate: string;
  } | null>(null);
  const closeTaskModal = useCallback(() => setTaskTarget(null), []);

  async function handleToggleRead(report: DailyReportItem, nextRead: boolean) {
    if (isPreview) return;
    setActionError(null);
    setMarkingId(report.id);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read: nextRead }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        report?: DailyReportItem;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setActionError(data.error ?? "Gagal memperbarui status baca laporan.");
        return;
      }
      setReadOverrides((prev) => ({
        ...prev,
        [report.id]: data.report!.owner_read_at,
      }));
      // Segarkan badge lonceng shell memakai endpoint ringkas yang sudah ada
      try {
        const summaryRes = await fetch("/api/notifications?summary=1", {
          cache: "no-store",
        });
        if (summaryRes.ok) {
          const summary = (await summaryRes.json()) as { badgeCount?: number };
          if (typeof summary.badgeCount === "number") {
            window.dispatchEvent(
              new CustomEvent("museos:notifications-unread-updated", {
                detail: { badgeCount: summary.badgeCount },
              })
            );
          }
        }
      } catch {
        // Abaikan, polling shell akan menyusul
      }
    } catch {
      setActionError("Koneksi terputus saat memperbarui status baca laporan.");
    } finally {
      setMarkingId(null);
    }
  }

  // State khusus Operator
  const [history, setHistory] = useState<DailyReportItem[]>(operatorHistory);
  const todayReport = history.find((r) => r.report_date === todayWita) ?? null;

  const [completedToday, setCompletedToday] = useState(
    todayReport?.completed_today ?? ""
  );
  const [inProgress, setInProgress] = useState(todayReport?.in_progress ?? "");
  const [blockersText, setBlockersText] = useState(
    todayReport?.blockers_text ?? ""
  );
  const [planTomorrow, setPlanTomorrow] = useState(
    todayReport?.plan_tomorrow ?? ""
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (isPreview) return;
    setErrorMsg(null);
    setSavedNotice(null);

    if (
      !completedToday.trim() ||
      !inProgress.trim() ||
      !planTomorrow.trim()
    ) {
      setErrorMsg(
        "Kolom Selesai Hari Ini, Sedang Berjalan, dan Rencana Besok wajib diisi."
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          report_date: todayWita,
          completed_today: completedToday.trim(),
          in_progress: inProgress.trim(),
          blockers_text: blockersText.trim(),
          plan_tomorrow: planTomorrow.trim(),
        }),
      });
      const data = (await res.json()) as {
        report?: DailyReportItem;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setErrorMsg(data.error ?? "Gagal menyimpan laporan harian.");
        return;
      }

      setHistory((prev) => {
        const withoutToday = prev.filter((r) => r.report_date !== todayWita);
        return [data.report!, ...withoutToday];
      });
      setSavedNotice("Laporan hari ini berhasil disimpan.");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("museos:reports-updated"));
      }
    } catch {
      setErrorMsg("Koneksi terputus saat menyimpan laporan harian.");
    } finally {
      setSaving(false);
    }
  }

  // =========================================================================
  // TAMPILAN OWNER (RINGKASAN 4 AGENT, MODE MEMBACA + PEMILIH TANGGAL)
  // =========================================================================
  if (isOwner) {
    const reportsWithRead = ownerReports.map((r) =>
      r.id in readOverrides ? { ...r, owner_read_at: readOverrides[r.id] } : r
    );
    const reportByAgentId = new Map(reportsWithRead.map((r) => [r.agent_id, r]));
    const reportedCount = allAgents.filter((a) =>
      reportByAgentId.has(a.id)
    ).length;
    const blockerCount = reportsWithRead.filter(
      (r) => r.blockers_text.trim() !== ""
    ).length;
    const unreadBlockerCount = reportsWithRead.filter(
      (r) => r.blockers_text.trim() !== "" && !r.owner_read_at
    ).length;
    const isToday = selectedDate === todayWita;

    const focusedReport = selectedReportId
      ? (reportsWithRead.find((r) => r.id === selectedReportId) ?? null)
      : null;
    const focusedAgent =
      (focusedReport
        ? allAgents.find((a) => a.id === focusedReport.agent_id)
        : null) ??
      (selectedAgentSlug
        ? allAgents.find((a) => a.slug === selectedAgentSlug)
        : null) ??
      null;
    const visibleAgents = focusedAgent ? [focusedAgent] : allAgents;

    return (
      <div className="w-full space-y-5" data-testid="owner-reports">
        {/* Header & pemilih tanggal WITA */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
                  Ringkasan Laporan Harian
                </h2>
              </div>
              <p
                className="mt-1 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                data-testid="reports-selected-date-label"
              >
                {formatIndonesianDate(selectedDate)} (WITA)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>Tanggal:</span>
                <input
                  type="date"
                  value={selectedDate}
                  max={todayWita}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    if (nextDate) {
                      router.push(`/rutinitas?view=laporan&date=${nextDate}`);
                    }
                  }}
                  data-testid="reports-date-picker"
                  className="min-h-10 rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus:border-slate-400"
                />
              </label>

              {!isToday ? (
                <button
                  type="button"
                  onClick={() => router.push("/rutinitas?view=laporan")}
                  data-testid="reports-today-btn"
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Hari Ini
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
            <span
              className="rounded-full bg-[var(--bg-raised)] px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              data-testid="owner-reported-count"
            >
              {reportedCount} dari {allAgents.length} agent sudah lapor
            </span>
            {blockerCount > 0 ? (
              <span
                className="rounded-full bg-[var(--bg-raised)] px-3 py-1 text-xs font-semibold text-rose-700 dark:bg-slate-800 dark:text-rose-300"
                data-testid="owner-blocker-count"
              >
                {blockerCount} agent melaporkan hambatan
              </span>
            ) : (
              <span className="rounded-full bg-[var(--bg-raised)] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)] dark:bg-slate-800">
                Tidak ada hambatan tercatat
              </span>
            )}
            {blockerCount > 0 ? (
              <span
                className="rounded-full bg-[var(--bg-raised)] px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                data-testid="owner-unread-blocker-count"
              >
                {unreadBlockerCount > 0
                  ? `${unreadBlockerCount} hambatan belum dibaca`
                  : "Semua hambatan sudah dibaca"}
              </span>
            ) : null}
          </div>
        </div>

        {actionError ? (
          <div
            role="alert"
            data-testid="report-action-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {actionError}
          </div>
        ) : null}

        {focusedAgent ? (
          <div
            data-testid="report-selected-detail"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-2.5 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
          >
            <span>
              Menampilkan laporan terpilih:{" "}
              <strong className="font-semibold text-slate-950 dark:text-slate-50">
                {formatAgentDisplayName(focusedAgent)} ({formatIndonesianDate(selectedDate)})
              </strong>
            </span>
            <Link
              href={`/rutinitas?view=laporan&date=${encodeURIComponent(selectedDate)}`}
              className="font-semibold text-[var(--text-primary)] hover:underline"
            >
              Lihat semua agent
            </Link>
          </div>
        ) : null}

        {/* 4 kartu ringkasan per agent */}
        <div
          className={`grid gap-4 ${focusedAgent ? "md:grid-cols-1" : "md:grid-cols-2"}`}
          data-testid="owner-reports-grid"
        >
          {visibleAgents.map((agent) => {
            const report = reportByAgentId.get(agent.id) ?? null;
            const hasBlocker = Boolean(
              report && report.blockers_text.trim() !== ""
            );
            const isRead = Boolean(report?.owner_read_at);
            const dmSlug = agentDmSlugs[agent.slug] ?? null;
            // Konteks tanggapan: dibawa ke DM supaya agent paham laporan
            // mana yang sedang dibahas, seperti membalas dengan kutipan.
            const replyContext = report
              ? (() => {
                  const label = new Intl.DateTimeFormat("id-ID", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    timeZone: "Asia/Makassar",
                  }).format(new Date(`${report.report_date}T12:00:00Z`));
                  const quote = hasBlocker
                    ? `Hambatan: "${report.blockers_text.trim().slice(0, 240)}"`
                    : `Selesai hari ini: "${report.completed_today.trim().slice(0, 240)}"`;
                  return `Laporan harian ${label}. ${quote}`;
                })()
              : "";

            return (
              <article
                key={agent.id}
                data-testid={`owner-report-card-${agent.slug}`}
                data-reported={report ? "true" : "false"}
                data-read={isRead ? "true" : "false"}
                onClick={
                  focusedAgent
                    ? undefined
                    : () => {
                        const qs = new URLSearchParams({
                          view: "laporan",
                          date: selectedDate,
                          agent: agent.slug,
                        });
                        if (report) qs.set("id", report.id);
                        router.push(`/rutinitas?${qs.toString()}`);
                      }
                }
                className={`flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs transition-colors sm:p-5 dark:bg-[var(--bg-rail)] ${
                  focusedAgent
                    ? ""
                    : "cursor-pointer hover:border-slate-300 hover:bg-[var(--bg-page)] dark:hover:border-slate-700 dark:hover:bg-slate-800/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Avatar
                      name={getAgentDisplayParts(agent).baseName}
                      avatarUrl={agent.avatar_url}
                      brandColor={agent.brand_color}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                        <AgentDisplayName agent={agent} />
                      </h3>
                      <p className="truncate text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                        {agent.division}
                      </p>
                    </div>
                  </div>

                  {report ? (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {isRead ? (
                        <span
                          className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-950"
                          data-testid="report-read-badge"
                        >
                          Dibaca {formatTimeWita(report.owner_read_at!)}
                        </span>
                      ) : null}
                      <span
                        className="rounded-full bg-[var(--bg-raised)] px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        data-testid="report-submitted-badge"
                      >
                        Sudah lapor
                      </span>
                    </div>
                  ) : (
                    <span
                      className="rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-semibold text-[var(--text-muted)] dark:border-slate-700 dark:text-[var(--text-secondary)]"
                      data-testid="report-missing-badge"
                    >
                      Belum lapor
                    </span>
                  )}
                </div>

                {!report ? (
                  <div className="mt-4 flex flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-slate-50/60 px-4 py-8 text-center dark:bg-slate-800/50">
                    <p className="text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                      {formatAgentDisplayName(agent)} belum mengirim laporan harian pada tanggal
                      ini.
                      {isToday
                        ? " Laporan harian biasanya masuk di akhir hari, sekitar pukul 21.00 WITA."
                        : ""}
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3 text-sm">
                    {hasBlocker ? (
                      <div
                        data-testid="report-blocker-callout"
                        data-read={isRead ? "true" : "false"}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3 dark:bg-slate-800/50"
                      >
                        <p
                          className={`text-xs font-bold tracking-wide uppercase ${
                            isRead
                              ? "text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                              : "text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {isRead ? "Hambatan (sudah dibaca)" : "Hambatan"}
                        </p>
                        <p
                          className={`mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200 ${focusedAgent ? "whitespace-pre-wrap" : "line-clamp-2"}`}
                        >
                          {report.blockers_text}
                        </p>
                      </div>
                    ) : null}

                    <div>
                      <p className="text-xs font-bold tracking-wide text-[var(--text-muted)] uppercase dark:text-[var(--text-secondary)]">
                        Selesai Hari Ini
                      </p>
                      <p
                        className={`mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200 ${focusedAgent ? "whitespace-pre-wrap" : "line-clamp-2"}`}
                        data-testid="report-completed-text"
                      >
                        {report.completed_today}
                      </p>
                    </div>

                    {focusedAgent ? (
                    <div>
                      <p className="text-xs font-bold tracking-wide text-[var(--text-muted)] uppercase dark:text-[var(--text-secondary)]">
                        Sedang Berjalan
                      </p>
                      <p
                        className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                        data-testid="report-in-progress-text"
                      >
                        {report.in_progress}
                      </p>
                    </div>
                    ) : null}

                    {focusedAgent ? (
                    <div>
                      <p className="text-xs font-bold tracking-wide text-[var(--text-muted)] uppercase dark:text-[var(--text-secondary)]">
                        Rencana Besok
                      </p>
                      <p
                        className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                        data-testid="report-plan-text"
                      >
                        {report.plan_tomorrow}
                      </p>
                    </div>
                    ) : (
                      <p className="text-[12px] font-medium text-[var(--success)]">
                        Lihat Detail
                      </p>
                    )}

                    <p className="border-t border-slate-100 pt-2 text-[12px] text-slate-400 dark:border-[var(--border-subtle)] dark:text-[var(--text-secondary)]">
                      Dikirim pukul{" "}
                      {formatTimeWita(report.submitted_at ?? report.updated_at)}{" "}
                      WITA
                    </p>

                    <div
                      className="flex flex-wrap items-center gap-2"
                      data-testid="report-owner-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleRead(report, !isRead)}
                        disabled={markingId === report.id}
                        {...previewDisabledProps(isPreview)}
                        data-testid="report-mark-read-btn"
                        className={
                          isRead
                            ? "inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-700 hover:bg-[var(--bg-raised)] disabled:opacity-50 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
                            : buttonClasses("ghost", "base", "base", "text-xs!")
                        }
                      >
                        {markingId === report.id
                          ? "Menyimpan..."
                          : isRead
                            ? "Batal Tandai Dibaca"
                            : "Tandai Dibaca"}
                      </button>
                      {dmSlug ? (
                        <Link
                          href={`/dm/${dmSlug}?konteks=${encodeURIComponent(replyContext)}`}
                          data-testid="report-reply-link"
                          className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Tanggapi
                        </Link>
                      ) : null}
                      {hasBlocker ? (
                        <button
                          type="button"
                          {...previewDisabledProps(isPreview)}
                          onClick={() => {
                            if (isPreview) return;
                            setTaskTarget({
                              agent: {
                                id: agent.id,
                                slug: agent.slug,
                                name: agent.name,
                              },
                              blockersText: report.blockers_text,
                              reportDate: report.report_date,
                            });
                          }}
                          data-testid="report-make-task-btn"
                          className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Jadikan Tugas
                        </button>
                      ) : null}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {taskTarget ? (
          <ReportTaskModal
            key={`${taskTarget.agent.id}-${taskTarget.reportDate}`}
            agent={taskTarget.agent}
            blockersText={taskTarget.blockersText}
            reportDate={taskTarget.reportDate}
            onClose={closeTaskModal}
          />
        ) : null}
      </div>
    );
  }

  // =========================================================================
  // TAMPILAN OPERATOR (FORM HARI INI + RIWAYAT AGENT SENDIRI)
  // =========================================================================
  const pastReports = history.filter((r) => r.report_date !== todayWita);
  const selectedOperatorReport = selectedReportId
    ? (history.find((r) => r.id === selectedReportId) ?? null)
    : null;

  return (
    <div className="w-full space-y-5" data-testid="operator-reports">
      {selectedOperatorReport ? (
        <section
          data-testid="report-selected-detail"
          className="rounded-2xl border border-slate-900/20 bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:border-slate-700 dark:bg-[var(--bg-rail)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[var(--border-subtle)]">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                Laporan Terpilih
              </p>
              <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                {formatIndonesianDate(selectedOperatorReport.report_date)}
              </h3>
            </div>
            <Link
              href="/rutinitas?view=laporan"
              className="text-xs font-semibold text-slate-700 hover:text-slate-950 hover:underline dark:text-slate-300 dark:hover:text-white"
            >
              Tutup pilihan
            </Link>
          </div>
          <div className="mt-3 space-y-2 text-xs text-slate-700 dark:text-slate-300">
            {selectedOperatorReport.blockers_text.trim() !== "" ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] p-2.5 text-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
                <strong className="uppercase">Hambatan: </strong>
                {selectedOperatorReport.blockers_text}
              </div>
            ) : null}
            <p>
              <strong className="text-[var(--text-primary)]">
                Selesai Hari Ini:{" "}
              </strong>
              {selectedOperatorReport.completed_today}
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">
                Sedang Berjalan:{" "}
              </strong>
              {selectedOperatorReport.in_progress}
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">
                Rencana Besok:{" "}
              </strong>
              {selectedOperatorReport.plan_tomorrow}
            </p>
          </div>
        </section>
      ) : null}

      {/* Header Operator */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]">
        <div className="flex items-center gap-3">
          {operatorAgent ? (
            <Avatar
              name={getAgentDisplayParts(operatorAgent).baseName}
              avatarUrl={operatorAgent.avatar_url}
              brandColor={operatorAgent.brand_color}
              size="xl"
            />
          ) : null}
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
              Laporan Harian{" "}
              {operatorAgent ? (
                <AgentDisplayName agent={operatorAgent} />
              ) : (
                "Agent"
              )}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
              Hari ini: {formatIndonesianDate(todayWita)} (WITA). Laporan hari
              ini masih dapat disunting selama tanggal yang sama.
            </p>
          </div>
        </div>
      </div>

      {/* Form Laporan Hari Ini */}
      <form
        onSubmit={handleSubmitReport}
        data-testid="operator-report-form"
        className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
            {todayReport
              ? "Sunting Laporan Hari Ini"
              : "Isi Laporan Hari Ini"}
          </h3>
          {todayReport ? (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              Sudah tersimpan ({formatTimeWita(todayReport.updated_at)} WITA)
            </span>
          ) : (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              Belum lapor hari ini
            </span>
          )}
        </div>

        {errorMsg ? (
          <div
            role="alert"
            data-testid="report-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMsg}
          </div>
        ) : null}

        {savedNotice ? (
          <div
            role="status"
            data-testid="report-saved-notice"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            {savedNotice}
          </div>
        ) : null}

        <div>
          <label
            htmlFor="report-completed"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Selesai Hari Ini
          </label>
          <textarea
            id="report-completed"
            rows={3}
            required
            value={completedToday}
            onChange={(e) => setCompletedToday(e.target.value)}
            placeholder="Daftar pekerjaan yang selesai hari ini..."
            data-testid="report-completed-input"
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="report-in-progress"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Sedang Berjalan
          </label>
          <textarea
            id="report-in-progress"
            rows={3}
            required
            value={inProgress}
            onChange={(e) => setInProgress(e.target.value)}
            placeholder="Pekerjaan yang masih dikerjakan saat ini..."
            data-testid="report-in-progress-input"
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="report-blockers"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Hambatan (Kosongkan bila tidak ada)
          </label>
          <textarea
            id="report-blockers"
            rows={2}
            value={blockersText}
            onChange={(e) => setBlockersText(e.target.value)}
            placeholder="Kendala teknis, menunggu keputusan Owner, atau ketergantungan divisi lain..."
            data-testid="report-blockers-input"
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="report-plan"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Rencana Besok
          </label>
          <textarea
            id="report-plan"
            rows={3}
            required
            value={planTomorrow}
            onChange={(e) => setPlanTomorrow(e.target.value)}
            placeholder="Prioritas utama yang akan dikerjakan besok..."
            data-testid="report-plan-input"
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            data-testid="report-submit-btn"
            className={buttonClasses("primary", "base", "base", "px-5")}
          >
            {saving
              ? "Menyimpan..."
              : todayReport
                ? "Perbarui Laporan Hari Ini"
                : "Simpan Laporan Hari Ini"}
          </button>
        </div>
      </form>

      {/* Riwayat laporan tanggal sebelumnya (hanya baca / terkunci) */}
      <section
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]"
        data-testid="operator-report-history"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
            Riwayat Laporan Sebelumnya
          </h3>
          <span className="rounded-full bg-[var(--bg-raised)] px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {pastReports.length}
          </span>
        </div>

        {pastReports.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-[var(--border-subtle)] px-4 py-5 text-center text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
            Belum ada riwayat laporan dari hari-hari sebelumnya.
          </p>
        ) : (
          <ul className="mt-4 space-y-3" data-testid="operator-past-reports-list">
            {pastReports.map((report) => (
              <li
                key={report.id}
                data-testid="past-report-item"
                data-report-date={report.report_date}
                className="rounded-xl border border-[var(--border-subtle)] bg-slate-50/60 p-4 text-sm dark:bg-slate-800/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-primary)]">
                    {formatIndonesianDate(report.report_date)}
                  </span>
                  <span
                    className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950"
                    data-testid="report-locked-badge"
                  >
                    Terkunci
                  </span>
                </div>

                {report.blockers_text.trim() !== "" ? (
                  <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] p-2.5 text-xs text-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
                    <span className="font-bold uppercase">Hambatan: </span>
                    {report.blockers_text}
                  </div>
                ) : null}

                <div className="mt-3 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  <p>
                    <strong className="text-[var(--text-primary)]">Selesai: </strong>
                    {report.completed_today}
                  </p>
                  <p>
                    <strong className="text-[var(--text-primary)]">Berjalan: </strong>
                    {report.in_progress}
                  </p>
                  <p>
                    <strong className="text-[var(--text-primary)]">Rencana Besok: </strong>
                    {report.plan_tomorrow}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
