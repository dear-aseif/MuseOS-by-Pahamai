"use client";

import { useState } from "react";
import Link from "next/link";
import {
  previewDisabledProps,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import type {
  MarkAllNotificationsReadResult,
  MarkAllNotificationsScope,
  NotificationsData,
  UrgentNotificationItem,
} from "@/lib/workspace/notifications";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { TaskStatusChip } from "@/components/ui/status-chip";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import {
  FilteredTaskList,
  TaskTabs,
  type TaskFilter,
} from "@/components/filtered-task-list";
import type { TaskFilterData } from "@/lib/workspace/task-filters";

interface NotificationsCenterProps {
  initialData: NotificationsData;
  initialFilter?: TaskFilter;
  taskData: TaskFilterData;
}

function formatWitaDateTime(iso: string): string {
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso))} WITA`;
  } catch {
    return iso;
  }
}

export function NotificationsCenter({
  initialData,
  initialFilter,
  taskData,
}: NotificationsCenterProps) {
  const isPreview = useIsPreview();
  const [notifications, setNotifications] = useState<UrgentNotificationItem[]>(
    initialData.notifications
  );
  const [taskCompletions, setTaskCompletions] = useState<UrgentNotificationItem[]>(
    initialData.taskCompletions
  );
  const [unreadCount, setUnreadCount] = useState<number>(initialData.unreadCount);
  const [unreadCompletionsCount, setUnreadCompletionsCount] = useState<number>(
    typeof initialData.unreadCompletionsCount === "number"
      ? initialData.unreadCompletionsCount
      : initialData.taskCompletions.filter((c) => !c.is_read).length
  );
  const [markingAllScope, setMarkingAllScope] =
    useState<MarkAllNotificationsScope | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [taskFilter, setTaskFilterState] = useState<TaskFilter>(
    initialFilter ?? "all"
  );
  const [prevInitialFilter, setPrevInitialFilter] = useState(initialFilter);
  if (initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    if (initialFilter) setTaskFilterState(initialFilter);
  }

  function setTaskFilter(filter: TaskFilter) {
    setTaskFilterState(filter);
    if (!isPreview && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("tab");
      if (filter === "all") url.searchParams.delete("filter");
      else url.searchParams.set("filter", filter);
      window.history.replaceState(null, "", url.toString());
    }
  }

  const pendingApprovalsCount = initialData.pendingApprovalsCount;
  const unreadItems = [...notifications, ...taskCompletions]
    .filter((item) => !item.is_read)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const isBusy = markingAllScope !== null;

  const tabCounts: Partial<Record<TaskFilter, number>> = {
    all: taskData.counts.all,
    unread: unreadItems.length,
    todo: taskData.counts.todo,
    running: taskData.counts.running,
    review: taskData.counts.review,
    done: taskData.counts.done,
  };

  async function handleMarkAllRead(scope: MarkAllNotificationsScope) {
    if (isBusy || isPreview) return;
    setMarkingAllScope(scope);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      const body = (await res.json()) as Partial<MarkAllNotificationsReadResult> & {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(
          body.error ?? "Gagal menandai semua pemberitahuan sebagai terbaca."
        );
        return;
      }

      const readAt = body.readAt ?? new Date().toISOString();
      if (scope === "all") {
        setNotifications((prev) =>
          prev.map((item) =>
            item.is_read ? item : { ...item, is_read: true, read_at: readAt }
          )
        );
      }
      setTaskCompletions((prev) =>
        prev.map((item) =>
          item.is_read ? item : { ...item, is_read: true, read_at: readAt }
        )
      );
      const nextUnreadCount =
        typeof body.unreadCount === "number"
          ? body.unreadCount
          : scope === "all"
            ? 0
            : Math.max(0, unreadCount - unreadCompletionsCount);
      const nextUnreadCompletionsCount =
        typeof body.unreadCompletionsCount === "number"
          ? body.unreadCompletionsCount
          : 0;

      setUnreadCount(nextUnreadCount);
      setUnreadCompletionsCount(nextUnreadCompletionsCount);

      const markedCount = typeof body.markedCount === "number" ? body.markedCount : 0;
      if (scope === "task_completed") {
        setStatusMsg(
          markedCount > 0
            ? `${markedCount} pemberitahuan tugas selesai ditandai terbaca.`
            : "Semua pemberitahuan tugas selesai sudah terbaca."
        );
      } else {
        setStatusMsg(
          markedCount > 0
            ? `${markedCount} pemberitahuan ditandai terbaca.`
            : "Semua pemberitahuan sudah terbaca."
        );
      }

      if (typeof window !== "undefined") {
        const nextBadgeCount =
          typeof body.badgeCount === "number"
            ? body.badgeCount
            : nextUnreadCount + pendingApprovalsCount;
        window.dispatchEvent(
          new CustomEvent("museos:notifications-unread-updated", {
            detail: {
              unreadCount: nextUnreadCount,
              badgeCount: nextBadgeCount,
              attention: body.attention,
            },
          })
        );
      }
    } catch {
      setErrorMsg("Gangguan jaringan saat menandai semua pemberitahuan terbaca.");
    } finally {
      setMarkingAllScope(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6" data-testid="tasks-center">
      <PageHeader
        testId="tasks-page-header"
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
            <path d="M9 6h11M9 12h11M9 18h11" />
            <path d="M4 6h.01M4 12h.01M4 18h.01" />
          </svg>
        }
        title="Pusat Tugas"
        description="Saringan tugas lintas proyek dan pemberitahuan tugas yang belum dibaca. Klik baris untuk membuka detail atau papan proyeknya."
        rightSlot={
          unreadCount > 0 ? (
            <button
              type="button"
              disabled={isBusy}
              {...previewDisabledProps(isPreview)}
              onClick={() => handleMarkAllRead("all")}
              data-testid="mark-all-notifications-read"
              title={isPreview ? undefined : "Tandai semua terbaca"}
              className={
                isPreview
                  ? "inline-flex h-9 min-w-40 whitespace-nowrap items-center justify-center overflow-hidden rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
                  : "group relative inline-flex h-9 min-w-40 whitespace-nowrap items-center justify-center overflow-hidden rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-slate-900 hover:text-white disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-100 dark:hover:text-slate-950"
              }
            >
              <span
                data-testid="notifications-unread-summary"
                className={
                  isPreview
                    ? undefined
                    : "transition group-hover:-translate-y-6 group-hover:opacity-0"
                }
              >
                {unreadCount} Belum Dibaca
              </span>
              {!isPreview ? (
                <span className="absolute translate-y-6 opacity-0 transition group-hover:translate-y-0 group-hover:opacity-100">
                  {markingAllScope === "all"
                    ? "Menyimpan..."
                    : "Tandai Semua Terbaca"}
                </span>
              ) : null}
            </button>
          ) : (
            <span
              data-testid="notifications-unread-summary"
              className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700"
            >
              0 Belum Dibaca
            </span>
          )
        }
      />

      {statusMsg ? (
        <p
          role="status"
          data-testid="notifications-status-message"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          {statusMsg}
        </p>
      ) : null}

      {errorMsg ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMsg}
        </p>
      ) : null}

      <section
        aria-label="Pusat Tugas"
        data-testid="notifications-tasks-section"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <TaskTabs
              active={taskFilter}
              counts={tabCounts}
              onSelect={setTaskFilter}
            />
          </div>
        </div>

        {taskFilter === "unread" ? (
          <div data-testid="notifications-unread-section">
            {unreadItems.length === 0 ? (
              <p
                data-testid="filtered-task-list"
                className="rounded-2xl border border-[var(--border-subtle)] p-5 text-sm text-[var(--text-muted)]"
              >
                Tidak ada notifikasi yang belum dibaca.
              </p>
            ) : (
              <ul
                data-testid="filtered-task-list"
                className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)]"
              >
                {unreadItems.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      data-testid={`notifications-unread-item-${item.id}`}
                      data-read={item.is_read ? "true" : "false"}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:bg-[var(--bg-hover,rgba(127,127,127,0.08))]"
                    >
                      <span className="w-28 shrink-0">
                        <TaskStatusChip
                          status={item.task_status}
                          overdue={
                            item.task_status !== "done" &&
                            item.task_due_at !== null &&
                            item.task_due_at.slice(0, 10) < initialData.todayWita
                          }
                        />
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium text-[var(--text-primary)]">
                        {item.task_title}
                      </span>
                      <span className="hidden text-sm text-[var(--text-muted)] md:block">
                        {item.project_name}
                      </span>
                      <span className="hidden w-44 truncate text-sm text-[var(--text-muted)] sm:block">
                        {item.agent_name
                          ? formatAgentDisplayName({
                              name: item.agent_name,
                              slug: item.agent_slug ?? undefined,
                            })
                          : "-"}
                      </span>
                      <span className="w-32 shrink-0 truncate text-right text-sm text-[var(--text-muted)]">
                        {formatWitaDateTime(item.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <FilteredTaskList
            filter={taskFilter}
            tasks={taskData.tasksByFilter[taskFilter]}
          />
        )}
      </section>
    </div>
  );
}
