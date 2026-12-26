import Link from "next/link";
import { TaskStatusChip } from "@/components/ui/status-chip";

export interface FilteredTask {
  id: string;
  title: string;
  status: string;
  due_at: string | null;
  isOverdue?: boolean;
  project_id: string;
  projectName: string;
  agentName: string | null;
}

export type TaskListFilter = "all" | "todo" | "running" | "review" | "done";
export type TaskFilter = "all" | "unread" | "todo" | "running" | "review" | "done";

export const TASK_TABS: Array<{ filter: TaskFilter; label: string }> = [
  { filter: "all", label: "Semua" },
  { filter: "unread", label: "Belum dibaca" },
  { filter: "todo", label: "Antrian" },
  { filter: "running", label: "Berjalan" },
  { filter: "review", label: "Review" },
  { filter: "done", label: "Selesai" },
];

function formatDue(iso: string | null): string {
  if (!iso) return "Tanpa tenggat";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Makassar",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

/** Tab saringan tugas di Pusat Aktivitas bagian Tugas. */
export function TaskTabs({
  active,
  counts,
  onSelect,
}: {
  active: TaskFilter;
  counts: Partial<Record<TaskFilter, number>>;
  onSelect?: (filter: TaskFilter) => void;
}) {
  return (
    <div
      className="flex items-end gap-5 overflow-x-auto border-b border-[var(--border-subtle)]"
      role="tablist"
      aria-label="Saringan tugas"
      data-testid="activity-task-tabs"
    >
      {TASK_TABS.map((tab) => {
        const isActive = tab.filter === active;
        const count = counts[tab.filter];
        const className = `-mb-px whitespace-nowrap border-b-2 pb-2.5 text-sm transition ${
          isActive
            ? "border-[var(--text-primary)] font-medium text-[var(--text-primary)]"
            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        }`;
        const label = (
          <>
            {tab.label}
            {typeof count === "number" ? (
              <span className="ml-1.5 text-xs text-[var(--text-muted)]">{count}</span>
            ) : null}
          </>
        );
        return onSelect ? (
          <button
            key={tab.filter}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-testid={`activity-task-tab-${tab.filter}`}
            onClick={() => onSelect(tab.filter)}
            className={className}
          >
            {label}
          </button>
        ) : (
          <Link
            key={tab.filter}
            href={`/notifications?filter=${tab.filter}`}
            role="tab"
            aria-selected={isActive}
            data-testid={`activity-task-tab-${tab.filter}`}
            className={className}
          >
            {label}
          </Link>
        );
      })}
    </div>
  );
}

export function FilteredTaskList({
  filter,
  tasks,
}: {
  filter: TaskListFilter;
  tasks: FilteredTask[];
}) {
  if (tasks.length === 0) {
    return (
      <p
        data-testid="filtered-task-list"
        className="rounded-2xl border border-[var(--border-subtle)] p-5 text-sm text-[var(--text-muted)]"
      >
        Tidak ada tugas pada tab ini.
      </p>
    );
  }
  return (
    <ul
      data-testid="filtered-task-list"
      className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)]"
    >
      {tasks.map((task) => (
        <li key={task.id}>
          <Link
            href={`/projects/${task.project_id}/tasks/${task.id}?from=aktivitas&filter=${filter}`}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:bg-[var(--bg-hover,rgba(127,127,127,0.08))]"
          >
            <span className="w-28 shrink-0">
              <TaskStatusChip status={task.status} overdue={Boolean(task.isOverdue)} />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium text-[var(--text-primary)]">
              {task.title}
            </span>
            <span className="hidden text-sm text-[var(--text-muted)] md:block">
              {task.projectName}
            </span>
            <span className="hidden w-44 truncate text-sm text-[var(--text-muted)] sm:block">
              {task.agentName ?? "-"}
            </span>
            <span className="w-32 shrink-0 text-right text-sm text-[var(--text-muted)]">
              {formatDue(task.due_at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
