"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { DashboardProgressWaffle } from "@/components/dashboard-progress-waffle";
import { GettingStartedCard } from "@/components/getting-started-card";
import { openQuickCreateProjectDialog } from "@/components/quick-create-project-dialog";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import type {
  DashboardActiveProject,
  DashboardOfflineAgent,
  DashboardTaskStatusCounts,
  OwnerDashboardData,
} from "@/lib/workspace/dashboard";
import type { DashboardTodayMovements } from "@/lib/workspace/progress-waffle";
import { useLanguage } from "@/components/language-provider";
import {
  previewDisabledProps,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import type { Locale, MessageKey } from "@/lib/i18n";

type Translate = (
  key: MessageKey,
  params?: Record<string, string | number>
) => string;

function intlLocale(locale: Locale): string {
  return locale === "en" ? "en-GB" : "id-ID";
}

function formatDashboardDate(isoDate: string, locale: Locale): string {
  try {
    const date = new Date(`${isoDate}T12:00:00+08:00`);
    return new Intl.DateTimeFormat(intlLocale(locale), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Makassar",
    }).format(date);
  } catch {
    return isoDate;
  }
}

interface OwnerDashboardProps {
  initialData: OwnerDashboardData;
  fontClassName?: string;
}

const DASHBOARD_REFRESH_MS = 30_000;
const DORMANT_PROJECT_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;

