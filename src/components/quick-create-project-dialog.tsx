"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import type { ProjectItem } from "@/lib/workspace/projects";
import { MemberPicker } from "@/components/ui/member-picker";
import { buttonClasses } from "@/components/ui/button";

export const QUICK_CREATE_PROJECT_EVENT = "museos:open-quick-create-project";

export function openQuickCreateProjectDialog(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(QUICK_CREATE_PROJECT_EVENT));
  }
}

interface QuickCreateProjectDialogProps {
  open: boolean;
  agents: WorkspaceAgent[];
  onClose: () => void;
  onCreated?: (project: ProjectItem) => void;
}

export function QuickCreateProjectDialog({
  open,
  agents,
  onClose,
  onCreated,
}: QuickCreateProjectDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <QuickCreateProjectDialogContent
      agents={agents}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

interface QuickCreateProjectDialogContentProps {
  agents: WorkspaceAgent[];
  onClose: () => void;
  onCreated?: (project: ProjectItem) => void;
}

function QuickCreateProjectDialogContent({
  agents,
  onClose,
  onCreated,
}: QuickCreateProjectDialogContentProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [showDescription, setShowDescription] = useState(false);
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const descInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Fokus otomatis ke kolom nama saat dialog terbuka
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // Tutup dengan tombol Escape saat dialog terbuka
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

  const trimmedName = name.trim();
  const canSubmit = !submitting && trimmedName.length > 0;


  const handleRevealDescription = () => {
    setShowDescription(true);
    requestAnimationFrame(() => {
      descInputRef.current?.focus();
    });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!trimmedName) {
      setErrorMessage("Nama proyek wajib diisi.");
      nameInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const trimmedDesc = description.trim();
      const requestBody: {
        name: string;
        description?: string;
        agentIds: string[];
      } = {
        name: trimmedName,
        agentIds: selectedAgentIds,
      };
      if (trimmedDesc.length > 0) {
        requestBody.description = trimmedDesc;
      }

      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        project?: ProjectItem | null;
        channel_slug?: string | null;
        error?: string;
      };

      if (!res.ok || !payload.project) {
        setErrorMessage(
          payload.error ?? "Gagal membuat proyek baru. Coba lagi sebentar."
        );
        return;
      }

      const createdProject = payload.project;
      let channelSlug =
        createdProject.channel?.slug ?? payload.channel_slug ?? null;

      // Cadangan defensif bila channel_slug belum terbawa di respons POST
      if (!channelSlug) {
        try {
          const listRes = await fetch("/api/projects", { cache: "no-store" });
          if (listRes.ok) {
            const listPayload = (await listRes.json()) as {
              projects?: ProjectItem[];
            };
            const matched = (listPayload.projects ?? []).find(
              (item) => item.id === createdProject.id
            );
            channelSlug = matched?.channel?.slug ?? null;
          }
        } catch {
          // Abaikan, fallback ke /projects
        }
      }

      onCreated?.(createdProject);
      onClose();

      if (channelSlug) {
        router.push(`/channels/${encodeURIComponent(channelSlug)}`);
      } else {
        router.push("/projects");
      }
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-project-dialog-title"
      data-testid="quick-project-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="quick-project-dialog-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              Buat Proyek Baru
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Cukup isi nama proyek. Channel khusus akan dibuat otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup jendela buat proyek"
            data-testid="quick-project-close-btn"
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

        {errorMessage ? (
          <p
            role="alert"
            data-testid="quick-project-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Nama Proyek (wajib) */}
          <div>
            <label
              htmlFor="quick-project-name-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              Nama Proyek
            </label>
            <input
              ref={nameInputRef}
              id="quick-project-name-input"
              data-testid="quick-project-name-input"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Contoh: Redesign Website Klien A"
              maxLength={120}
              required
              disabled={submitting}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          {/* Chip Agent (opsional, bawaan kosong) */}
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Anggota Agent
            </span>
            <div className="mt-1.5">
              <MemberPicker
                options={agents.map((a) => ({
                  id: a.id, name: a.name, slug: a.slug,
                  avatarUrl: a.avatar_url ?? null, brandColor: a.brand_color,
                  subtitle: a.division,
                }))}
                selectedIds={selectedAgentIds}
                onChange={setSelectedAgentIds}
                disabled={submitting}
                placeholder="Pilih anggota agent (opsional)"
                testIdPrefix="quick-project-agent-chip"
              />
            </div>
            <p className="mt-1.5 text-[12px] text-slate-500 dark:text-slate-400">
              Agent bisa ditambah kapan saja lewat Ubah Proyek.
            </p>
          </div>

          {/* Deskripsi opsional (tersembunyi secara bawaan) */}
          <div>
            {!showDescription ? (
              <button
                type="button"
                onClick={handleRevealDescription}
                disabled={submitting}
                data-testid="quick-project-toggle-desc-btn"
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-950 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                </svg>
                <span>Tambah deskripsi</span>
              </button>
            ) : (
              <div>
                <label
                  htmlFor="quick-project-desc-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                >
                  Deskripsi Singkat (opsional)
                </label>
                <textarea
                  ref={descInputRef}
                  id="quick-project-desc-input"
                  data-testid="quick-project-desc-input"
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Tujuan proyek, ruang lingkup singkat, atau catatan penting..."
                  maxLength={1000}
                  disabled={submitting}
                  className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              data-testid="quick-project-cancel-btn"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              data-testid="quick-project-submit-btn"
              className={buttonClasses("primary", "base", "base")}
            >
              {submitting ? "Membuat..." : "Buat Proyek"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
