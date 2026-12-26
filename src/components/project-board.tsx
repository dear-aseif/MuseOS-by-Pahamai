"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  previewDisabledProps,
  useAppRouter,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import type { TaskHandoffItem } from "@/lib/workspace/handoffs";
import type { ProjectItem } from "@/lib/workspace/projects";
import {
  BOARD_COLUMNS,
  formatTaskCompletedAt,
  formatTaskRelativeUpdatedAt,
  getTaskPrimaryAction,
  getTaskPriorityLabel,
  normalizeBoardStatus,
  riskCategoryLabel,
  TASK_PRIORITIES,
  TASK_RISK_CATEGORIES,
  type BoardColumnStatus,
  type BoardTaskItem,
  type TaskPriority,
  type TaskRiskCategory,
} from "@/lib/workspace/tasks";
import { AgentDisplayName } from "@/components/agent-display-name";
import { buttonClasses } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { StatusChip, TaskStatusChip } from "@/components/ui/status-chip";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";

interface ProjectBoardProps {
  project: ProjectItem;
  initialTasks: BoardTaskItem[];
  initialHandoffs: TaskHandoffItem[];
  isOwner: boolean;
  currentAgentId: string | null;
}

function formatDueDateDisplay(iso: string | null): string | null {
  if (!iso) return null;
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

function formatTimestampWib(iso: string | null): string {
  if (!iso) return "";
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

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function normalizeTaskList(items: BoardTaskItem[]): BoardTaskItem[] {
  return items.map((item) => ({
    ...item,
    status: normalizeBoardStatus(item.status),
  }));
}

const PRIMARY_ACTION_TONE: Record<
  Exclude<BoardColumnStatus, "done">,
  string
> = {
  todo: "border-slate-300 bg-[var(--bg-card)] text-slate-900 hover:bg-[var(--bg-raised)] dark:border-slate-600 dark:bg-slate-900/70 dark:text-slate-100 dark:hover:bg-slate-700/70",
  in_progress:
    "border-[var(--action-border)] bg-[var(--action-surface)] text-[var(--action)] hover:brightness-95 dark:hover:brightness-110",
  in_review:
    "border-[var(--success-border)] bg-[var(--success-surface)] text-[var(--success)] hover:brightness-95 dark:hover:brightness-110",
};

export function ProjectBoard({
  project,
  initialTasks,
  initialHandoffs,
  isOwner,
  currentAgentId,
}: ProjectBoardProps) {
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const [tasks, setTasks] = useState<BoardTaskItem[]>(() =>
    normalizeTaskList(initialTasks)
  );
  const [handoffs, setHandoffs] = useState<TaskHandoffItem[]>(initialHandoffs);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // State form buat / ubah tugas
  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [agentId, setAgentId] = useState(project.member_agents[0]?.id ?? "");
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [riskCategory, setRiskCategory] = useState<TaskRiskCategory | "">("");
  const [status, setStatus] = useState<BoardColumnStatus>("todo");

  // State form serah terima (handoff)
  const [handoffTask, setHandoffTask] = useState<BoardTaskItem | null>(null);
  const [handoffToAgentId, setHandoffToAgentId] = useState("");
  const [handoffNote, setHandoffNote] = useState("");
  const [handoffSubmitting, setHandoffSubmitting] = useState(false);
  const [acceptingHandoffId, setAcceptingHandoffId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [updatingTaskIds, setUpdatingTaskIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] =
    useState<BoardColumnStatus | null>(null);
  const [detailTask, setDetailTask] = useState<BoardTaskItem | null>(null);
  const [deleteTargetTask, setDeleteTargetTask] = useState<BoardTaskItem | null>(
    null
  );
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [deleteProjectModalOpen, setDeleteProjectModalOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [modalErrorMessage, setModalErrorMessage] = useState<string | null>(
    null
  );

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const handoffSelectRef = useRef<HTMLSelectElement | null>(null);

  const isArchived =
    project.status === "archived" || Boolean(project.archived_at);
  const canHandoff = !isArchived && project.member_agents.length >= 2;
  const activeDetailTask = detailTask
    ? (tasks.find((item) => item.id === detailTask.id) ?? detailTask)
    : null;

  const [prevInitialTasks, setPrevInitialTasks] = useState(initialTasks);
  if (prevInitialTasks !== initialTasks) {
    setPrevInitialTasks(initialTasks);
    setTasks(normalizeTaskList(initialTasks));
  }

  const [prevInitialHandoffs, setPrevInitialHandoffs] =
    useState(initialHandoffs);
  if (prevInitialHandoffs !== initialHandoffs) {
    setPrevInitialHandoffs(initialHandoffs);
    setHandoffs(initialHandoffs);
  }

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!openMenuTaskId) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-task-menu-root]")) return;
      setOpenMenuTaskId(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpenMenuTaskId(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuTaskId]);

  const closeForm = useCallback(() => {
    setFormMode("closed");
    setEditingId(null);
    setModalErrorMessage(null);
  }, []);

  const closeHandoffForm = useCallback(() => {
    setHandoffTask(null);
    setHandoffToAgentId("");
    setHandoffNote("");
    setModalErrorMessage(null);
  }, []);

  const closeDeleteModal = useCallback(() => {
    setDeleteTargetTask(null);
    setModalErrorMessage(null);
  }, []);

  const closeDeleteProjectModal = useCallback(() => {
    setDeleteProjectModalOpen(false);
    setModalErrorMessage(null);
  }, []);

  const closeDetailModal = useCallback(() => {
    setDetailTask(null);
  }, []);

  const openCreateForm = () => {
    if (isPreview) return;
    setOpenMenuTaskId(null);
    setHandoffTask(null);
    setDeleteTargetTask(null);
    setDeleteProjectModalOpen(false);
    setDetailTask(null);
    setFormMode("create");
    setEditingId(null);
    setTitle("");
    setDescription("");
    setAgentId(project.member_agents[0]?.id ?? "");
    setDueDate("");
    setPriority("medium");
    setRiskCategory("");
    setStatus("todo");
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  const openEditForm = (task: BoardTaskItem) => {
    if (isPreview) return;
    setOpenMenuTaskId(null);
    setHandoffTask(null);
    setDeleteTargetTask(null);
    setDeleteProjectModalOpen(false);
    setDetailTask(null);
    setFormMode("edit");
    setEditingId(task.id);
    setTitle(task.title);
    setDescription(task.description ?? "");
    setAgentId(task.agent_id);
    setDueDate(toDateInputValue(task.due_at));
    setPriority(task.priority);
    setRiskCategory(task.risk_category ?? "");
    setStatus(normalizeBoardStatus(task.status));
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  const openHandoffForm = (task: BoardTaskItem) => {
    if (isPreview) return;
    setOpenMenuTaskId(null);
    setFormMode("closed");
    setEditingId(null);
    setDeleteTargetTask(null);
    setDeleteProjectModalOpen(false);
    setDetailTask(null);
    const eligibleTargets = project.member_agents.filter(
      (a) => a.id !== task.agent_id
    );
    setHandoffTask(task);
    setHandoffToAgentId(eligibleTargets[0]?.id ?? "");
    setHandoffNote("");
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  const openDeleteModal = (task: BoardTaskItem) => {
    if (isPreview) return;
    setOpenMenuTaskId(null);
    setFormMode("closed");
    setEditingId(null);
    setHandoffTask(null);
    setDeleteProjectModalOpen(false);
    setDetailTask(null);
    setDeleteTargetTask(task);
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  const openDeleteProjectModal = () => {
    if (isPreview) return;
    setOpenMenuTaskId(null);
    setFormMode("closed");
    setEditingId(null);
    setHandoffTask(null);
    setDeleteTargetTask(null);
    setDetailTask(null);
    setDeleteProjectModalOpen(true);
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  const openDetailModal = (task: BoardTaskItem) => {
    setOpenMenuTaskId(null);
    setFormMode("closed");
    setEditingId(null);
    setHandoffTask(null);
    setDeleteTargetTask(null);
    setDeleteProjectModalOpen(false);
    setDetailTask(task);
    setErrorMessage(null);
    setModalErrorMessage(null);
  };

  useEffect(() => {
    if (formMode === "closed") return;
    const frame = requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [formMode, editingId]);

  useEffect(() => {
    if (!handoffTask) return;
    const frame = requestAnimationFrame(() => {
      handoffSelectRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [handoffTask]);

  useEffect(() => {
    const hasOpenModal =
      formMode !== "closed" ||
      handoffTask !== null ||
      deleteTargetTask !== null ||
      deleteProjectModalOpen ||
      detailTask !== null;
    if (!hasOpenModal) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        submitting ||
        handoffSubmitting ||
        deletingTaskId !== null ||
        deletingProject
      ) {
        return;
      }
      event.preventDefault();
      if (deleteProjectModalOpen) {
        closeDeleteProjectModal();
      } else if (deleteTargetTask !== null) {
        closeDeleteModal();
      } else if (detailTask !== null) {
        closeDetailModal();
      } else if (handoffTask !== null) {
        closeHandoffForm();
      } else if (formMode !== "closed") {
        closeForm();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    formMode,
    handoffTask,
    deleteTargetTask,
    deleteProjectModalOpen,
    detailTask,
    submitting,
    handoffSubmitting,
    deletingTaskId,
    deletingProject,
    closeDeleteProjectModal,
    closeDeleteModal,
    closeDetailModal,
    closeHandoffForm,
    closeForm,
  ]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setModalErrorMessage("Judul tugas wajib diisi.");
      return;
    }
    if (!agentId) {
      setModalErrorMessage("Penanggung jawab wajib dipilih.");
      return;
    }

    setSubmitting(true);
    setModalErrorMessage(null);

    try {
      const isEdit = formMode === "edit" && editingId !== null;
      const url = isEdit
        ? `/api/projects/${encodeURIComponent(project.id)}/tasks/${encodeURIComponent(editingId)}`
        : `/api/projects/${encodeURIComponent(project.id)}/tasks`;
      const method = isEdit ? "PATCH" : "POST";

      const payloadBody = isEdit
        ? {
            title: trimmedTitle,
            description: description.trim(),
            agentId,
            dueDate: dueDate || null,
            priority,
            riskCategory: riskCategory || null,
            status,
          }
        : {
            title: trimmedTitle,
            description: description.trim(),
            agentId,
            dueDate: dueDate || null,
            priority,
            riskCategory: riskCategory || null,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });

      const data = (await res.json()) as {
        task?: BoardTaskItem;
        error?: string;
      };

      if (!res.ok || !data.task) {
        setModalErrorMessage(data.error ?? "Gagal menyimpan tugas.");
        return;
      }

      const saved = {
        ...data.task,
        status: normalizeBoardStatus(data.task.status),
      };
      setTasks((prev) =>
        isEdit
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [...prev, saved]
      );
      closeForm();
      router.refresh();
    } catch {
      setModalErrorMessage(
        "Tidak dapat terhubung ke server. Coba lagi sebentar."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleHandoffSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!handoffTask || !handoffToAgentId) {
      setModalErrorMessage("Agent tujuan wajib dipilih.");
      return;
    }

    setHandoffSubmitting(true);
    setModalErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/handoffs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taskId: handoffTask.id,
            toAgentId: handoffToAgentId,
            note: handoffNote.trim(),
          }),
        }
      );

      const data = (await res.json()) as {
        handoff?: TaskHandoffItem;
        task?: BoardTaskItem;
        error?: string;
      };

      if (!res.ok || !data.handoff || !data.task) {
        setModalErrorMessage(data.error ?? "Gagal membuat serah terima tugas.");
        return;
      }

      const updatedTask = {
        ...data.task,
        status: normalizeBoardStatus(data.task.status),
      };
      const newHandoff = data.handoff;
      setTasks((prev) =>
        prev.map((item) => (item.id === updatedTask.id ? updatedTask : item))
      );
      setHandoffs((prev) => [newHandoff, ...prev]);
      closeHandoffForm();
      router.refresh();
    } catch {
      setModalErrorMessage(
        "Tidak dapat terhubung ke server. Coba lagi sebentar."
      );
    } finally {
      setHandoffSubmitting(false);
    }
  };

  const handleAcceptHandoff = async (handoffId: string) => {
    setAcceptingHandoffId(handoffId);
    setErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/handoffs/${encodeURIComponent(handoffId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "accept" }),
        }
      );

      const data = (await res.json()) as {
        handoff?: TaskHandoffItem;
        error?: string;
      };

      if (!res.ok || !data.handoff) {
        setErrorMessage(data.error ?? "Gagal menerima serah terima.");
        return;
      }

      const accepted = data.handoff;
      setHandoffs((prev) =>
        prev.map((item) => (item.id === accepted.id ? accepted : item))
      );
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setAcceptingHandoffId(null);
    }
  };

  const handleStatusChange = async (
    task: BoardTaskItem,
    nextStatus: BoardColumnStatus
  ) => {
    if (isPreview) return;
    const currentNormalized = normalizeBoardStatus(task.status);
    if (currentNormalized === nextStatus) return;

    setUpdatingTaskIds((prev) => {
      const next = new Set(prev);
      next.add(task.id);
      return next;
    });
    setErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/tasks/${encodeURIComponent(task.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );

      const data = (await res.json()) as {
        task?: BoardTaskItem;
        error?: string;
      };

      if (!res.ok || !data.task) {
        setErrorMessage(data.error ?? "Gagal memindahkan status tugas.");
        return;
      }

      const updated: BoardTaskItem = {
        ...data.task,
        status: normalizeBoardStatus(data.task.status),
      };
      setTasks((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setDetailTask((prev) => (prev?.id === updated.id ? updated : prev));
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setUpdatingTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
    }
  };

  const handleDelete = async (taskId: string) => {
    setDeletingTaskId(taskId);
    setModalErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/tasks/${encodeURIComponent(taskId)}`,
        { method: "DELETE" }
      );

      const data = (await res.json()) as {
        deletedId?: string;
        archivedId?: string;
        error?: string;
      };

      if (!res.ok) {
        setModalErrorMessage(data.error ?? "Gagal menghapus tugas dari papan.");
        return;
      }

      setTasks((prev) => prev.filter((item) => item.id !== taskId));
      setHandoffs((prev) => prev.filter((item) => item.task_id !== taskId));
      closeDeleteModal();
      if (editingId === taskId) {
        closeForm();
      }
      if (handoffTask?.id === taskId) {
        closeHandoffForm();
      }
      if (detailTask?.id === taskId) {
        closeDetailModal();
      }
      router.refresh();
    } catch {
      setModalErrorMessage(
        "Tidak dapat terhubung ke server. Coba lagi sebentar."
      );
    } finally {
      setDeletingTaskId(null);
    }
  };

  const handleDeleteProject = async () => {
    if (isPreview) return;
    setDeletingProject(true);
    setModalErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}`,
        { method: "DELETE" }
      );

      const data = (await res.json()) as {
        deletedId?: string;
        archivedId?: string;
        error?: string;
      };

      if (!res.ok) {
        setModalErrorMessage(
          data.error ?? "Gagal menghapus papan proyek."
        );
        return;
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("museos:project-archived", {
            detail: { projectId: project.id },
          })
        );
      }

      closeDeleteProjectModal();
      router.push("/projects");
      router.refresh();
    } catch {
      setModalErrorMessage(
        "Tidak dapat terhubung ke server. Coba lagi sebentar."
      );
    } finally {
      setDeletingProject(false);
    }
  };

  const eligibleHandoffAgents = handoffTask
    ? project.member_agents.filter((a) => a.id !== handoffTask.agent_id)
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-3.5" data-testid="project-board">
      {/* Header Papan Tugas */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-4 dark:bg-[var(--bg-rail)]">
        <div className="min-w-0">
          <h2
            className="truncate text-lg font-bold tracking-tight text-slate-950 dark:text-slate-50"
            data-testid="board-project-name"
          >
            {project.name}
          </h2>
          {project.description ? (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{project.description}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Link
            href={`/projects/${project.id}/files`}
            data-testid="board-files-link"
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            File Proyek
          </Link>

          <Link
            href={`/projects/${project.id}/timeline`}
            data-testid="board-timeline-link"
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Garis Waktu
          </Link>

          {!isArchived ? (
            <button
              type="button"
              onClick={openCreateForm}
              disabled={project.member_agents.length === 0}
              {...previewDisabledProps(isPreview)}
              data-testid="open-create-task-btn"
              className={buttonClasses("primary", "base", "base", "text-xs!")}
            >
              Buat Tugas
            </button>
          ) : null}

        </div>
      </div>

      {project.member_agents.length === 0 && !isArchived ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
          Tambahkan minimal satu anggota agent pada proyek ini sebelum membuat
          tugas.
        </p>
      ) : null}

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMessage}
        </p>
      ) : null}

      {/* Empat Kolom Status (Mobile bertumpuk, Desktop 4 kolom sejajar) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        {BOARD_COLUMNS.map((column) => {
          const columnTasks = tasks.filter(
            (task) => normalizeBoardStatus(task.status) === column.status
          );
          const isDropTarget = dragOverColumn === column.status && !isArchived;

          return (
            <section
              key={column.status}
              aria-labelledby={`col-heading-${column.status}`}
              data-testid={`board-column-${column.status}`}
              onDragOver={(event) => {
                if (isArchived || isPreview) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (dragOverColumn !== column.status) {
                  setDragOverColumn(column.status);
                }
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null
                  )
                ) {
                  setDragOverColumn((prev) =>
                    prev === column.status ? null : prev
                  );
                }
              }}
              onDrop={(event) => {
                if (isArchived || isPreview) return;
                event.preventDefault();
                const droppedId =
                  event.dataTransfer.getData("text/plain") || draggingTaskId;
                setDraggingTaskId(null);
                setDragOverColumn(null);
                if (!droppedId) return;
                const draggedTask = tasks.find((item) => item.id === droppedId);
                if (!draggedTask) return;
                if (normalizeBoardStatus(draggedTask.status) !== column.status) {
                  void handleStatusChange(draggedTask, column.status);
                }
              }}
              className={`flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-slate-100/70 p-2.5 transition-colors dark:bg-slate-900/60 ${
                isDropTarget
                  ? "ring-2 ring-[var(--action)]/50 bg-slate-200/70 dark:bg-slate-800/70"
                  : ""
              }`}
            >
              <header className="mb-2 flex items-center justify-between px-1">
                <h3
                  id={`col-heading-${column.status}`}
                  className="text-[14px] font-bold text-[var(--text-primary)]"
                >
                  {column.label}
                </h3>
                <span
                  data-testid={`board-column-count-${column.status}`}
                  className="rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-secondary)] ring-1 ring-slate-200 dark:bg-[var(--bg-rail)] dark:ring-slate-700"
                >
                  {columnTasks.length}
                </span>
              </header>

              {columnTasks.length === 0 ? (
                <div
                  data-testid={`board-column-empty-${column.status}`}
                  className="flex h-[220px] w-full min-w-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white/60 p-3 text-center text-xs font-medium text-[var(--text-muted)] dark:border-slate-700 dark:bg-slate-900/50 dark:text-[var(--text-secondary)]"
                >
                  Belum ada tugas.
                </div>
              ) : (
                <div className="space-y-2">
                  {columnTasks.map((task) => {
                    const taskStatus = normalizeBoardStatus(task.status);
                    const isDone = taskStatus === "done";
                    const primaryAction = getTaskPrimaryAction(taskStatus);
                    const accentColor = task.agent?.brand_color ?? "#334155";
                    const isUpdating = updatingTaskIds.has(task.id);
                    const isMenuOpen = openMenuTaskId === task.id;
                    const isDragging = draggingTaskId === task.id;
                    const relativeUpdated = formatTaskRelativeUpdatedAt(
                      task.updated_at,
                      nowMs
                    );
                    const formattedCompleted = isDone
                      ? formatTaskCompletedAt(task.completed_at)
                      : null;

                    return (
                      <article
                        key={task.id}
                        data-testid="task-card"
                        data-task-id={task.id}
                        data-task-status={taskStatus}
                        draggable={!isArchived && !isUpdating && !isPreview}
                        onDragStart={(event) => {
                          if (isArchived || isUpdating || isPreview) return;
                          setOpenMenuTaskId(null);
                          setDraggingTaskId(task.id);
                          event.dataTransfer.setData("text/plain", task.id);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          setDraggingTaskId(null);
                          setDragOverColumn(null);
                        }}
                        className={`relative flex h-[220px] min-w-0 flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 shadow-2xs transition-opacity dark:border-slate-700/80 dark:bg-slate-800/90 ${
                          isDragging ? "opacity-55" : ""
                        } ${!isArchived && !isUpdating && !isPreview ? "cursor-grab active:cursor-grabbing" : ""}`}
                      >
                        {/* Baris 1: Chip agent (+ centang di kolom Selesai) & menu titik tiga */}
                        <div className="flex h-7 items-center justify-between gap-1.5">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            {isDone ? (
                              <span
                                data-testid="task-done-checkmark"
                                aria-label="Selesai"
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-emerald-600 dark:text-emerald-400"
                              >
                                <svg
                                  viewBox="0 0 20 20"
                                  fill="currentColor"
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                >
                                  <path
                                    fillRule="evenodd"
                                    d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
                                    clipRule="evenodd"
                                  />
                                </svg>
                              </span>
                            ) : null}

                            {task.agent ? (
                              <span
                                data-testid="task-card-agent"
                                data-agent-slug={task.agent.slug}
                                className="agent-brand-pill inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                style={
                                  {
                                    "--agent-color": accentColor,
                                  } as React.CSSProperties
                                }
                              >
                                <Avatar
                                  name={getAgentDisplayParts(task.agent).baseName}
                                  avatarUrl={isPreview ? (task.agent.avatar_url ?? null) : null}
                                  brandColor={accentColor}
                                  size="xs"
                                  className="h-4 w-4 shrink-0 text-[9px]"
                                />
                                <span className="truncate">
                                  <AgentDisplayName
                                    agent={task.agent}
                                    platformClassName="font-normal opacity-75"
                                  />
                                </span>
                              </span>
                            ) : null}
                          </div>

                          <div
                            className="relative shrink-0"
                            data-task-menu-root
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMenuTaskId((prev) =>
                                  prev === task.id ? null : task.id
                                )
                              }
                              aria-label={`Aksi lainnya untuk ${task.title}`}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                              data-testid="task-card-menu-btn"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--btn-primary)] dark:hover:bg-slate-700/70"
                            >
                              <svg
                                viewBox="0 0 20 20"
                                fill="currentColor"
                                className="h-4 w-4"
                                aria-hidden="true"
                              >
                                <path d="M10 3a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM10 8.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM11.5 15.5a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0Z" />
                              </svg>
                            </button>

                            {isMenuOpen ? (
                              <div
                                role="menu"
                                aria-label={`Menu aksi ${task.title}`}
                                data-testid="task-card-menu"
                                className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => openDetailModal(task)}
                                  data-testid="task-menu-detail-btn"
                                  className="flex w-full items-center px-3 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-raised)] dark:hover:bg-slate-800"
                                >
                                  Lihat Detail
                                </button>

                                {!isArchived ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    {...previewDisabledProps(isPreview)}
                                    onClick={() => openEditForm(task)}
                                    data-testid="task-edit-btn"
                                    className="flex w-full items-center px-3 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-raised)] dark:hover:bg-slate-800"
                                  >
                                    Ubah
                                  </button>
                                ) : null}

                                {canHandoff ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    {...previewDisabledProps(isPreview)}
                                    onClick={() => openHandoffForm(task)}
                                    data-testid="task-handoff-btn"
                                    className="flex w-full items-center px-3 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-raised)] dark:hover:bg-slate-800"
                                  >
                                    Serahkan ke Agent
                                  </button>
                                ) : null}

                                {isOwner && !isArchived ? (
                                  <>
                                    <div
                                      role="separator"
                                      className="my-1 border-t border-[var(--border-subtle)] dark:border-slate-800"
                                    />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      {...previewDisabledProps(isPreview)}
                                      onClick={() => openDeleteModal(task)}
                                      data-testid="task-delete-btn"
                                      className="flex w-full items-center px-3 py-1.5 text-left text-[12px] font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                                    >
                                      Hapus
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {/* Baris 2 & 3: Judul (maks 2 baris) & ringkasan (maks 2 baris) dengan slot tetap */}
                        <div className="mt-2 min-w-0">
                          <div className="h-[40px] overflow-hidden">
                            <h4
                              className="break-words text-[14px] font-semibold leading-[20px] text-slate-950 dark:text-slate-50"
                              data-testid="task-card-title"
                            >
                              {isPreview ? (
                                <button
                                  type="button"
                                  onClick={() => openDetailModal(task)}
                                  data-testid="task-card-link"
                                  className="block w-full text-left hover:text-slate-700 hover:underline dark:hover:text-slate-300"
                                >
                                  <span className="line-clamp-2 block">
                                    {task.title}
                                  </span>
                                </button>
                              ) : (
                                <Link
                                  href={`/projects/${project.id}/tasks/${task.id}`}
                                  data-testid="task-card-link"
                                  className="line-clamp-2 block hover:text-slate-700 hover:underline dark:hover:text-slate-300"
                                >
                                  {task.title}
                                </Link>
                              )}
                            </h4>
                          </div>

                          <div className="mt-1 h-[36px] overflow-hidden">
                            {task.description ? (
                              <p
                                data-testid="task-card-description"
                                className="line-clamp-2 break-words text-[12px] leading-[18px] text-[var(--text-secondary)]"
                              >
                                {task.description}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        {/* Baris 4: Meta ringkas (prioritas + waktu diubah/selesai) */}
                        <div
                          data-testid="task-card-meta"
                          className="mt-2 flex h-[22px] min-w-0 items-center gap-1.5 overflow-hidden text-[11px]"
                        >
                          {task.priority === "urgent" ? (
                            <StatusChip
                              tone="danger"
                              testId="task-urgent-badge"
                              className="px-1.5 py-0 text-[10px] leading-[18px]"
                            >
                              Urgen
                            </StatusChip>
                          ) : (
                            <span
                              data-testid="task-priority-label"
                              className="shrink-0 font-medium text-[var(--text-secondary)]"
                            >
                              {getTaskPriorityLabel(task.priority)}
                            </span>
                          )}

                          {task.risk_category ? (
                            <span
                              data-testid="task-risk-badge"
                              data-risk-category={task.risk_category}
                              aria-label={`Butuh Persetujuan: ${riskCategoryLabel(task.risk_category)}`}
                              className="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/50 dark:text-amber-200"
                            >
                              Perlu ACC
                            </span>
                          ) : null}

                          {(isDone && formattedCompleted) || relativeUpdated ? (
                            <span
                              aria-hidden="true"
                              className="shrink-0 text-[var(--text-muted)]"
                            >
                              •
                            </span>
                          ) : null}

                          {isDone && formattedCompleted ? (
                            <time
                              data-testid="task-card-completed-at"
                              dateTime={task.completed_at ?? undefined}
                              className="min-w-0 truncate font-medium text-emerald-700 dark:text-emerald-300"
                            >
                              Selesai {formattedCompleted}
                            </time>
                          ) : relativeUpdated ? (
                            <time
                              data-testid="task-card-updated"
                              dateTime={task.updated_at}
                              suppressHydrationWarning
                              className="min-w-0 truncate text-[var(--text-muted)]"
                            >
                              {relativeUpdated}
                            </time>
                          ) : null}
                        </div>

                        {/* Baris 5: Tombol aksi utama per kolom atau Lihat Hasil untuk Selesai */}
                        <div className="mt-auto border-t border-slate-100 pt-2 dark:border-[var(--border-subtle)]">
                          {isDone ? (
                            isPreview ? (
                              <button
                                type="button"
                                onClick={() => openDetailModal(task)}
                                data-testid="task-view-result-btn"
                                className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--btn-primary)] dark:border-slate-700 dark:hover:bg-slate-700/70"
                              >
                                Lihat Hasil
                              </button>
                            ) : (
                              <Link
                                href={`/projects/${project.id}/tasks/${task.id}`}
                                data-testid="task-view-result-btn"
                                className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--btn-primary)] dark:border-slate-700 dark:hover:bg-slate-700/70"
                              >
                                Lihat Hasil
                              </Link>
                            )
                          ) : !isArchived && primaryAction ? (
                            <button
                              type="button"
                              disabled={isUpdating}
                              {...previewDisabledProps(isPreview)}
                              onClick={() =>
                                void handleStatusChange(
                                  task,
                                  primaryAction.nextStatus
                                )
                              }
                              data-testid="task-primary-action-btn"
                              data-next-status={primaryAction.nextStatus}
                              className={`inline-flex h-8 w-full items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--btn-primary)] disabled:cursor-not-allowed disabled:opacity-50 ${
                                PRIMARY_ACTION_TONE[taskStatus]
                              }`}
                            >
                              {isUpdating ? "Memindahkan..." : primaryAction.label}
                            </button>
                          ) : (
                            <Link
                              href={`/projects/${project.id}/tasks/${task.id}`}
                              data-testid="task-view-detail-btn"
                              className="inline-flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:hover:bg-slate-700/70"
                            >
                              Lihat Detail
                            </Link>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Daftar Serah Terima Proyek */}
      <section
        aria-labelledby="handoffs-heading"
        data-testid="project-handoffs-section"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 shadow-xs sm:p-4 dark:bg-[var(--bg-rail)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3
              id="handoffs-heading"
              className="text-sm font-bold text-slate-950 dark:text-slate-50"
            >
              Serah Terima Tugas
            </h3>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
              Riwayat penyerahan tugas antar agent pada proyek ini beserta
              status penerimaannya.
            </p>
          </div>
          <span className="rounded-full bg-[var(--bg-raised)] px-2 py-0.5 text-[12px] font-semibold text-[var(--text-secondary)] dark:bg-slate-800">
            {handoffs.length}
          </span>
        </div>

        {handoffs.length === 0 ? (
          <p
            className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-4 text-center text-xs text-[var(--text-muted)] dark:border-slate-700 dark:bg-slate-800/50 dark:text-[var(--text-secondary)]"
            data-testid="handoffs-empty-state"
          >
            Belum ada serah terima tugas pada proyek ini. Gunakan menu titik
            tiga pada kartu tugas untuk mengalihkan pekerjaan ke agent lain.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="handoffs-list">
            {handoffs.map((handoff) => {
              const isPending = handoff.status === "pending";
              const canAccept =
                isPending &&
                !isArchived &&
                currentAgentId !== null &&
                currentAgentId === handoff.to_agent_id;
              const isAccepting = acceptingHandoffId === handoff.id;

              return (
                <li
                  key={handoff.id}
                  data-testid="handoff-item"
                  data-handoff-id={handoff.id}
                  data-handoff-status={handoff.status}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--border-subtle)] bg-slate-50/60 p-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-800/50"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                        data-testid="handoff-task-title"
                      >
                        {handoff.task?.title ?? "Tugas proyek"}
                      </span>
                      <span
                        data-testid="handoff-status-badge"
                        className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                          isPending
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                        }`}
                      >
                        {isPending ? "Menunggu" : "Diterima"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span>Dari</span>
                      {handoff.from_agent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
                          style={{ "--agent-color": handoff.from_agent.brand_color } as React.CSSProperties}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: handoff.from_agent.brand_color,
                            }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={handoff.from_agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : null}
                      <span>ke</span>
                      {handoff.to_agent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
                          style={{ "--agent-color": handoff.to_agent.brand_color } as React.CSSProperties}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: handoff.to_agent.brand_color,
                            }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={handoff.to_agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : null}
                      <span className="text-slate-400 dark:text-[var(--text-secondary)]">
                        ({formatTimestampWib(handoff.created_at)} WIB)
                      </span>
                    </div>

                    {handoff.note ? (
                      <p
                        className="text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                        data-testid="handoff-note-text"
                      >
                        Catatan: {handoff.note}
                      </p>
                    ) : null}

                    {!isPending && handoff.accepted_at ? (
                      <p className="text-[12px] text-emerald-700 dark:text-emerald-300">
                        Diterima pada {formatTimestampWib(handoff.accepted_at)}{" "}
                        WIB
                      </p>
                    ) : null}
                  </div>

                  {canAccept ? (
                    <button
                      type="button"
                      disabled={isAccepting}
                      onClick={() => void handleAcceptHandoff(handoff.id)}
                      data-testid="handoff-accept-btn"
                      className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {isAccepting ? "Memproses..." : "Terima"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Modal Serah Terima Tugas */}
      {handoffTask ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="handoff-modal-title"
          data-testid="handoff-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && !handoffSubmitting) {
              closeHandoffForm();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xl sm:p-5 dark:bg-[var(--bg-rail)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="handoff-modal-title"
                  className="text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  Serahkan Tugas: {handoffTask.title}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                  Penanggung jawab sekarang:{" "}
                  {handoffTask.agent
                    ? formatAgentDisplayName(handoffTask.agent)
                    : "Agent"}
                  . Setelah diserahkan, tugas langsung beralih ke agent tujuan
                  dengan status serah terima Menunggu.
                </p>
              </div>
              <button
                type="button"
                onClick={closeHandoffForm}
                disabled={handoffSubmitting}
                aria-label="Tutup jendela serah terima"
                data-testid="handoff-modal-close-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] disabled:opacity-50 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {modalErrorMessage ? (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {modalErrorMessage}
              </p>
            ) : null}

            <form
              onSubmit={handleHandoffSubmit}
              data-testid="handoff-form"
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="handoff-target-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Agent Tujuan
                </label>
                <select
                  ref={handoffSelectRef}
                  id="handoff-target-select"
                  data-testid="handoff-target-select"
                  value={handoffToAgentId}
                  onChange={(e) => setHandoffToAgentId(e.target.value)}
                  required
                  disabled={handoffSubmitting}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                >
                  {eligibleHandoffAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {formatAgentDisplayName(agent)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="handoff-note-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Catatan Serah Terima (Opsional)
                </label>
                <textarea
                  id="handoff-note-input"
                  data-testid="handoff-note-input"
                  rows={3}
                  value={handoffNote}
                  onChange={(e) => setHandoffNote(e.target.value)}
                  placeholder="Ringkasan progres, hal yang perlu dilanjutkan, atau tautan penting..."
                  maxLength={1000}
                  disabled={handoffSubmitting}
                  className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={closeHandoffForm}
                  disabled={handoffSubmitting}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-4 text-sm font-medium text-slate-700 hover:bg-[var(--bg-raised)] disabled:opacity-50 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={handoffSubmitting || !handoffToAgentId}
                  data-testid="handoff-submit-btn"
                  className={buttonClasses("primary", "base", "base")}
                >
                  {handoffSubmitting ? "Menyerahkan..." : "Kirim Serah Terima"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal Buat / Ubah Tugas */}
      {formMode !== "closed" ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-form-modal-title"
          data-testid="task-form-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              closeForm();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xl sm:p-5 dark:bg-[var(--bg-rail)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="task-form-modal-title"
                  className="text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  {formMode === "edit" ? "Ubah Tugas" : "Buat Tugas Baru"}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                  {formMode === "edit"
                    ? "Perbarui judul, penanggung jawab, tenggat, atau status tugas ini."
                    : "Isi rincian tugas baru untuk ditambahkan ke papan proyek."}
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                disabled={submitting}
                aria-label="Tutup jendela tugas"
                data-testid="task-form-modal-close-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] disabled:opacity-50 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {modalErrorMessage ? (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {modalErrorMessage}
              </p>
            ) : null}

            <form
              onSubmit={handleSubmit}
              data-testid="task-form"
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="task-title-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Judul Tugas
                  </label>
                  <input
                    ref={titleInputRef}
                    id="task-title-input"
                    data-testid="task-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Susun desain halaman beranda"
                    maxLength={200}
                    required
                    disabled={submitting}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="task-desc-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Deskripsi (Opsional)
                  </label>
                  <textarea
                    id="task-desc-input"
                    data-testid="task-desc-input"
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Detail singkat hasil yang diharapkan..."
                    maxLength={2000}
                    disabled={submitting}
                    className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="task-agent-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Penanggung Jawab
                  </label>
                  <select
                    id="task-agent-select"
                    data-testid="task-agent-select"
                    value={agentId}
                    onChange={(e) => setAgentId(e.target.value)}
                    required
                    disabled={submitting}
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  >
                    <option value="" disabled>
                      Pilih agent anggota proyek
                    </option>
                    {project.member_agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {formatAgentDisplayName(agent)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="task-due-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Tenggat Tanggal (Opsional)
                  </label>
                  <input
                    id="task-due-input"
                    data-testid="task-due-input"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="task-priority-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Prioritas
                  </label>
                  <select
                    id="task-priority-select"
                    data-testid="task-priority-select"
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as TaskPriority)
                    }
                    disabled={submitting}
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  >
                    {TASK_PRIORITIES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="task-risk-category-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Butuh Persetujuan Sebelum Selesai
                  </label>
                  <select
                    id="task-risk-category-select"
                    data-testid="task-risk-category-select"
                    value={riskCategory}
                    onChange={(e) =>
                      setRiskCategory(e.target.value as TaskRiskCategory | "")
                    }
                    disabled={submitting}
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                  >
                    <option value="">Tidak perlu</option>
                    {TASK_RISK_CATEGORIES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {formMode === "edit" ? (
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="task-form-status-select"
                      className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                    >
                      Status Kolom
                    </label>
                    <select
                      id="task-form-status-select"
                      data-testid="task-form-status-select"
                      autoComplete="off"
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as BoardColumnStatus)
                      }
                      disabled={submitting}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:focus:border-slate-400"
                    >
                      {BOARD_COLUMNS.map((col) => (
                        <option key={col.status} value={col.status}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={submitting}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-4 text-sm font-medium text-slate-700 hover:bg-[var(--bg-raised)] disabled:opacity-50 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="task-submit-btn"
                  className={buttonClasses("primary", "base", "base")}
                >
                  {submitting
                    ? "Menyimpan..."
                    : formMode === "edit"
                      ? "Simpan Perubahan"
                      : "Simpan Tugas"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal Konfirmasi Hapus Tugas dari Papan (Arsip) */}
      {deleteTargetTask ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-delete-modal-title"
          data-testid="task-delete-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && deletingTaskId === null) {
              closeDeleteModal();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xl sm:p-5 dark:bg-[var(--bg-rail)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="task-delete-modal-title"
                  className="text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  Hapus tugas dari papan?
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deletingTaskId !== null}
                aria-label="Tutup jendela konfirmasi hapus"
                data-testid="task-delete-modal-close-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] disabled:opacity-50 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] dark:bg-slate-800/60">
              {deleteTargetTask.title}
            </div>

            <p
              className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] dark:text-slate-300"
              data-testid="task-delete-modal-description"
            >
              Yang dihapus hanya tampilan di papan ini. Tugas akan diarsipkan
              dan datanya tetap tersimpan, serta tidak lagi dihitung di papan
              maupun dashboard.
            </p>

            {modalErrorMessage ? (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {modalErrorMessage}
              </p>
            ) : null}

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deletingTaskId !== null}
                data-testid="task-delete-cancel-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingTaskId !== null}
                onClick={() => void handleDelete(deleteTargetTask.id)}
                data-testid="task-delete-confirm-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingTaskId === deleteTargetTask.id
                  ? "Menghapus..."
                  : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Konfirmasi Hapus Papan Proyek (Arsip) */}
      {deleteProjectModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-delete-modal-title"
          data-testid="project-delete-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deletingProject) {
              closeDeleteProjectModal();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xl sm:p-5 dark:bg-[var(--bg-rail)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="project-delete-modal-title"
                  className="text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  Hapus papan proyek?
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDeleteProjectModal}
                disabled={deletingProject}
                aria-label="Tutup jendela konfirmasi hapus papan proyek"
                data-testid="project-delete-modal-close-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] disabled:opacity-50 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] dark:bg-slate-800/60">
              {project.name}
            </div>

            <p
              className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] dark:text-slate-300"
              data-testid="project-delete-modal-description"
            >
              Yang dihapus hanya tampilan papan proyek ini. Data proyek akan
              diarsipkan dan tetap tersimpan, tidak lagi tampil di daftar Papan
              Proyek maupun sidebar, serta tidak dihitung di KPI dashboard.
              Kanal proyek dan riwayat pesan tidak dihapus.
            </p>

            {modalErrorMessage ? (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {modalErrorMessage}
              </p>
            ) : null}

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={closeDeleteProjectModal}
                disabled={deletingProject}
                data-testid="project-delete-cancel-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingProject}
                onClick={() => void handleDeleteProject()}
                data-testid="project-delete-confirm-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingProject ? "Menghapus..." : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Detail Ringkas Tugas (Lihat Detail) */}
      {activeDetailTask ? (
        <div
          className={`${isPreview ? "absolute" : "fixed"} inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-detail-modal-title"
          data-testid="task-detail-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDetailModal();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xl sm:p-5 dark:bg-[var(--bg-rail)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  {!isArchived && !isPreview ? (
                    <div>
                      <label
                        htmlFor="task-detail-modal-status-select"
                        className="sr-only"
                      >
                        Ubah status {activeDetailTask.title}
                      </label>
                      <select
                        id="task-detail-modal-status-select"
                        data-testid="task-detail-modal-status-select"
                        autoComplete="off"
                        value={normalizeBoardStatus(activeDetailTask.status)}
                        disabled={updatingTaskIds.has(activeDetailTask.id)}
                        onChange={(event) =>
                          void handleStatusChange(
                            activeDetailTask,
                            event.target.value as BoardColumnStatus
                          )
                        }
                        className="min-h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] outline-none focus:border-slate-500 disabled:opacity-60 dark:bg-slate-800 dark:focus:border-slate-400"
                      >
                        {BOARD_COLUMNS.map((col) => (
                          <option key={col.status} value={col.status}>
                            {col.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <TaskStatusChip status={activeDetailTask.status} />
                  )}
                  {activeDetailTask.priority === "urgent" ? (
                    <StatusChip tone="danger">Urgen</StatusChip>
                  ) : (
                    <StatusChip tone="neutral">Normal</StatusChip>
                  )}
                  {activeDetailTask.risk_category ? (
                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/50 dark:text-amber-200">
                      Butuh Persetujuan:{" "}
                      {riskCategoryLabel(activeDetailTask.risk_category)}
                    </span>
                  ) : null}
                </div>
                <h3
                  id="task-detail-modal-title"
                  className="break-words text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  {activeDetailTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDetailModal}
                aria-label="Tutup detail tugas"
                data-testid="task-detail-modal-close-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {activeDetailTask.agent ? (
                <span
                  className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={
                    {
                      "--agent-color": activeDetailTask.agent.brand_color,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: activeDetailTask.agent.brand_color }}
                    aria-hidden="true"
                  />
                  <AgentDisplayName
                    agent={activeDetailTask.agent}
                    platformClassName="font-normal opacity-75"
                  />
                </span>
              ) : null}
              {formatDueDateDisplay(activeDetailTask.due_at) ? (
                <span className="rounded bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Tenggat: {formatDueDateDisplay(activeDetailTask.due_at)}
                </span>
              ) : null}
              {activeDetailTask.status === "done" &&
              formatTaskCompletedAt(activeDetailTask.completed_at) ? (
                <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  Selesai {formatTaskCompletedAt(activeDetailTask.completed_at)}
                </span>
              ) : formatTaskRelativeUpdatedAt(activeDetailTask.updated_at, nowMs) ? (
                <span className="text-[11px] text-[var(--text-muted)]">
                  {formatTaskRelativeUpdatedAt(activeDetailTask.updated_at, nowMs)}
                </span>
              ) : null}
            </div>

            {activeDetailTask.description ? (
              <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-slate-50/70 p-3.5 dark:bg-slate-800/50">
                <p
                  data-testid="task-detail-modal-description"
                  className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200"
                >
                  {activeDetailTask.description}
                </p>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]">
              {isPreview ? (
                <button
                  type="button"
                  {...previewDisabledProps(true)}
                  data-testid="task-detail-modal-page-link"
                  className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Buka Halaman Detail
                </button>
              ) : (
                <Link
                  href={`/projects/${project.id}/tasks/${activeDetailTask.id}`}
                  data-testid="task-detail-modal-page-link"
                  className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Buka Halaman Detail
                </Link>
              )}
              <div className="flex items-center gap-2">
                {!isArchived ? (
                  <button
                    type="button"
                    {...previewDisabledProps(isPreview)}
                    onClick={() => openEditForm(activeDetailTask)}
                    data-testid="task-detail-modal-edit-btn"
                    className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Ubah
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={closeDetailModal}
                  data-testid="task-detail-modal-done-btn"
                  className={buttonClasses("secondary", "base", "base", "text-xs!")}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {isOwner && !isArchived ? (
        <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-800/70 dark:bg-rose-950/30" aria-label="Zona berbahaya">
          <h3 className="text-sm font-bold text-rose-800 dark:text-rose-200">Zona Berbahaya</h3>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">Menghapus proyek mengarsipkan papan tugas ini. Tindakan ini tidak dapat dibatalkan dari halaman ini.</p>
          <button
            type="button"
            {...previewDisabledProps(isPreview)}
            onClick={openDeleteProjectModal}
            data-testid="board-delete-project-btn"
            className="mt-3 inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-700 dark:bg-transparent dark:text-rose-300 dark:hover:bg-rose-900/60"
          >
            Hapus Proyek
          </button>
        </section>
      ) : null}
    </div>
  );
}