function formatDateTimeWita(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), {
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

function formatDueDate(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatTimeWita(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function activityOutcomeLabel(actionKind: string, t: Translate): { label: string; className: string } {
  if (
    actionKind === "task_completed" ||
    actionKind === "approval:approved" ||
    actionKind === "handoff_accepted"
  ) {
    return { label: t("dashboard.outcomeDone"), className: "text-[var(--success)]" };
  }
  if (actionKind.startsWith("approval:")) {
    return { label: t("dashboard.outcomeDecision"), className: "text-[var(--warning)]" };
  }
  if (
    actionKind === "task_deleted" ||
    actionKind === "task_archived" ||
    actionKind === "project_archived"
  ) {
    return { label: t("dashboard.outcomeBlocker"), className: "text-[var(--warning)]" };
  }
  return { label: t("dashboard.outcomeMoving"), className: "text-[var(--text-muted)]" };
}

function healthStatusLabel(
  status: "working" | "standby" | "disconnected",
  t: Translate
): string {
  if (status === "working") return t("dashboard.healthWorking");
  if (status === "standby") return t("dashboard.healthStandby");
  return t("dashboard.healthDisconnected");
}

function formatOfflineAgentDescription(
  agent: DashboardOfflineAgent,
  t: Translate
): string {
  const displayName = formatAgentDisplayName({
    name: agent.agentName,
    slug: agent.agentSlug,
    platform: agent.agentPlatform,
  });
  if (agent.latestSignalWita) {
    return t("dashboard.offlineLastSignal", {
      name: displayName,
      time: agent.latestSignalWita,
    });
  }
  if (agent.reason === "token") {
    return t("dashboard.offlineToken", { name: displayName });
  }
  return t("dashboard.offlineNoSignal", { name: displayName });
}

function ProjectRailItem({ proj }: { proj: DashboardActiveProject }) {
  const { t } = useLanguage();
  const total = proj.task_counts.total;
  const done = proj.task_counts.done;
  const inProgress = proj.task_counts.in_progress;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <li
      data-testid="dashboard-active-project-item"
      data-project-code={proj.code}
      className="py-[12px] first:pt-0 last:pb-0"
    >
      <div className="flex items-baseline justify-between gap-[8px]">
        <Link
          href={`/projects/${proj.id}/board`}
          className="min-w-0 truncate text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF] hover:underline lg:text-[13px] lg:text-slate-700 dark:text-[#CCCCCC] lg:hover:text-[var(--text-primary)] dark:text-[#FFFFFF]"
          data-testid="dashboard-active-project-name"
        >
          {proj.name}
        </Link>
        <span className="shrink-0 text-[12px] font-normal text-[var(--text-muted)]">
          {proj.code}
        </span>
      </div>

      <div className="mt-[8px]">
        <div className="flex items-center justify-between gap-[8px] text-[12px] font-normal text-[var(--text-muted)]">
          <span
            data-testid="dashboard-active-project-progress-label"
            className="text-slate-700 dark:text-[#CCCCCC] lg:text-[var(--text-muted)] dark:text-[var(--text-muted)]"
          >
            {t("dashboard.projectDoneCount", { done, total, percent })}
          </span>
          {inProgress > 0 ? (
            <span data-testid="dashboard-active-project-in-progress">
              {t("dashboard.projectInProgress", { count: inProgress })}
            </span>
          ) : null}
        </div>
        <div
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("dashboard.projectProgressAria", { name: proj.name, done, total })}
          data-testid="dashboard-project-progress-track"
          className="mt-[6px] h-[6px] w-full overflow-hidden rounded-[3px] bg-slate-200 dark:bg-[#1C1C1F]"
        >
          <div
            data-testid="dashboard-project-progress-fill"
            className="h-full rounded-[3px] bg-[var(--success)] transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {proj.next_task_title ? (
        <p
          data-testid="dashboard-active-project-next-task"
          className="mt-[6px] truncate text-[12px] font-normal text-[var(--text-muted)]"
        >
          {t("dashboard.projectNext", { title: proj.next_task_title })}
        </p>
      ) : total > 0 && done === total ? (
        <p className="mt-[6px] text-[12px] font-normal text-[var(--success)]">
          {t("dashboard.projectAllDone")}
        </p>
      ) : (
        <p className="mt-[6px] text-[12px] font-normal text-[var(--text-muted)]">
          {t("dashboard.projectNoTask")}
        </p>
      )}

      <div className="mt-[8px] flex flex-wrap items-center justify-between gap-[8px] text-[12px] font-normal text-[var(--text-muted)]">
        <span
          data-testid="dashboard-active-project-lead"
          className="min-w-0 truncate"
        >
          {t("dashboard.projectLead", {
            name: proj.lead_agent ? formatAgentDisplayName(proj.lead_agent) : "Owner",
          })}
        </span>
        <div className="flex shrink-0 items-center gap-[10px]">
          <Link
            href={`/projects/${proj.id}/board`}
            className="text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
          >
            {t("dashboard.board")}
          </Link>
          {proj.channel_slug ? (
            <Link
              href={`/channels/${proj.channel_slug}`}
              className="text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
            >
              {t("dashboard.channel")}
            </Link>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function OwnerDashboard({
  initialData,
  fontClassName = "",
}: OwnerDashboardProps) {
  const { locale, t } = useLanguage();
  const isPreview = useIsPreview();
  const [data, setData] = useState<OwnerDashboardData>(initialData);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [dormantExpanded, setDormantExpanded] = useState(false);

  const syncShellCounts = useCallback((fresh: OwnerDashboardData) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("museos:approvals-pending-updated", {
        detail: { pendingCount: fresh.pendingApprovalsCount },
      })
    );
    window.dispatchEvent(
      new CustomEvent("museos:notifications-unread-updated", {
        detail: {
          unreadCount: fresh.attention.unread_notifications,
          badgeCount: fresh.attention.bell_badge_total,
        },
      })
    );
  }, []);

  const refreshDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) return;
      const fresh = (await res.json()) as OwnerDashboardData;
      if (!Array.isArray(fresh.agentStatuses)) return;
      setData(fresh);
      syncShellCounts(fresh);
    } catch {
      // Abaikan kegagalan jaringan sementara pada penyegaran otomatis
    }
  }, [syncShellCounts]);

  // Auto-refresh setiap 30 detik (menjaga batas CPU Worker / error 1102)
  useEffect(() => {
    if (isPreview) return;
    let active = true;

    async function pollDashboard() {
      if (!active) return;
      if (typeof document !== "undefined" && document.hidden) return;
      await refreshDashboard();
    }

    const interval = setInterval(pollDashboard, DASHBOARD_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [refreshDashboard, isPreview]);

  async function handleInlineDecision(
    approvalId: string,
    decision: "approved" | "rejected"
  ) {
    if (isPreview) return;
    setDecidingId(approvalId);
    setDecisionError(null);
    try {
      const res = await fetch(`/api/approvals/${approvalId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setDecisionError(body.error ?? t("dashboard.decisionSaveError"));
        return;
      }
      await refreshDashboard();
    } catch {
      setDecisionError(t("dashboard.decisionNetworkError"));
    } finally {
      setDecidingId(null);
    }
  }

  const { movingProjects, dormantProjects } = useMemo(() => {
    const referenceMs = Date.parse(data.generatedAt);
    const nowMs = Number.isNaN(referenceMs) ? 0 : referenceMs;
    const moving: DashboardActiveProject[] = [];
    const dormant: DashboardActiveProject[] = [];

    for (const proj of data.active_projects ?? []) {
      const actMs = Date.parse(proj.last_activity_at);
      if (
        nowMs > 0 &&
        !Number.isNaN(actMs) &&
        nowMs - actMs > DORMANT_PROJECT_THRESHOLD_MS
      ) {
        dormant.push(proj);
      } else {
        moving.push(proj);
      }
    }

    return { movingProjects: moving, dormantProjects: dormant };
  }, [data.active_projects, data.generatedAt]);

  const attention = data.attention;
  const visibleActivities = data.recentActivities.slice(0, 5);
  const dailyReports = data.dailyReportsSummary ?? {
    dateWita: data.todayWita,
    totalActiveAgents: data.agentStatuses.length,
    reportedCount: data.agentStatuses.filter((a) => a.hasReportedToday).length,
    missingCount: data.agentStatuses.filter((a) => !a.hasReportedToday).length,
    blockersCount: data.reportBlockers.length,
    reportedAgents: [],
    missingAgents: data.agentStatuses
      .filter((a) => !a.hasReportedToday)
      .map((a) => ({
        id: a.agent.id,
        slug: a.agent.slug,
        name: a.agent.name,
        division: a.agent.division,
        brand_color: a.agent.brand_color,
      })),
  };

  // Ringkasan 4 KPI dari data dashboard yang sudah tersedia (tanpa query baru)
  const totalAgentsCount = data.agentStatuses.length;
  const workingAgentsCount = data.agentStatuses.filter(
    (item) => item.healthDisplayStatus === "working"
  ).length;
  const standbyAgentsCount = data.agentStatuses.filter(
    (item) => item.healthDisplayStatus === "standby"
  ).length;
  const disconnectedAgentsCount = data.agentStatuses.filter(
    (item) => item.healthDisplayStatus === "disconnected"
  ).length;
  const activeProjectsCount = (data.active_projects ?? []).length;
  const inProgressTasksCount = (data.active_projects ?? []).reduce(
    (sum, proj) => sum + proj.task_counts.in_progress,
    0
  );

  const agentStatusText = useMemo(() => {
    if (totalAgentsCount === 0) return t("dashboard.noActiveAgents");
    if (disconnectedAgentsCount === 0 && standbyAgentsCount === 0) {
      return t("dashboard.allAgentsWorking");
    }
    const parts: string[] = [];
    if (workingAgentsCount > 0) parts.push(t("dashboard.agentsWorkingCount", { count: workingAgentsCount }));
    if (standbyAgentsCount > 0) parts.push(t("dashboard.agentsStandbyCount", { count: standbyAgentsCount }));
    if (disconnectedAgentsCount > 0)
      parts.push(t("dashboard.agentsDisconnectedCount", { count: disconnectedAgentsCount }));
    return parts.join(", ");
  }, [
    disconnectedAgentsCount,
    standbyAgentsCount,
    t,
    totalAgentsCount,
    workingAgentsCount,
  ]);

  const tasksStatusText =
    data.overdueTasks.length > 0
      ? t("dashboard.tasksOverdue", { count: data.overdueTasks.length })
      : (data.progress?.completedToday ?? 0) > 0
        ? ((data.progress?.completedToday ?? 0) - (data.progress?.completedYesterday ?? 0)) > 0
          ? t("dashboard.tasksDoneUp", { count: data.progress?.completedToday ?? 0 })
          : ((data.progress?.completedToday ?? 0) - (data.progress?.completedYesterday ?? 0)) < 0
            ? t("dashboard.tasksDoneDown", { count: data.progress?.completedToday ?? 0, yesterday: data.progress?.completedYesterday ?? 0 })
            : t("dashboard.tasksDoneSame", { count: data.progress?.completedToday ?? 0 })
        : activeProjectsCount > 0
          ? t("dashboard.tasksInProjects", { count: activeProjectsCount })
          : t("dashboard.tasksFirstHint");

  const reportsStatusText =
    dailyReports.totalActiveAgents === 0
      ? t("dashboard.reportsRegisterFirst")
      : dailyReports.missingCount === 0
        ? t("dashboard.reportsAllIn")
        : dailyReports.reportedCount === 0
          ? t("dashboard.reportsDue")
          : t("dashboard.reportsRemaining", { count: dailyReports.missingCount });

  const reportPercent =
    dailyReports.totalActiveAgents > 0
      ? Math.round(
          (dailyReports.reportedCount / dailyReports.totalActiveAgents) * 100
        )
      : 0;

  const progress = data.progress ?? {
    completedToday: 0,
    completedYesterday: 0,
    movedToday: 0,
    reportsYesterday: 0,
    isZeroState: false,
  };
  const isZeroState = progress.isZeroState;
  const nextDecision =
    data.pendingApprovals.length > 0
      ? [...data.pendingApprovals].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        )[0]
      : null;
  const remainingDecisions = Math.max(0, data.pendingApprovalsCount - 1);

  const taskStatusCounts: DashboardTaskStatusCounts = useMemo(() => {
    if (data.progress?.taskStatusCounts) {
      return data.progress.taskStatusCounts;
    }
    const projects = data.active_projects ?? [];
    const done = projects.reduce((sum, proj) => sum + proj.task_counts.done, 0);
    const totalFromProjects = projects.reduce(
      (sum, proj) => sum + proj.task_counts.total,
      0
    );
    const activeWorkFromProjects = projects.reduce(
      (sum, proj) => sum + proj.task_counts.in_progress,
      0
    );
    const overdue = data.overdueTasks.length;
    const overdueActiveWork = data.overdueTasks.filter(
      (task) => task.status === "in_progress" || task.status === "in_review"
    ).length;
    const overdueTodo = Math.max(0, overdue - overdueActiveWork);
    const inProgress = Math.max(0, activeWorkFromProjects - overdueActiveWork);
    const todo = Math.max(
      0,
      totalFromProjects - done - activeWorkFromProjects - overdueTodo
    );
    const total = done + inProgress + todo + overdue;
    return {
      done,
      in_progress: inProgress,
      in_review: 0,
      todo,
      overdue,
      total,
    };
  }, [data.active_projects, data.overdueTasks, data.progress?.taskStatusCounts]);

  const todayMovements: DashboardTodayMovements = useMemo(() => {
    const decisionsFromProgress = data.progress?.decisionsToday;
    let decisionsToday =
      typeof decisionsFromProgress === "number" ? decisionsFromProgress : 0;

    if (typeof decisionsFromProgress !== "number") {
      decisionsToday = data.recentActivities
        .filter((act) => {
          if (
            act.actionKind !== "approval:approved" &&
            act.actionKind !== "approval:rejected" &&
            act.actionKind !== "approval:revision_requested"
          ) {
            return false;
          }
          try {
            const actDateWita = new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Makassar",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(new Date(act.createdAt));
            return actDateWita === data.todayWita;
          } catch {
            return false;
          }
        })
        .reduce((sum, act) => sum + Math.max(1, act.count), 0);
    }

    return {
      completedToday: progress.completedToday,
      movedToday: progress.movedToday,
      decisionsToday,
      reportsToday: dailyReports.reportedCount,
    };
  }, [
    dailyReports.reportedCount,
    data.progress?.decisionsToday,
    data.recentActivities,
    data.todayWita,
    progress.completedToday,
    progress.movedToday,
  ]);

  const hasAttention =
    attention.needs_attention_total > 0 ||
    data.reportBlockers.length > 0 ||
    data.overdueTasks.length > 0 ||
    data.offlineAgents.length > 0;

  return (
    <div className="-mx-3 -mt-3 -mb-16 min-h-[calc(100vh-3rem)] bg-[var(--bg-page)] pb-14 sm:-mx-5 sm:-mt-4 lg:-mx-6 lg:-mb-5 lg:pb-0">
      <div
        data-testid="owner-dashboard"
        className={`${fontClassName} bg-[var(--bg-page)] px-[16px] pt-[20px] pb-[24px] font-normal text-slate-700 dark:text-[#CCCCCC] lg:px-[32px] lg:pt-[28px] lg:pb-[28px]`}
      >
        {/* 1. Header */}
        <header
          data-testid="dashboard-header"
          className="mb-[14px] flex flex-col gap-[4px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-[8px] lg:mb-[20px]"
        >
          <div className="flex flex-col gap-[4px] sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-[12px] sm:gap-y-[4px]">
            <h2
              data-testid="dashboard-page-title"
              className="text-[20px] font-normal leading-tight text-[var(--text-primary)] dark:text-[#FFFFFF]"
            >
              {t("dashboard.title")}
            </h2>
            <p
              data-testid="dashboard-page-date"
              className="text-[12px] font-normal text-[var(--text-muted)]"
            >
              {formatDashboardDate(data.todayWita, locale)} (WITA)
            </p>
          </div>

        </header>

        {/* Strip {t("dashboard.progressToday")}: ringkasan monospace & piksel data rapat */}
        <section
          aria-label={t("dashboard.progressToday")}
          data-testid="dashboard-progress-strip"
          className="mb-[12px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] px-[14px] py-[9px] sm:px-[16px] sm:py-[10px] lg:mb-[16px] lg:px-[20px] lg:py-[11px]"
        >
          <DashboardProgressWaffle
            counts={taskStatusCounts}
            movements={todayMovements}
            title={t("dashboard.progressToday")}
            zeroMessage={isZeroState ? t("dashboard.stripZero") : undefined}
          />
        </section>

        {/* 2. Baris 4 KPI (mobile 2x2 jarak 12px; desktop 4 sejajar jarak 16px) */}
        <section
          aria-label={t("dashboard.kpiAria")}
          data-testid="dashboard-kpi-row"
          className="grid grid-cols-2 gap-[12px] lg:grid-cols-4 lg:gap-[16px]"
        >
          <Link
            href="/approvals"
            data-testid="dashboard-kpi-approvals"
            className="flex flex-col gap-[4px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] transition-colors hover:border-slate-300 hover:bg-[var(--bg-page)] dark:hover:border-[#3A3A3C] dark:hover:bg-[#1C1C1F] lg:gap-[10px] lg:p-[20px]"
          >
            <p className="text-[10px] font-normal uppercase tracking-[0.8px] text-slate-400 dark:text-[#737373] lg:text-[11px]">
              {t("dashboard.kpiDecisions")}
            </p>
            <p className="text-[32px] font-normal leading-none tabular-nums text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-[40px]">
              {data.pendingApprovalsCount}
            </p>
            <p
              className={`text-[12px] font-normal ${
                data.pendingApprovalsCount > 0
                  ? "text-[var(--warning)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {data.pendingApprovalsCount > 0
                ? t("dashboard.kpiDecisionsWaiting")
                : t("dashboard.kpiDecisionsClear")}
            </p>
          </Link>

          <Link
            href="/agents"
            data-testid="dashboard-kpi-agents"
            className="flex flex-col gap-[4px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] transition-colors hover:border-slate-300 hover:bg-[var(--bg-page)] dark:hover:border-[#3A3A3C] dark:hover:bg-[#1C1C1F] lg:gap-[10px] lg:p-[20px]"
          >
            <p className="text-[10px] font-normal uppercase tracking-[0.8px] text-slate-400 dark:text-[#737373] lg:text-[11px]">
              {t("dashboard.kpiAgents")}
            </p>
            <p className="text-[32px] font-normal leading-none tabular-nums text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-[40px]">
              {workingAgentsCount + standbyAgentsCount}/{totalAgentsCount}
            </p>
            <p className="text-[12px] font-normal text-[var(--text-muted)]">
              {agentStatusText}
            </p>
          </Link>

          <Link
            href={data.overdueTasks.length > 0 ? "/notifications?tab=tugas&filter=overdue" : "/notifications?tab=tugas&filter=running"}
            data-testid="dashboard-kpi-tasks"
            className="flex flex-col gap-[4px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] transition-colors hover:border-slate-300 hover:bg-[var(--bg-page)] dark:hover:border-[#3A3A3C] dark:hover:bg-[#1C1C1F] lg:gap-[10px] lg:p-[20px]"
          >
            <p className="text-[10px] font-normal uppercase tracking-[0.8px] text-slate-400 dark:text-[#737373] lg:text-[11px]">
              {t("dashboard.kpiTasks")}
            </p>
            <p className="text-[32px] font-normal leading-none tabular-nums text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-[40px]">
              {inProgressTasksCount}
            </p>
            <p
              className={`text-[12px] font-normal ${
                data.overdueTasks.length > 0 ? "text-[var(--warning)]" : "text-[var(--text-muted)]"
              }`}
            >
              {tasksStatusText}
            </p>
          </Link>

          <Link
            href="/rutinitas?view=laporan"
            data-testid="dashboard-kpi-reports"
            className="flex flex-col gap-[4px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] transition-colors hover:border-slate-300 hover:bg-[var(--bg-page)] dark:hover:border-[#3A3A3C] dark:hover:bg-[#1C1C1F] lg:gap-[10px] lg:p-[20px]"
          >
            <p className="text-[10px] font-normal uppercase tracking-[0.8px] text-slate-400 dark:text-[#737373] lg:text-[11px]">
              {t("dashboard.kpiReports")}
            </p>
            <p className="text-[32px] font-normal leading-none tabular-nums text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-[40px]">
              {dailyReports.reportedCount}/{dailyReports.totalActiveAgents}
            </p>
            <p
              className={`text-[12px] font-normal ${
                dailyReports.missingCount > 0
                  ? "text-[var(--warning)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {reportsStatusText}
            </p>
          </Link>
        </section>

        {/* Kartu Panduan "Mulai di MuseOS" (hanya tampil bila belum semua langkah beres) */}
        {isZeroState ? (
          <section
            aria-label={t("dashboard.zeroAria")}
            data-testid="dashboard-zero-state"
            className="mt-[14px] rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:mt-[16px] lg:p-[20px]"
          >
            <h3 className="text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]">
              {t("dashboard.zeroTitle")}
            </h3>
            <ol className="mt-[12px] space-y-[10px]">
              {[
                {
                  done: data.getting_started.has_connected_agent,
                  title: t("dashboard.zeroStepAgent"),
                  href: "/agents",
                  label: t("dashboard.openAgents"),
                },
                {
                  done: data.getting_started.has_project,
                  title: t("dashboard.zeroStepProject"),
                  href: "/projects",
                  label: t("dashboard.openProjects"),
                },
                {
                  done: data.getting_started.has_task,
                  title: t("dashboard.zeroStepTask"),
                  href: "/projects",
                  label: t("dashboard.openBoard"),
                },
              ].map((step, idx) => (
                <li
                  key={step.title}
                  data-testid={`dashboard-zero-step-${idx + 1}`}
                  className="flex items-center justify-between gap-[12px]"
                >
                  <span
                    className={`text-[13px] font-normal ${step.done ? "text-[var(--text-muted)] line-through" : "text-[var(--text-primary)] dark:text-[#FFFFFF]"}`}
                  >
                    {idx + 1}. {step.title}
                  </span>
                  {step.done ? (
                    <span className="text-[12px] font-normal text-[var(--success)]">
                      {t("dashboard.done")}
                    </span>
                  ) : (
                    <Link
                      href={step.href}
                      className="shrink-0 text-[12px] font-normal text-[var(--text-muted)] hover:underline"
                    >
                      {step.label}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
            <div
              role="progressbar"
              aria-valuenow={
                [
                  data.getting_started.has_connected_agent,
                  data.getting_started.has_project,
                  data.getting_started.has_task,
                ].filter(Boolean).length
              }
              aria-valuemin={0}
              aria-valuemax={3}
              aria-label={t("dashboard.zeroProgressAria")}
              className="mt-[14px] h-[6px] w-full overflow-hidden rounded-[3px] bg-slate-200 dark:bg-[#1C1C1F]"
            >
              <div
                className="h-full rounded-[3px] bg-[var(--success)] transition-all"
                style={{
                  width: `${([data.getting_started.has_connected_agent, data.getting_started.has_project, data.getting_started.has_task].filter(Boolean).length / 3) * 100}%`,
                }}
              />
            </div>
            <div
              data-testid="dashboard-zero-example"
              className="mt-[14px] rounded-[12px] border border-dashed border-[var(--border-subtle)] dark:border-[#333333] p-[14px]"
            >
              <p className="text-[11px] font-normal uppercase tracking-[0.8px] text-[var(--text-muted)]">
                {t("dashboard.example")}
              </p>
              <p className="mt-[4px] text-[13px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]">
                {t("dashboard.exampleProject")}
              </p>
              <p className="mt-[2px] text-[12px] font-normal text-[var(--text-muted)]">
                {t("dashboard.exampleBody")}
              </p>
            </div>
          </section>
        ) : data.getting_started && !data.getting_started.all_done ? (
          <div className="mt-[14px] lg:mt-[16px]">
            <GettingStartedCard
              gettingStarted={data.getting_started}
              firstProjectId={data.active_projects?.[0]?.id ?? null}
            />
          </div>
        ) : null}

        {/* 3. Konten utama: mobile 1 kolom urutan prioritas tindakan (jarak 14px); desktop 2 kolom + rail kanan 320px (jarak 16px) */}
        <div
          data-testid="dashboard-content-grid"
          className="mt-[14px] grid grid-cols-1 gap-[14px] lg:mt-[16px] lg:grid-cols-[minmax(0,1fr)_320px] lg:items-stretch lg:gap-[16px]"
        >
          {/* Kolom kiri desktop: Perlu Keputusanmu, {t("dashboard.dailyReportsSummary")}, {t("dashboard.recentActivity")} */}
          <div
            data-testid="dashboard-main-column"
            className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-[16px]"
          >
            {/* 3a. Perlu Keputusanmu */}
            <section
              id="dashboard-approvals-section"
              aria-labelledby="dashboard-approvals-heading"
              data-testid="dashboard-approvals-section"
              className="order-1 min-w-0 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:px-[20px] lg:py-[16px]"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-[10px] gap-y-[8px] lg:gap-[12px]">
                <div className="flex min-w-0 items-baseline gap-x-[10px]">
                  <h3
                    id="dashboard-approvals-heading"
                    className="whitespace-nowrap text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
                  >
                    {t("dashboard.nextDecision")}
                  </h3>
                  <span
                    data-testid="dashboard-pending-approvals-count"
                    className={`text-[12px] font-normal tabular-nums ${
                      data.pendingApprovalsCount > 0
                        ? "text-[var(--warning)]"
                        : "hidden text-[var(--text-muted)] lg:inline"
                    }`}
                  >
                    {data.pendingApprovalsCount}
                  </span>
                </div>
                {data.pendingApprovals.length === 0 ? (
                  <p
                    className="order-3 w-full text-[13px] font-normal text-[var(--text-muted)] lg:text-[12px]"
                    data-testid="dashboard-approvals-empty"
                  >
                    {t("dashboard.approvalsEmpty")}
                  </p>
                ) : null}
                <Link
                  href="/approvals"
                  className="order-2 shrink-0 text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
                >
                  {t("dashboard.allApprovals")}
                </Link>
              </div>

            {decisionError ? (
              <p
                role="alert"
                className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-slate-700 dark:text-[#CCCCCC]"
              >
                {decisionError}
              </p>
            ) : null}

            {data.pendingApprovals.length > 0 ? (
              <ul
                className="mt-[12px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F]"
                data-testid="dashboard-approvals-list"
              >
                {(nextDecision ? [nextDecision] : []).map((app) => {
                  const isBusy = decidingId === app.id;
                  return (
                    <li
                      key={app.id}
                      data-testid="dashboard-pending-approval-item"
                      data-approval-id={app.id}
                      className="py-[12px] last:pb-0"
                    >
                      <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-[12px] font-normal text-[var(--text-muted)]">
                        {app.agent ? (
                          <span>{formatAgentDisplayName(app.agent)}</span>
                        ) : null}
                        <span>{t(`approval.category.${app.category}` as MessageKey)}</span>
                        {app.projectName ? (
                          <span className="truncate">{app.projectName}</span>
                        ) : null}
                        <span className="sm:ml-auto">
                          {formatDateTimeWita(app.createdAt, locale)} WITA
                        </span>
                      </div>

                      <Link
                        href={`/approvals?id=${encodeURIComponent(app.id)}`}
                        className="mt-[4px] block text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC] hover:text-[var(--text-primary)] dark:text-[#FFFFFF] hover:underline"
                      >
                        {app.title}
                      </Link>

                      {app.description ? (
                        <p className="mt-[2px] line-clamp-1 text-[12px] font-normal text-[var(--text-muted)]">
                          {app.description}
                        </p>
                      ) : null}

                      <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
                        <button
                          type="button"
                          disabled={isBusy}
                          {...previewDisabledProps(isPreview)}
                          onClick={() =>
                            handleInlineDecision(app.id, "approved")
                          }
                          data-testid={`dashboard-approval-approve-${app.id}`}
                          className="inline-flex min-h-[30px] items-center rounded-[8px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] px-[12px] text-[12px] font-normal text-slate-700 dark:text-[#CCCCCC] transition-opacity hover:opacity-80 disabled:opacity-50"
                        >
                          {isBusy ? t("dashboard.saving") : t("dashboard.approve")}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          {...previewDisabledProps(isPreview)}
                          onClick={() =>
                            handleInlineDecision(app.id, "rejected")
                          }
                          data-testid={`dashboard-approval-reject-${app.id}`}
                          className="inline-flex min-h-[30px] items-center rounded-[8px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] px-[12px] text-[12px] font-normal text-[var(--text-muted)] transition-opacity hover:text-slate-700 dark:text-[#CCCCCC] disabled:opacity-50"
                        >
                          {t("dashboard.reject")}
                        </button>
                        <Link
                          href={`/approvals?id=${encodeURIComponent(app.id)}`}
                          className="ml-auto text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
                        >
                          {t("dashboard.reviewDetail")}
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {remainingDecisions > 0 ? (
              <p
                data-testid="dashboard-decisions-remaining"
                className="mt-[10px] text-[12px] font-normal text-[var(--text-muted)]"
              >
                {t("dashboard.decisionsRemaining", { count: remainingDecisions })}
              </p>
            ) : null}
          </section>

          {/* 3b. Ringkasan Laporan Harian (tanpa avatar, tanpa duplikasi hambatan) */}
          <section
            aria-labelledby="dashboard-daily-reports-heading"
            className="order-3 min-w-0 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:p-[20px]"
            data-testid="dashboard-daily-reports-section"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[4px] lg:items-start lg:gap-[12px]">
              <div className="contents lg:block">
                <div className="contents lg:flex lg:flex-wrap lg:items-baseline lg:gap-x-[10px] lg:gap-y-[2px]">
                  <h3
                    id="dashboard-daily-reports-heading"
                    className="order-1 text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
                  >
                    {t("dashboard.dailyReportsSummary")}
                  </h3>
                </div>
                <p className="mt-[4px] hidden text-[12px] font-normal text-[var(--text-muted)] lg:block">
                  {t("dashboard.todayDate", { date: formatDashboardDate(dailyReports.dateWita, locale) })}
                </p>
              </div>
              <Link
                href="/rutinitas?view=laporan"
                data-testid="dashboard-daily-reports-full-link"
                className="order-2 shrink-0 text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline lg:order-none"
              >
                {t("dashboard.fullReports")}
              </Link>
            </div>

            <div
              role="progressbar"
              aria-valuenow={reportPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("dashboard.reportsProgressAria", { done: dailyReports.reportedCount, total: dailyReports.totalActiveAgents })}
              data-testid="dashboard-daily-reports-progress-track"
              className="mt-[8px] h-[6px] w-full overflow-hidden rounded-[3px] bg-slate-200 dark:bg-[#1C1C1F] lg:hidden"
            >
              <div
                data-testid="dashboard-daily-reports-progress-fill"
                className="h-full rounded-[3px] bg-[var(--success)] transition-all"
                style={{ width: `${reportPercent}%` }}
              />
            </div>

            {dailyReports.missingAgents.length > 0 ? (
              <div
                data-testid="dashboard-daily-reports-missing"
                className="mt-[10px] flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px] text-[13px] font-normal lg:mt-[12px] lg:border-t lg:border-[var(--border-subtle)] dark:border-[#1C1C1F] lg:pt-[12px] lg:text-[12px]"
              >
                <span
                  data-testid="dashboard-daily-reports-missing-badge"
                  className="text-[var(--warning)]"
                >
                  {t("dashboard.notReported", { count: dailyReports.missingCount })}
                </span>
                <span
                  data-testid="dashboard-daily-reports-missing-names"
                  className="text-slate-700 dark:text-[#CCCCCC] lg:text-[var(--text-muted)] dark:text-[var(--text-muted)]"
                >
                  {dailyReports.missingAgents
                    .map((agent) => formatAgentDisplayName(agent))
                    .join(", ")}
                </span>
              </div>
            ) : dailyReports.totalActiveAgents > 0 ? (
              <p
                data-testid="dashboard-daily-reports-all-reported"
                className="mt-[10px] text-[12px] font-normal text-[var(--text-muted)] lg:mt-[12px] lg:border-t lg:border-[var(--border-subtle)] dark:border-[#1C1C1F] lg:pt-[12px]"
              >
                {t("dashboard.allReported")}
              </p>
            ) : null}

            {dailyReports.reportedAgents.length === 0 ? (
              <p
                data-testid="dashboard-daily-reports-empty"
                className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-[var(--text-muted)]"
              >
                {t("dashboard.reportsEmpty")}
              </p>
            ) : (
              <ul
                data-testid="dashboard-daily-reports-list"
                className="mt-[12px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F]"
              >
                {dailyReports.reportedAgents.map((item) => (
                  <li
                    key={item.reportId}
                    data-testid={`dashboard-daily-report-item-${item.agent.slug}`}
                  >
                    <Link
                      href={`/rutinitas?view=laporan&date=${encodeURIComponent(dailyReports.dateWita)}&agent=${encodeURIComponent(item.agent.slug)}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-[8px] gap-y-[2px] py-[10px] transition-opacity hover:opacity-80 sm:flex sm:flex-row sm:items-baseline sm:gap-[12px]"
                    >
                      <span
                        data-testid={`dashboard-daily-report-name-${item.agent.slug}`}
                        className="col-start-1 row-start-1 min-w-0 truncate text-[13px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF] sm:w-[168px] sm:shrink-0 sm:text-slate-700 dark:text-[#CCCCCC]"
                      >
                        <AgentDisplayName agent={item.agent} />
                      </span>

                      <p
                        data-testid={`dashboard-daily-report-summary-${item.agent.slug}`}
                        className="col-span-2 row-start-2 min-w-0 break-words text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC] sm:flex-1 sm:truncate"
                      >
                        {item.oneLineSummary}
                      </p>

                      <time
                        dateTime={item.updatedAt}
                        className="col-start-2 row-start-1 shrink-0 whitespace-nowrap text-[12px] font-normal text-[var(--text-muted)]"
                      >
                        {formatTimeWita(item.updatedAt, locale)} WITA
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3c. Aktivitas Terbaru (padding vertikal 10px, dipisah divider, bukan kartu per baris) */}
          <section
            aria-labelledby="dashboard-activity-heading"
            className="order-6 min-w-0 lg:flex-1 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:p-[20px]"
            data-testid="dashboard-activity-section"
          >
            <div className="flex items-center justify-between gap-[12px]">
              <div className="flex items-baseline gap-[8px]">
                <h3
                  id="dashboard-activity-heading"
                  className="text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
                >
                  {t("dashboard.recentActivity")}
                </h3>
                <span className="hidden text-[12px] font-normal tabular-nums text-[var(--text-muted)] lg:inline">
                  {visibleActivities.length}
                </span>
              </div>
              <Link
                href="/notifications"
                data-testid="dashboard-activity-all-link"
                className="shrink-0 text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
              >
                {t("dashboard.seeAll")}
                <span className="hidden lg:inline">{t("dashboard.seeAllInActivity")}</span>
              </Link>
            </div>

            {visibleActivities.length === 0 ? (
              <p
                className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-[var(--text-muted)]"
                data-testid="dashboard-activity-empty"
              >
                {t("dashboard.activityEmpty")}
              </p>
            ) : (
              <ol
                className="mt-[12px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F]"
                data-testid="dashboard-activity-list"
              >
                {visibleActivities.map((act) => (
                  <li
                    key={act.id}
                    data-testid="dashboard-activity-item"
                    data-activity-source={act.source}
                    data-activity-count={act.count}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-[8px] gap-y-[2px] py-[10px] sm:flex sm:items-baseline sm:justify-between sm:gap-[12px]"
                  >
                    <div className="contents sm:block sm:min-w-0 sm:flex-1">
                      <div className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-baseline gap-x-[6px] gap-y-[2px] sm:gap-x-[8px]">
                        <span
                          data-testid="dashboard-activity-outcome"
                          className={`shrink-0 text-[12px] font-normal ${activityOutcomeLabel(act.actionKind, t).className}`}
                        >
                          {activityOutcomeLabel(act.actionKind, t).label}
                        </span>
                        <span
                          data-testid="dashboard-activity-actor"
                          className="truncate text-[12px] font-normal text-[var(--text-muted)] sm:text-[13px] sm:text-slate-700 dark:text-[#CCCCCC]"
                        >
                          {act.actorName}
                        </span>
                        {act.actorIsOwner ? (
                          <span className="text-[12px] font-normal text-[var(--text-muted)]">
                            Owner
                          </span>
                        ) : null}
                        <Link
                          href={act.href}
                          className="min-w-0 truncate text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
                        >
                          {act.contextLabel}
                        </Link>
                      </div>
                      <p
                        data-testid="dashboard-activity-summary"
                        className="col-span-2 row-start-2 min-w-0 break-words text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC] sm:mt-[2px]"
                      >
                        {act.summary}
                      </p>
                    </div>

                    <time
                      dateTime={act.createdAt}
                      className="col-start-2 row-start-1 shrink-0 whitespace-nowrap text-[12px] font-normal text-[var(--text-muted)]"
                    >
                      {formatDateTimeWita(act.createdAt, locale)} WITA
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* 4. Rail kanan desktop (320px): Butuh Perhatian (termasuk Hambatan sekali), {t("dashboard.agentStatus")}, {t("dashboard.activeProjects")} */}
        <aside
          aria-label={t("dashboard.rightRailAria")}
          data-testid="dashboard-right-rail"
          className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-[16px]"
        >
          {/* 4a. Butuh Perhatian (satu-satunya tempat hambatan tampil di dashboard) */}
          <section
            aria-labelledby="needs-attention-heading"
            data-testid="needs-attention-card"
            className="order-2 min-w-0 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:p-[20px]"
          >
            <div className="flex items-baseline justify-between gap-[8px]">
              <div className="flex flex-1 items-baseline justify-between gap-[8px] lg:flex-none lg:justify-start">
                <h3
                  id="needs-attention-heading"
                  className="text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
                >
                  {t("dashboard.needsAttention")}{attention.unread_notifications > 0 ? ` (${attention.unread_notifications})` : ""}
                </h3>
              </div>
              <Link
                href="/notifications"
                data-testid="needs-attention-see-all"
                className="shrink-0 text-[12px] font-medium text-[var(--success)] hover:underline"
              >
                {t("dashboard.seeAll")}
              </Link>
            </div>

            {!hasAttention ? (
              <p
                data-testid="needs-attention-clear"
                className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-[var(--text-muted)]"
              >
                {t("dashboard.attentionClear")}
              </p>
            ) : (
              <div className="mt-[12px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F]">
                {/* Hambatan laporan hari ini: judul, deskripsi, tautan Buka laporan (#10B981), titik merah 8px (#EF4444) */}
                {data.reportBlockers.slice(0, 3).map((rb) => (
                  <Link
                    key={rb.reportId}
                    href={`/rutinitas?view=laporan&date=${encodeURIComponent(data.todayWita)}&agent=${encodeURIComponent(rb.agent.slug)}`}
                    data-testid="dashboard-report-blocker-item"
                    data-agent-slug={rb.agent.slug}
                    className="flex items-start gap-[10px] py-[10px] transition-opacity last:pb-0 hover:opacity-80"
                  >
                    <span
                      aria-hidden="true"
                      data-testid="dashboard-blocker-dot"
                      className="mt-[5px] h-[8px] w-[8px] shrink-0 rounded-full bg-[#EF4444]"
                    />
                    <div
                      data-testid="dashboard-blocker-body"
                      className="flex min-w-0 flex-1 flex-col gap-[4px] lg:block"
                    >
                      <p
                        data-testid="dashboard-blocker-title"
                        className="text-[13px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-slate-700 dark:text-[#CCCCCC]"
                      >
                        {t("dashboard.blockerOf", {
                          name: formatAgentDisplayName(rb.agent),
                        })}
                      </p>
                      <p
                        data-testid="dashboard-blocker-desc"
                        className="line-clamp-2 min-w-0 break-words text-[12px] font-normal text-slate-700 dark:text-[#CCCCCC] lg:mt-[2px] lg:text-[var(--text-muted)] dark:text-[var(--text-muted)]"
                      >
                        {rb.blockersText}
                      </p>
                      <span
                        data-testid={`dashboard-blocker-open-report-${rb.agent.slug}`}
                        className="inline-block self-start text-[12px] font-normal text-[var(--success)] lg:mt-[6px]"
                      >
                        {t("dashboard.openReport")}
                      </span>
                    </div>
                  </Link>
                ))}

                {/* Tugas lewat tenggat */}
                {data.overdueTasks.slice(0, Math.max(0, 3 - data.reportBlockers.length)).map((ot) => (
                  <div
                    key={ot.taskId}
                    data-testid="dashboard-overdue-task-item"
                    className="py-[10px] last:pb-0"
                  >
                    <Link
                      href={`/projects/${ot.projectId}/tasks/${ot.taskId}?from=dashboard`}
                      className="flex items-center gap-[8px] text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC] hover:text-[var(--text-primary)] dark:text-[#FFFFFF] hover:underline"
                    >
                      <span aria-hidden="true" className="h-[8px] w-[8px] shrink-0 rounded-full bg-[#EF4444]" />
                      <span className="min-w-0 truncate">{ot.title}</span>
                    </Link>
                    <p className="mt-[2px] text-[12px] font-normal text-[var(--text-muted)]">
                      {ot.projectName}
                      {ot.agent ? `, ${formatAgentDisplayName(ot.agent)}` : ""}
                    </p>
                    <p className="mt-[2px] text-[12px] font-normal text-[var(--text-muted)]">
                      {t("dashboard.due", { date: formatDueDate(ot.dueAt, locale) })}
                    </p>
                  </div>
                ))}

                {/* Agent tidak terhubung */}
                {data.offlineAgents.length > 0 ? (
                  <div
                    data-testid="attention-chip-agents"
                    className="divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F]"
                  >
                    {data.offlineAgents.map((agent) => (
                      <div
                        key={agent.agentId}
                        className="py-[10px] last:pb-0"
                      >
                        <Link
                          href={`/agents/${agent.agentSlug}`}
                          data-testid={`attention-offline-agent-${agent.agentSlug}`}
                          className="flex items-baseline justify-between gap-[8px] transition-opacity hover:opacity-80"
                        >
                          <span className="min-w-0 truncate text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC]">
                            {formatOfflineAgentDescription(agent, t)}
                          </span>
                          <span className="shrink-0 text-[12px] font-normal text-[var(--text-muted)]">
                            {t("dashboard.check")}
                          </span>
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : attention.offline_agents > 0 ? (
                  <div className="py-[10px] last:pb-0">
                    <Link
                      href="/agents"
                      data-testid="attention-chip-agents"
                      className="flex items-baseline justify-between gap-[8px] transition-opacity hover:opacity-80"
                    >
                      <span className="text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC]">
                        {t("dashboard.agentDisconnected")}
                      </span>
                      <span className="text-[12px] font-normal tabular-nums text-[var(--text-muted)]">
                        {attention.offline_agents}
                      </span>
                    </Link>
                  </div>
                ) : null}

                {/* Error 24 jam terakhir */}
                {attention.recent_errors_24h > 0 ? (
                  <div className="py-[10px] last:pb-0">
                    <Link
                      href="/status#status-error"
                      data-testid="attention-chip-errors"
                      className="flex items-baseline justify-between gap-[8px] transition-opacity hover:opacity-80"
                    >
                      <span className="text-[13px] font-normal text-slate-700 dark:text-[#CCCCCC]">
                        {t("dashboard.errors24h")}
                      </span>
                      <span className="text-[12px] font-normal tabular-nums text-[var(--warning)]">
                        {attention.recent_errors_24h}
                      </span>
                    </Link>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* 4b. Status Agent (tanpa avatar, tanpa dot status, padding vertikal 10px, dipisah divider) */}
          <section
            aria-labelledby="dashboard-agents-heading"
            data-testid="dashboard-agents-section"
            className="order-4 min-w-0 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:p-[20px]"
          >
            <div className="flex items-baseline justify-between gap-[8px]">
              <h3
                id="dashboard-agents-heading"
                className="text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
              >
                {t("dashboard.agentStatus")}
              </h3>
              <Link
                href="/agents"
                className="text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
              >
                {t("dashboard.manageAgents")}
              </Link>
            </div>

            {data.agentStatuses.length === 0 ? (
              <p className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-[var(--text-muted)]">
                {t("dashboard.noAgentsYet")}
              </p>
            ) : (
              <ul
                className="mt-[12px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F]"
                data-testid="dashboard-agent-grid"
              >
                {data.agentStatuses.map((item) => {
                  const statusLabel = healthStatusLabel(
                    item.healthDisplayStatus,
                    t
                  );
                  const lastSeenLabel = item.latestSignalWita
                    ? `${item.latestSignalWita} WITA`
                    : t("dashboard.notActiveYet");
                  const rowTitle = t("dashboard.agentRowTitle", {
                    name: formatAgentDisplayName(item.agent),
                    division: item.agent.division,
                    status: statusLabel,
                    tasks: item.activeTasksCount,
                    inbox: item.unreadInboxCount,
                    lastSeen: lastSeenLabel,
                  });

                  return (
                    <li
                      key={item.agent.id}
                      data-testid={`dashboard-agent-card-${item.agent.slug}`}
                    >
                      <Link
                        href={`/agents/${item.agent.slug}`}
                        title={rowTitle}
                        className="flex items-baseline justify-between gap-[8px] py-[10px] transition-opacity hover:opacity-80"
                      >
                        <span className="min-w-0">
                          <span
                            data-testid={`dashboard-agent-name-${item.agent.slug}`}
                            className="block truncate text-[13px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF] lg:text-slate-700 dark:text-[#CCCCCC]"
                          >
                            <AgentDisplayName agent={item.agent} />
                          </span>
                          <span
                            data-testid={`dashboard-agent-live-${item.agent.slug}`}
                            className="block truncate text-[12px] font-normal text-[var(--text-muted)]"
                          >
                            {item.currentTaskTitle
                              ? t("dashboard.agentWorkingOn", { title: item.currentTaskTitle })
                              : item.lastReportedAt
                                ? t("dashboard.agentLastReported", { time: formatTimeWita(item.lastReportedAt, locale) })
                                : item.latestSignalWita
                                  ? t("dashboard.agentStandbySignal", { time: item.latestSignalWita })
                                  : t("dashboard.agentStandbyFirstReport")}
                          </span>
                        </span>

                        <span className="shrink-0 whitespace-nowrap text-[12px] font-normal text-[var(--text-muted)]">
                          <span data-testid="dashboard-agent-active-tasks">
                            {item.activeTasksCount}
                          </span>{" "}
                          <span
                            data-testid={`dashboard-agent-sep-mobile-${item.agent.slug}`}
                            className="after:content-['_·_'] lg:after:content-none"
                          >
                            {t("dashboard.tasksWord")}
                          </span>
                          <span
                            data-testid={`dashboard-agent-sep-desktop-${item.agent.slug}`}
                            className="hidden lg:inline"
                          >
                            ,{" "}
                          </span>
                          <span
                            data-testid={`dashboard-agent-health-${item.agent.slug}`}
                          >
                            {statusLabel}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 4c. Proyek Aktif (mobile selebar layar sesudah Status Agent; desktop di rail kanan) */}
          <section
            aria-labelledby="dashboard-active-projects-heading"
            className="order-5 min-w-0 rounded-[16px] border border-[var(--border-subtle)] dark:border-[#262628] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)] p-[16px] lg:p-[20px]"
            data-testid="dashboard-active-projects-section"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-[8px]">
              <div className="flex items-baseline gap-[8px]">
                <h3
                  id="dashboard-active-projects-heading"
                  className="text-[14px] font-normal text-[var(--text-primary)] dark:text-[#FFFFFF]"
                >
                  {t("dashboard.activeProjects")}
                </h3>
                <span
                  className="hidden text-[12px] font-normal tabular-nums text-[var(--text-muted)] lg:inline"
                  data-testid="dashboard-active-projects-count"
                >
                  {activeProjectsCount}
                </span>
              </div>
              <div className="flex items-center gap-[10px]">
                <button
                  type="button"
                  {...previewDisabledProps(isPreview)}
                  onClick={() => {
                    if (isPreview) return;
                    openQuickCreateProjectDialog();
                  }}
                  data-testid="dashboard-project-quick-create-btn"
                  className="hidden text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline lg:inline"
                >
                  {t("dashboard.newProject")}
                </button>
                <Link
                  href="/projects"
                  className="text-[12px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] hover:underline"
                >
                  {t("dashboard.manage")}
                </Link>
              </div>
            </div>

            {activeProjectsCount === 0 ? (
              <p
                className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px] text-[12px] font-normal text-[var(--text-muted)]"
                data-testid="dashboard-active-projects-empty"
              >
                {t("dashboard.noProjectsYet")}
              </p>
            ) : (
              <div className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px]">
                {movingProjects.length > 0 ? (
                  <ul
                    className="divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F]"
                    data-testid="dashboard-active-projects-list"
                  >
                    {movingProjects.map((proj) => (
                      <ProjectRailItem key={proj.id} proj={proj} />
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] font-normal text-[var(--text-muted)]">
                    {t("dashboard.noMovingProjects")}
                  </p>
                )}

                {dormantProjects.length > 0 ? (
                  <div className="mt-[12px] border-t border-[var(--border-subtle)] dark:border-[#1C1C1F] pt-[12px]">
                    <button
                      type="button"
                      onClick={() => setDormantExpanded((prev) => !prev)}
                      aria-expanded={dormantExpanded}
                      data-testid="dashboard-dormant-projects-toggle"
                      className="inline-flex items-center gap-[6px] text-[13px] font-normal text-[var(--text-muted)] hover:text-slate-700 dark:text-[#CCCCCC] lg:text-[12px]"
                    >
                      <svg
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        className={`h-[14px] w-[14px] transition-transform ${
                          dormantExpanded ? "rotate-0" : "-rotate-90"
                        }`}
                        aria-hidden="true"
                      >
                        <path
                          fillRule="evenodd"
                          d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span>
                        {t("dashboard.dormantProjects", { count: dormantProjects.length })}
                      </span>
                    </button>

                    {dormantExpanded ? (
                      <ul
                        className="mt-[10px] divide-y divide-[var(--border-subtle)] dark:divide-[#1C1C1F]"
                        data-testid="dashboard-dormant-projects-list"
                      >
                        {dormantProjects.map((proj) => (
                          <ProjectRailItem key={proj.id} proj={proj} />
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </aside>
      </div>
      </div>
    </div>
  );
}
