"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ProjectItem } from "@/lib/workspace/projects";
import {
  formatFileSize,
  MAX_ATTACHMENT_SIZE_BYTES,
  type TaskAttachmentItem,
  type TaskCommentItem,
} from "@/lib/workspace/task-details";
import {
  BOARD_COLUMNS,
  normalizeBoardStatus,
  riskCategoryLabel,
  type BoardColumnStatus,
  type BoardTaskItem,
} from "@/lib/workspace/tasks";
import { AgentDisplayName } from "@/components/agent-display-name";
import { buttonClasses } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { statusToneClasses, TASK_STATUS_META } from "@/components/ui/status-chip";
import {
  formatActorDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";

interface TaskDetailProps {
  project: ProjectItem;
  task: BoardTaskItem;
  initialComments: TaskCommentItem[];
  initialAttachments: TaskAttachmentItem[];
  currentUserId: string;
  isOwner: boolean;
  backHref?: string;
  backLabel?: string;
}

const STATUS_BADGE: Record<BoardColumnStatus, string> = {
  todo: statusToneClasses(TASK_STATUS_META.todo.tone),
  in_progress: statusToneClasses(TASK_STATUS_META.in_progress.tone),
  in_review: statusToneClasses(TASK_STATUS_META.in_review.tone),
  done: statusToneClasses(TASK_STATUS_META.done.tone),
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

export function TaskDetail({
  project,
  task,
  initialComments,
  initialAttachments,
  currentUserId,
  isOwner,
  backHref,
  backLabel,
}: TaskDetailProps) {
  const router = useRouter();
  const normalizedPropStatus = normalizeBoardStatus(task.status);
  const [prevTaskStatus, setPrevTaskStatus] = useState<BoardColumnStatus>(
    normalizedPropStatus
  );
  const [currentStatus, setCurrentStatus] =
    useState<BoardColumnStatus>(normalizedPropStatus);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  if (prevTaskStatus !== normalizedPropStatus) {
    setPrevTaskStatus(normalizedPropStatus);
    setCurrentStatus(normalizedPropStatus);
  }

  const [comments, setComments] = useState<TaskCommentItem[]>(initialComments);
  const [attachments, setAttachments] =
    useState<TaskAttachmentItem[]>(initialAttachments);

  // State komentar
  const [commentBody, setCommentBody] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );

  // State lampiran
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const isArchived = project.status === "archived" || Boolean(task.archived_at);

  async function handleStatusChange(nextStatus: BoardColumnStatus) {
    if (isArchived || updatingStatus || nextStatus === currentStatus) return;

    const previousStatus = currentStatus;
    setCurrentStatus(nextStatus);
    setUpdatingStatus(true);
    setStatusError(null);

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
        setCurrentStatus(previousStatus);
        setStatusError(data.error ?? "Gagal memindahkan status tugas.");
        return;
      }

      setCurrentStatus(data.task.status);
      router.refresh();
    } catch {
      setCurrentStatus(previousStatus);
      setStatusError("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleSubmitComment(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed) {
      setCommentError("Isi komentar tidak boleh kosong.");
      return;
    }

    setSubmittingComment(true);
    setCommentError(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/tasks/${task.id}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: trimmed }),
        }
      );
      const data = (await res.json()) as {
        comment?: TaskCommentItem;
        error?: string;
      };
      if (!res.ok || !data.comment) {
        setCommentError(data.error ?? "Gagal mengirim komentar.");
        return;
      }

      setComments((prev) => [...prev, data.comment!]);
      setCommentBody("");
    } catch {
      setCommentError("Koneksi terputus saat mengirim komentar.");
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setDeletingCommentId(commentId);
    setCommentError(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/tasks/${task.id}/comments/${commentId}`,
        { method: "DELETE" }
      );
      const data = (await res.json()) as { deletedId?: string; error?: string };
      if (!res.ok) {
        setCommentError(data.error ?? "Gagal menghapus komentar.");
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch {
      setCommentError("Koneksi terputus saat menghapus komentar.");
    } finally {
      setDeletingCommentId(null);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setAttachmentError(null);
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
  }

  async function handleUploadAttachment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setAttachmentError("Pilih file terlebih dahulu untuk diunggah.");
      return;
    }

    if (selectedFile.size === 0) {
      setAttachmentError("File kosong tidak dapat diunggah.");
      return;
    }

    if (selectedFile.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setAttachmentError("Ukuran file melebihi batas maksimal 10 MB.");
      return;
    }

    setUploadingFile(true);
    setAttachmentError(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(
        `/api/projects/${project.id}/tasks/${task.id}/attachments`,
        {
          method: "POST",
          body: formData,
        }
      );
      const data = (await res.json()) as {
        attachment?: TaskAttachmentItem;
        error?: string;
      };
      if (!res.ok || !data.attachment) {
        setAttachmentError(data.error ?? "Gagal mengunggah lampiran.");
        return;
      }

      setAttachments((prev) => [...prev, data.attachment!]);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch {
      setAttachmentError("Koneksi terputus saat mengunggah lampiran.");
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleDeleteAttachment(fileId: string) {
    setDeletingFileId(fileId);
    setAttachmentError(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/tasks/${task.id}/attachments/${fileId}`,
        { method: "DELETE" }
      );
      const data = (await res.json()) as { deletedId?: string; error?: string };
      if (!res.ok) {
        setAttachmentError(data.error ?? "Gagal menghapus lampiran.");
        return;
      }
      setAttachments((prev) => prev.filter((a) => a.id !== fileId));
    } catch {
      setAttachmentError("Koneksi terputus saat menghapus lampiran.");
    } finally {
      setDeletingFileId(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="task-detail">
      {/* Header navigasi & ringkasan tugas */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2
              className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50"
              data-testid="task-detail-title"
            >
              {task.title}
            </h2>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center"
                data-testid="task-detail-status"
              >
                <label htmlFor="task-detail-status-select" className="sr-only">
                  Status tugas
                </label>
                <select
                  id="task-detail-status-select"
                  data-testid="task-detail-status-select"
                  autoComplete="off"
                  value={currentStatus}
                  disabled={isArchived || updatingStatus}
                  onChange={(e) =>
                    void handleStatusChange(e.target.value as BoardColumnStatus)
                  }
                  className={`min-h-8 rounded-full border px-3 py-1 text-xs font-semibold outline-none transition-colors focus:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60 dark:focus:border-slate-400 ${STATUS_BADGE[currentStatus]}`}
                >
                  {BOARD_COLUMNS.map((col) => (
                    <option
                      key={col.status}
                      value={col.status}
                      className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {col.label}
                    </option>
                  ))}
                </select>
              </div>

              {task.priority === "urgent" ? (
                <span
                  data-testid="task-detail-urgent-badge"
                  className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white"
                >
                  Urgen
                </span>
              ) : null}

              {task.risk_category ? (
                <span
                  data-testid="task-detail-risk-badge"
                  data-risk-category={task.risk_category}
                  className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  Butuh Persetujuan: {riskCategoryLabel(task.risk_category)}
                </span>
              ) : null}

              {task.agent ? (
                <span
                  className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{ "--agent-color": task.agent.brand_color } as React.CSSProperties}
                  data-testid="task-detail-agent"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: task.agent.brand_color }}
                    aria-hidden="true"
                  />
                  <AgentDisplayName
                    agent={task.agent}
                    platformClassName="font-normal opacity-75"
                  />
                </span>
              ) : null}

              {task.due_at ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Tenggat: {formatDueDate(task.due_at)}
                </span>
              ) : null}
            </div>

            {statusError ? (
              <p
                role="alert"
                data-testid="task-detail-status-error"
                className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {statusError}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href={backHref ?? `/projects/${project.id}/board`}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {backLabel ?? "Kembali ke Papan"}
            </Link>
            <Link
              href={`/projects/${project.id}/timeline`}
              data-testid="task-detail-timeline-link"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Garis Waktu
            </Link>
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Keterangan Tugas
          </h3>
          {task.description ? (
            <p
              className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200"
              data-testid="task-detail-description"
            >
              {task.description}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Belum ada keterangan tambahan untuk tugas ini.
            </p>
          )}
        </div>
      </div>

      {/* Seksi Lampiran File */}
      <section
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
        data-testid="task-attachments-section"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
              Lampiran File
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Bukti kerja atau dokumen pendukung tugas (maksimal 10 MB per
              file).
            </p>
          </div>
          <span
            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            data-testid="attachments-count"
          >
            {attachments.length}
          </span>
        </div>

        {attachmentError ? (
          <div
            role="alert"
            data-testid="attachment-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {attachmentError}
          </div>
        ) : null}

        {!isArchived ? (
          <form
            onSubmit={handleUploadAttachment}
            data-testid="attachment-form"
            className="mt-4 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/70"
          >
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileSelect}
              data-testid="attachment-file-input"
              aria-label="Pilih file lampiran"
              className="min-w-0 flex-1 text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-800 dark:text-slate-300 dark:file:bg-slate-100 dark:file:text-slate-950 dark:hover:file:bg-white"
            />
            <button
              type="submit"
              disabled={uploadingFile || !selectedFile}
              data-testid="attachment-upload-btn"
              className={buttonClasses("secondary", "base", "base", "shrink-0 text-xs!")}
            >
              {uploadingFile ? "Mengunggah..." : "Unggah Lampiran"}
            </button>
          </form>
        ) : null}

        {attachments.length === 0 ? (
          <p
            className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
            data-testid="attachments-empty-state"
          >
            Belum ada file yang dilampirkan pada tugas ini.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5" data-testid="attachments-list">
            {attachments.map((file) => {
              const uploaderIsOwner = file.uploader_user?.role === "owner";
              const uploaderAgent = file.uploader_agent;
              const uploaderName = formatActorDisplayName({
                agent: uploaderAgent,
                user: file.uploader_user,
                fallback: "Pengguna",
              });
              const canDelete = isOwner || file.uploaded_by === currentUserId;

              return (
                <li
                  key={file.id}
                  data-testid="attachment-item"
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-sm font-semibold text-slate-950 dark:text-slate-50"
                      data-testid="attachment-file-name"
                    >
                      {file.file_name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span data-testid="attachment-file-size">
                        {formatFileSize(file.size_bytes)}
                      </span>
                      <span aria-hidden="true">/</span>
                      {uploaderIsOwner ? (
                        <>
                          <span
                            className="font-medium text-slate-700 dark:text-slate-300"
                            data-testid="attachment-uploader-name"
                          >
                            {uploaderName}
                          </span>
                          <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                            Owner
                          </span>
                        </>
                      ) : uploaderAgent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold"
                          style={{ "--agent-color": uploaderAgent.brand_color } as React.CSSProperties}
                          data-testid="attachment-uploader-name"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: uploaderAgent.brand_color,
                            }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={uploaderAgent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : (
                        <span
                          className="font-medium text-slate-700 dark:text-slate-300"
                          data-testid="attachment-uploader-name"
                        >
                          {uploaderName}
                        </span>
                      )}
                      <span className="text-[12px] text-slate-400 dark:text-slate-400">
                        {formatDateTimeWib(file.created_at)} WITA
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={`/api/projects/${project.id}/tasks/${task.id}/attachments/${file.id}/download`}
                      data-testid="attachment-download-link"
                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Unduh
                    </a>
                    {canDelete ? (
                      <button
                        type="button"
                        disabled={deletingFileId === file.id}
                        onClick={() => handleDeleteAttachment(file.id)}
                        data-testid="attachment-delete-btn"
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                      >
                        {deletingFileId === file.id ? "Menghapus..." : "Hapus"}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Seksi Komentar Tugas */}
      <section
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
        data-testid="task-comments-section"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
              Komentar Tugas
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Diskusi tugas diurutkan dari komentar paling lama ke paling baru.
            </p>
          </div>
          <span
            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            data-testid="comments-count"
          >
            {comments.length}
          </span>
        </div>

        {commentError ? (
          <div
            role="alert"
            data-testid="comment-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {commentError}
          </div>
        ) : null}

        {comments.length === 0 ? (
          <p
            className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
            data-testid="comments-empty-state"
          >
            Belum ada komentar pada tugas ini.
          </p>
        ) : (
          <ol className="mt-4 space-y-3" data-testid="comments-list">
            {comments.map((comment) => {
              const authorIsOwner = comment.author_user?.role === "owner";
              const authorAgent = comment.author_agent;
              const authorName = formatActorDisplayName({
                agent: authorAgent,
                user: comment.author_user,
                fallback: "Pengguna",
              });
              const canDelete =
                isOwner || comment.author_user_id === currentUserId;

              return (
                <li
                  key={comment.id}
                  data-testid="comment-item"
                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <Avatar
                    name={
                      authorAgent
                        ? getAgentDisplayParts(authorAgent).baseName
                        : authorName
                    }
                    avatarUrl={comment.author_user?.avatar_url}
                    brandColor={authorAgent?.brand_color}
                    size="lg"
                    className="mt-0.5"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {authorIsOwner ? (
                        <>
                          <span
                            className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                            data-testid="comment-author-name"
                          >
                            {authorName}
                          </span>
                          <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                            Owner
                          </span>
                        </>
                      ) : authorAgent ? (
                        <span
                          className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                          data-testid="comment-author-name"
                        >
                          <AgentDisplayName agent={authorAgent} />
                        </span>
                      ) : (
                        <span
                          className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                          data-testid="comment-author-name"
                        >
                          {authorName}
                        </span>
                      )}

                      <time
                        dateTime={comment.created_at}
                        className="text-[12px] text-slate-400 dark:text-slate-400"
                      >
                        {formatDateTimeWib(comment.created_at)} WITA
                      </time>

                      {canDelete ? (
                        <button
                          type="button"
                          disabled={deletingCommentId === comment.id}
                          onClick={() => handleDeleteComment(comment.id)}
                          data-testid="comment-delete-btn"
                          className="ml-auto text-xs font-semibold text-rose-600 hover:text-rose-800 disabled:opacity-50 dark:text-rose-400 dark:hover:text-rose-300"
                        >
                          {deletingCommentId === comment.id
                            ? "Menghapus..."
                            : "Hapus"}
                        </button>
                      ) : null}
                    </div>

                    <p
                      className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                      data-testid="comment-body"
                    >
                      {comment.body}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {!isArchived ? (
          <form
            onSubmit={handleSubmitComment}
            data-testid="comment-form"
            className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800"
          >
            <label
              htmlFor="task-comment-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Tulis Komentar
            </label>
            <textarea
              id="task-comment-input"
              rows={3}
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Tulis perkembangan, pertanyaan, atau catatan untuk tugas ini..."
              data-testid="comment-input"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingComment || !commentBody.trim()}
                data-testid="comment-submit-btn"
                className={buttonClasses("secondary", "base", "base", "text-xs!")}
              >
                {submittingComment ? "Mengirim..." : "Kirim Komentar"}
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
