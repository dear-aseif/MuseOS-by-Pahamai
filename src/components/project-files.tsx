"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { formatActorDisplayName } from "@/lib/workspace/agent-display-name";
import type { ProjectFileItem } from "@/lib/workspace/project-files";
import type { ProjectItem } from "@/lib/workspace/projects";
import {
  formatFileSize,
  MAX_ATTACHMENT_SIZE_BYTES,
} from "@/lib/workspace/task-details";
import { buttonClasses } from "@/components/ui/button";

interface ProjectFilesProps {
  project: ProjectItem;
  initialFiles: ProjectFileItem[];
  currentUserId: string;
  isOwner: boolean;
}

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

export function ProjectFiles({
  project,
  initialFiles,
  currentUserId,
  isOwner,
}: ProjectFilesProps) {
  const [files, setFiles] = useState<ProjectFileItem[]>(initialFiles);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isArchived = project.status === "archived";

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedFile) {
      setErrorMsg("Pilih file terlebih dahulu untuk diunggah.");
      return;
    }

    if (selectedFile.size === 0) {
      setErrorMsg("File kosong tidak dapat diunggah.");
      return;
    }

    if (selectedFile.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setErrorMsg("Ukuran file melebihi batas maksimal 10 MB.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(`/api/projects/${project.id}/files`, {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        file?: ProjectFileItem;
        error?: string;
      };
      if (!res.ok || !data.file) {
        setErrorMsg(data.error ?? "Gagal mengunggah file proyek.");
        return;
      }

      setFiles((prev) => [data.file!, ...prev]);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch {
      setErrorMsg("Koneksi terputus saat mengunggah file proyek.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(fileId: string) {
    setDeletingId(fileId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/files/${fileId}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { deletedId?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Gagal menghapus file proyek.");
        return;
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch {
      setErrorMsg("Koneksi terputus saat menghapus file proyek.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="project-files">
      {/* Header navigasi proyek */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
            File Proyek: {project.name}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Seluruh dokumen proyek dan lampiran tugas terkumpul di satu daftar
            privat berbasis keanggotaan proyek.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href={`/projects/${project.id}/board`}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Papan Tugas
          </Link>
          <Link
            href={`/projects/${project.id}/timeline`}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Garis Waktu
          </Link>
        </div>
      </div>

      {/* Form unggah file langsung ke proyek */}
      {!isArchived ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-slate-950 dark:text-slate-50">
            Unggah File ke Proyek
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Unggah dokumen umum proyek tanpa harus menautkannya ke tugas
            tertentu (maksimal 10 MB per file).
          </p>

          {errorMsg ? (
            <div
              role="alert"
              data-testid="project-file-error"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          ) : null}

          <form
            onSubmit={handleUpload}
            data-testid="project-file-form"
            className="mt-3.5 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/70"
          >
            <input
              ref={fileInputRef}
              type="file"
              onChange={(e) => {
                setErrorMsg(null);
                setSelectedFile(e.target.files?.[0] ?? null);
              }}
              data-testid="project-file-input"
              aria-label="Pilih file proyek"
              className="min-w-0 flex-1 text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-800 dark:text-slate-300 dark:file:bg-slate-100 dark:file:text-slate-950 dark:hover:file:bg-white"
            />
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              data-testid="project-file-upload-btn"
              className={buttonClasses("primary", "base", "base", "shrink-0 text-xs!")}
            >
              {uploading ? "Mengunggah..." : "Unggah File Proyek"}
            </button>
          </form>
        </section>
      ) : null}

      {/* Daftar terpadu seluruh file proyek */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
            Semua File Proyek
          </h3>
          <span
            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            data-testid="project-files-count"
          >
            {files.length}
          </span>
        </div>

        {files.length === 0 ? (
          <p
            className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
            data-testid="project-files-empty"
          >
            Belum ada file pada proyek ini. Unggah file di atas atau lampirkan
            file pada salah satu tugas proyek.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5" data-testid="project-files-list">
            {files.map((file) => {
              const isTaskFile = Boolean(file.task_id && file.task);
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
                  data-testid="project-file-item"
                  data-file-id={file.id}
                  data-file-origin={isTaskFile ? "task" : "project"}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className="truncate text-sm font-semibold text-slate-950 dark:text-slate-50"
                        data-testid="project-file-name"
                      >
                        {file.file_name}
                      </p>

                      {isTaskFile && file.task ? (
                        <Link
                          href={`/projects/${project.id}/tasks/${file.task.id}`}
                          data-testid="project-file-task-badge"
                          className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[12px] font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60"
                        >
                          Tugas: {file.task.title}
                        </Link>
                      ) : (
                        <span
                          data-testid="project-file-direct-badge"
                          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[12px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          File Proyek
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span data-testid="project-file-size">
                        {formatFileSize(file.size_bytes)}
                      </span>
                      <span aria-hidden="true">/</span>
                      {uploaderIsOwner ? (
                        <>
                          <span
                            className="font-medium text-slate-700 dark:text-slate-300"
                            data-testid="project-file-uploader"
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
                          data-testid="project-file-uploader"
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
                          data-testid="project-file-uploader"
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
                      href={`/api/projects/${project.id}/files/${file.id}/download`}
                      data-testid="project-file-download-link"
                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Unduh
                    </a>
                    {canDelete ? (
                      <button
                        type="button"
                        disabled={deletingId === file.id}
                        onClick={() => handleDelete(file.id)}
                        data-testid="project-file-delete-btn"
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                      >
                        {deletingId === file.id ? "Menghapus..." : "Hapus"}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
