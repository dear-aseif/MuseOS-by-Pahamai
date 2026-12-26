"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  previewDisabledProps,
  useAppRouter,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { AgentDisplayName } from "@/components/agent-display-name";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import type { ProjectItem } from "@/lib/workspace/projects";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

interface ProjectsManagerProps {
  initialProjects: ProjectItem[];
  agents: WorkspaceAgent[];
  isOwner: boolean;
}

export function ProjectsManager({
  initialProjects,
  agents,
  isOwner,
}: ProjectsManagerProps) {
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const [projects, setProjects] = useState<ProjectItem[]>(initialProjects);

  // State form buat / ubah proyek (khusus Owner)
  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTargetProject, setDeleteTargetProject] =
    useState<ProjectItem | null>(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [modalErrorMessage, setModalErrorMessage] = useState<string | null>(
    null
  );

  const displayedProjects = projects.filter(
    (p) => p.status !== "archived" && !p.archived_at
  );

  const closeDeleteModal = useCallback(() => {
    setDeleteTargetProject(null);
    setModalErrorMessage(null);
  }, []);

  useEffect(() => {
    if (!deleteTargetProject) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (deletingProjectId !== null) return;
      event.preventDefault();
      closeDeleteModal();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [deleteTargetProject, deletingProjectId, closeDeleteModal]);

  const openDeleteModal = (project: ProjectItem) => {
    if (isPreview) return;
    setDeleteTargetProject(project);
    setModalErrorMessage(null);
    setErrorMessage(null);
  };

  const openCreateForm = () => {
    if (isPreview) return;
    setFormMode("create");
    setEditingId(null);
    setName("");
    setDescription("");
    setSelectedAgentIds([]);
    setErrorMessage(null);
  };

  const openEditForm = (project: ProjectItem) => {
    if (isPreview) return;
    setFormMode("edit");
    setEditingId(project.id);
    setName(project.name);
    setDescription(project.description ?? "");
    setSelectedAgentIds(project.member_agent_ids);
    setErrorMessage(null);
  };

  const closeForm = () => {
    setFormMode("closed");
    setEditingId(null);
    setErrorMessage(null);
  };

  const toggleAgent = (agentId: string) => {
    setSelectedAgentIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId]
    );
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage("Nama proyek wajib diisi.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const url =
        formMode === "edit" && editingId
          ? `/api/projects/${encodeURIComponent(editingId)}`
          : "/api/projects";
      const method = formMode === "edit" ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim(),
          agentIds: selectedAgentIds,
        }),
      });

      const payload = (await res.json()) as {
        project?: ProjectItem | null;
        error?: string;
      };

      if (!res.ok || !payload.project) {
        setErrorMessage(payload.error ?? "Gagal menyimpan proyek.");
        return;
      }

      const saved = payload.project;
      setProjects((prev) => {
        if (formMode === "edit") {
          return prev.map((p) => (p.id === saved.id ? saved : p));
        }
        return [saved, ...prev];
      });

      closeForm();
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProject = async (project: ProjectItem) => {
    setDeletingProjectId(project.id);
    setModalErrorMessage(null);

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}`,
        { method: "DELETE" }
      );

      const payload = (await res.json()) as {
        deletedId?: string;
        archivedId?: string;
        error?: string;
      };

      if (!res.ok) {
        setModalErrorMessage(payload.error ?? "Gagal menghapus papan proyek.");
        return;
      }

      setProjects((prev) => prev.filter((p) => p.id !== project.id));
      if (editingId === project.id) {
        closeForm();
      }
      closeDeleteModal();

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("museos:project-archived", {
            detail: { projectId: project.id },
          })
        );
      }

      router.refresh();
    } catch {
      setModalErrorMessage(
        "Tidak dapat terhubung ke server. Coba lagi sebentar."
      );
    } finally {
      setDeletingProjectId(null);
    }
  };

  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-6 pb-12"
      data-testid="projects-page"
    >
      {/* Header halaman */}
      <PageHeader
        testId="projects-page-header"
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
            <path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2.5h6.8a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z" />
          </svg>
        }
        title="Proyek"
        description="Setiap proyek aktif memiliki channel komunikasi khusus yang hanya bisa diakses oleh Owner dan anggota proyek tersebut."
        rightSlot={
          isOwner ? (
            <button
              type="button"
              {...previewDisabledProps(isPreview)}
              onClick={openCreateForm}
              data-testid="open-create-project-btn"
              className={buttonClasses("primary", "base", "base", "shrink-0")}
            >
              Buat Proyek
            </button>
          ) : undefined
        }
      />

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMessage}
        </p>
      ) : null}

      {/* Form Buat / Ubah Proyek (Owner) */}
      {isOwner && formMode !== "closed" ? (
        <form
          onSubmit={handleSubmit}
          data-testid="project-form"
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-xs sm:p-6 dark:bg-[var(--bg-rail)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
              {formMode === "edit" ? "Ubah Proyek" : "Buat Proyek Baru"}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-slate-800 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              Batal
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="project-name-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Nama Proyek
              </label>
              <input
                id="project-name-input"
                data-testid="project-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Redesign Website Klien A"
                maxLength={120}
                required
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus:border-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="project-desc-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Deskripsi Singkat
              </label>
              <textarea
                id="project-desc-input"
                data-testid="project-desc-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tujuan proyek, ruang lingkup singkat, atau catatan penting..."
                maxLength={1000}
                className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus:border-slate-400"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Anggota Agent
              </span>
              <p className="mt-0.5 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                Pilih agent yang terlibat. Operator dari agent terpilih otomatis
                menjadi anggota channel proyek ini.
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {agents.map((agent) => {
                  const checked = selectedAgentIds.includes(agent.id);
                  return (
                    <label
                      key={agent.id}
                      data-testid={`project-agent-option-${agent.slug}`}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm transition-colors ${
                        checked
                          ? "border-slate-900 bg-[var(--bg-page)] dark:border-slate-100 dark:bg-slate-800/70"
                          : "border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-page)] dark:bg-[var(--bg-rail)] dark:hover:bg-slate-800"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAgent(agent.id)}
                        data-testid={`project-agent-checkbox-${agent.slug}`}
                        className="h-4 w-4 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-slate-100"
                      />
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                        style={{ backgroundColor: agent.brand_color }}
                        aria-hidden="true"
                      >
                        {getAgentDisplayParts(agent).baseName.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <span className="block truncate font-semibold text-[var(--text-primary)]">
                          <AgentDisplayName agent={agent} />
                        </span>
                        <span className="block truncate text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                          {agent.division}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-4 text-sm font-medium text-slate-700 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="project-submit-btn"
              className={buttonClasses("primary", "base", "base")}
            >
              {submitting
                ? "Menyimpan..."
                : formMode === "edit"
                  ? "Simpan Perubahan"
                  : "Simpan Proyek"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Ringkasan jumlah proyek aktif */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <span>Papan Proyek Aktif</span>
          <span
            data-testid="projects-active-count"
            className="rounded-full bg-[var(--bg-raised)] px-2.5 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            {displayedProjects.length}
          </span>
        </div>
      </div>

      {/* Daftar Kartu Proyek */}
      {displayedProjects.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-[var(--bg-card)] p-8 text-center dark:border-slate-700 dark:bg-[var(--bg-rail)]"
          data-testid="projects-empty-state"
        >
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Belum ada proyek aktif.
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
            {isOwner
              ? "Klik tombol Buat Proyek di atas untuk memulai proyek baru beserta channel khususnya."
              : "Proyek yang menyertakan divisi Anda akan muncul di sini."}
          </p>
        </div>
      ) : (
        <div className="space-y-4" data-testid="projects-list">
          {displayedProjects.map((project) => (
              <article
                key={project.id}
                data-testid={`project-card-${project.id}`}
                data-project-name={project.name}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-xs dark:bg-[var(--bg-rail)]"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        className="text-base font-bold text-slate-950 dark:text-slate-50"
                        data-testid="project-card-name"
                      >
                        {project.name}
                      </h3>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[12px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        Aktif
                      </span>
                    </div>

                    {project.description ? (
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                        {project.description}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs italic text-slate-400 dark:text-[var(--text-secondary)]">
                        Belum ada deskripsi proyek.
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      {project.channel ? (
                        <Link
                          href={`/channels/${project.channel.slug}`}
                          data-testid="project-channel-link"
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span className="text-slate-400 dark:text-[var(--text-secondary)]">#</span>
                          <span>{project.channel.name}</span>
                        </Link>
                      ) : null}

                      <Link
                        href={`/projects/${project.id}/board`}
                        data-testid="project-board-link"
                        className={buttonClasses("outline", "sm", "base", "gap-1 text-xs!")}
                      >
                        Papan Tugas
                      </Link>

                      <Link
                        href={`/projects/${project.id}/timeline`}
                        data-testid="project-timeline-link"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-semibold text-slate-700 hover:bg-[var(--bg-raised)] dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Garis Waktu
                      </Link>

                      <Link
                        href={`/projects/${project.id}/files`}
                        data-testid="project-files-link"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 font-semibold text-slate-700 hover:bg-[var(--bg-raised)] dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        File Proyek
                      </Link>

                      <span
                        data-testid="project-member-count"
                        className="rounded-lg bg-[var(--bg-raised)] px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {project.member_count} anggota
                      </span>

                      {project.member_agents.map((agent) => (
                        <span
                          key={agent.id}
                          className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold"
                          style={{ "--agent-color": agent.brand_color } as React.CSSProperties}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: agent.brand_color }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ))}
                    </div>
                  </div>

                  {isOwner ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        {...previewDisabledProps(isPreview)}
                        onClick={() => openEditForm(project)}
                        data-testid="project-edit-btn"
                        className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3.5 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        disabled={deletingProjectId === project.id}
                        {...previewDisabledProps(isPreview)}
                        onClick={() => openDeleteModal(project)}
                        data-testid="project-delete-btn"
                        className="inline-flex min-h-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                      >
                        Hapus
                      </button>
                    </div>
                  ) : null}
                </div>
              </article>
          ))}
        </div>
      )}

      {/* Modal Konfirmasi Hapus Papan Proyek (Arsip) */}
      {deleteTargetProject ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-delete-modal-title"
          data-testid="project-delete-modal"
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              deletingProjectId === null
            ) {
              closeDeleteModal();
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
                onClick={closeDeleteModal}
                disabled={deletingProjectId !== null}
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
              {deleteTargetProject.name}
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
                onClick={closeDeleteModal}
                disabled={deletingProjectId !== null}
                data-testid="project-delete-cancel-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-4 text-sm font-medium text-slate-700 hover:bg-[var(--bg-raised)] disabled:opacity-50 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingProjectId !== null}
                onClick={() => void handleDeleteProject(deleteTargetProject)}
                data-testid="project-delete-confirm-btn"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingProjectId === deleteTargetProject.id
                  ? "Menghapus..."
                  : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
