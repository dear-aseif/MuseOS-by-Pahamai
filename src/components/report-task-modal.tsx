"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import type { ProjectItem } from "@/lib/workspace/projects";
import { formatIndonesianDate } from "@/lib/workspace/reports";
import { buttonClasses } from "@/components/ui/button";

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 2000;

interface ReportTaskModalProps {
  agent: { id: string; slug: string; name: string };
  blockersText: string;
  reportDate: string;
  onClose: () => void;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3).trimEnd()}...`;
}

export function buildBlockerTaskTitle(agentName: string, blockersText: string) {
  const firstLine =
    blockersText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return truncate(`Atasi hambatan ${agentName}: ${firstLine}`, TITLE_MAX);
}

export function buildBlockerTaskDescription(
  agentName: string,
  blockersText: string,
  reportDate: string
) {
  const footer = `\n\nDari laporan harian ${agentName} tanggal ${formatIndonesianDate(reportDate)}.`;
  const body = truncate(blockersText.trim(), DESCRIPTION_MAX - footer.length);
  return `${body}${footer}`;
}

/**
 * Modal tengah layar untuk membuat tugas dari hambatan laporan harian.
 * Judul dan deskripsi terisi dari hambatan, Owner memilih proyek lalu
 * tugas dibuat untuk agent pelapor memakai endpoint tugas proyek yang sudah ada.
 */
export function ReportTaskModal({
  agent,
  blockersText,
  reportDate,
  onClose,
}: ReportTaskModalProps) {
  const [title, setTitle] = useState(() =>
    buildBlockerTaskTitle(agent.name, blockersText)
  );
  const [description, setDescription] = useState(() =>
    buildBlockerTaskDescription(agent.name, blockersText, reportDate)
  );
  const [projects, setProjects] = useState<ProjectItem[] | null>(null);
  const [projectId, setProjectId] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    projectId: string;
    projectName: string;
  } | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProjects() {
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as {
          projects?: ProjectItem[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !Array.isArray(data.projects)) {
          setLoadError(data.error ?? "Gagal memuat daftar proyek.");
          setProjects([]);
          return;
        }
        const eligible = data.projects.filter(
          (p) =>
            p.member_agent_ids.length === 0 ||
            p.member_agent_ids.includes(agent.id)
        );
        setProjects(eligible);
        if (eligible.length > 0) {
          setProjectId(eligible[0].id);
        }
      } catch {
        if (!active) return;
        setLoadError("Koneksi terputus saat memuat daftar proyek.");
        setProjects([]);
      }
    }
    void loadProjects();
    return () => {
      active = false;
    };
  }, [agent.id]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => titleRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [submitting, onClose]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg("Judul tugas wajib diisi.");
      return;
    }
    if (!projectId) {
      setErrorMsg("Pilih proyek terlebih dahulu.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/tasks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: trimmedTitle,
            description: description.trim(),
            agentId: agent.id,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        task?: { id: string };
        error?: string;
      };
      if (!res.ok || !data.task) {
        setErrorMsg(data.error ?? "Gagal membuat tugas.");
        return;
      }
      const project = projects?.find((p) => p.id === projectId) ?? null;
      setCreated({ projectId, projectName: project?.name ?? "proyek" });
    } catch {
      setErrorMsg("Koneksi terputus saat membuat tugas.");
    } finally {
      setSubmitting(false);
    }
  }

  const agentDisplayName = formatAgentDisplayName(agent);

  const inputClass =
    "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400";
  const labelClass =
    "block text-xs font-semibold text-slate-700 dark:text-slate-300";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-task-modal-title"
      data-testid="report-task-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="report-task-modal-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              Jadikan Tugas
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Tugas baru untuk {agentDisplayName} dari hambatan laporan harian.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup jendela tugas"
            data-testid="report-task-modal-close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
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

        {created ? (
          <div className="mt-4 space-y-4" data-testid="report-task-created">
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300">
              Tugas untuk {agentDisplayName} berhasil dibuat di {created.projectName}.
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Tutup
              </button>
              <Link
                href={`/projects/${encodeURIComponent(created.projectId)}/board`}
                data-testid="report-task-open-board"
                className={buttonClasses("secondary", "base", "base")}
              >
                Buka Papan Tugas
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            data-testid="report-task-form"
            className="mt-4 space-y-4"
          >
            {errorMsg ? (
              <p
                role="alert"
                data-testid="report-task-error"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {errorMsg}
              </p>
            ) : null}

            <div>
              <label htmlFor="report-task-title" className={labelClass}>
                Judul Tugas
              </label>
              <input
                ref={titleRef}
                id="report-task-title"
                data-testid="report-task-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={TITLE_MAX}
                required
                disabled={submitting}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="report-task-desc" className={labelClass}>
                Deskripsi
              </label>
              <textarea
                id="report-task-desc"
                data-testid="report-task-desc-input"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={DESCRIPTION_MAX}
                disabled={submitting}
                className={`${inputClass} resize-none`}
              />
            </div>

            <div>
              <label htmlFor="report-task-project" className={labelClass}>
                Proyek
              </label>
              {projects === null ? (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Memuat daftar proyek...
                </p>
              ) : projects.length === 0 ? (
                <p
                  data-testid="report-task-no-project"
                  className="mt-1.5 rounded-xl border border-dashed border-slate-200 px-3.5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
                >
                  {loadError ??
                    `Belum ada proyek aktif yang beranggotakan ${agentDisplayName}.`}
                </p>
              ) : (
                <select
                  id="report-task-project"
                  data-testid="report-task-project-select"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  required
                  disabled={submitting}
                  className={`${inputClass} min-h-11`}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting || !projectId}
                data-testid="report-task-submit"
                className={buttonClasses("primary", "base", "base")}
              >
                {submitting ? "Menyimpan..." : "Simpan Tugas"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
