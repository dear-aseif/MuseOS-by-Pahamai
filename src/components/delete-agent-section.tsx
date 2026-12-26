"use client";

import { buttonClasses } from "@/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  previewDisabledProps,
  useAppRouter,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";

interface DeleteAgentSectionProps {
  agent: {
    id: string;
    slug: string;
    name: string;
    platform?: string | null;
    is_orchestrator: boolean;
  };
}

interface DeleteAgentResponse {
  deleted?: boolean;
  mode?: "deleted" | "deactivated";
  agent?: {
    id: string;
    name: string;
    previous_slug: string;
    archived_slug: string | null;
  };
  message?: string;
  error?: string;
}

export function DeleteAgentSection({ agent }: DeleteAgentSectionProps) {
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openButtonRef = useRef<HTMLButtonElement | null>(null);
  const slugInputRef = useRef<HTMLInputElement | null>(null);

  const agentDisplayName = formatAgentDisplayName(agent);
  const isSlugExactMatch = confirmSlug === agent.slug;

  const openModal = () => {
    if (agent.is_orchestrator || isPreview) return;
    setConfirmSlug("");
    setErrorMsg(null);
    setModalOpen(true);
  };

  const closeModal = useCallback(() => {
    if (submitting) return;
    setModalOpen(false);
    setConfirmSlug("");
    setErrorMsg(null);
    requestAnimationFrame(() => {
      openButtonRef.current?.focus();
    });
  }, [submitting]);

  useEffect(() => {
    if (!modalOpen) return;

    const frame = requestAnimationFrame(() => {
      slugInputRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        closeModal();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [modalOpen, submitting, closeModal]);

  async function handleConfirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (agent.is_orchestrator || isPreview || !isSlugExactMatch || submitting) {
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch(
        `/api/agents/${encodeURIComponent(agent.slug)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm_slug: confirmSlug }),
        }
      );

      let data: DeleteAgentResponse = {};
      try {
        data = (await res.json()) as DeleteAgentResponse;
      } catch {
        data = {};
      }

      if (!res.ok || !data.deleted) {
        setErrorMsg(data.error ?? "Gagal menghapus agent.");
        setSubmitting(false);
        return;
      }

      const params = new URLSearchParams({
        dihapus: "1",
        nama: data.agent?.name ?? agent.name,
        slug: data.agent?.previous_slug ?? agent.slug,
        mode: data.mode ?? "deleted",
      });

      router.replace(`/agents?${params.toString()}`);
      router.refresh();
    } catch {
      setErrorMsg("Gangguan jaringan saat menghapus agent. Coba lagi.");
      setSubmitting(false);
    }
  }

  return (
    <>
      <section
        aria-labelledby="zona-berbahaya-hapus-agent-heading"
        data-testid="agent-danger-zone"
        className="mt-10 rounded-2xl border border-rose-200 bg-rose-50/40 p-5 shadow-xs sm:p-6 dark:border-rose-900/70 dark:bg-rose-950/20"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="zona-berbahaya-hapus-agent-heading"
              className="text-base font-bold text-rose-900 sm:text-lg dark:text-rose-200"
            >
              Zona Berbahaya
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-rose-800/90 sm:text-sm dark:text-rose-300/90">
              Hapus agent ini dari ruang kerja MuseOS. Aksi ini hanya tersedia
              untuk Owner dan tidak bisa dibatalkan begitu selesai.
            </p>
          </div>

          {agent.is_orchestrator ? (
            <button
              type="button"
              disabled
              data-testid="open-delete-agent-btn"
              className="inline-flex min-h-9 shrink-0 cursor-not-allowed items-center justify-center rounded-lg border border-rose-200 bg-white/70 px-3.5 text-sm font-semibold text-rose-400 dark:border-rose-900/60 dark:bg-slate-900/60 dark:text-rose-500"
            >
              Hapus Agent
            </button>
          ) : (
            <button
              ref={openButtonRef}
              type="button"
              onClick={openModal}
              {...previewDisabledProps(isPreview)}
              data-testid="open-delete-agent-btn"
              className={buttonClasses("secondary-destructive")}
            >
              Hapus Agent
            </button>
          )}
        </div>

        {agent.is_orchestrator ? (
          <div
            data-testid="orchestrator-delete-blocked"
            className="mt-4 rounded-xl border border-rose-200/80 bg-white/80 px-4 py-3 text-xs leading-relaxed text-rose-900 sm:text-sm dark:border-rose-900/60 dark:bg-slate-900/70 dark:text-rose-200"
          >
            Agent orkestrator ({agentDisplayName}) tidak boleh dihapus karena berperan
            mengatur koordinasi tim.
          </div>
        ) : null}
      </section>

      {modalOpen && !agent.is_orchestrator ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-agent-modal-title"
          aria-describedby="delete-agent-modal-desc"
          data-testid="delete-agent-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              closeModal();
            }
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-rose-200/90 bg-white shadow-2xl dark:border-rose-900/70 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 sm:px-6 dark:border-slate-800">
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900/70 dark:bg-rose-950/60 dark:text-rose-400"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    className="h-5 w-5"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                    />
                  </svg>
                </span>
                <div className="min-w-0">
                  <h2
                    id="delete-agent-modal-title"
                    className="text-base font-bold text-slate-950 sm:text-lg dark:text-slate-50"
                  >
                    Hapus Agent {agentDisplayName}?
                  </h2>
                  <p
                    id="delete-agent-modal-desc"
                    className="mt-0.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-400"
                  >
                    Aksi ini permanen dan tidak bisa dibatalkan. Pastikan Anda
                    yakin sebelum melanjutkan.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeModal}
                disabled={submitting}
                aria-label="Tutup peringatan hapus agent"
                data-testid="close-delete-agent-modal-btn"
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

            <form
              onSubmit={handleConfirmDelete}
              data-testid="delete-agent-confirm-panel"
              className="px-5 py-4 sm:px-6 sm:py-5"
            >
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 dark:border-rose-900/70 dark:bg-rose-950/35">
                <p className="text-xs font-semibold text-rose-900 sm:text-sm dark:text-rose-200">
                  Dampak penghapusan agent ini:
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-rose-900/90 sm:text-sm dark:text-rose-200/90">
                  <li>Semua token API milik {agentDisplayName} akan dicabut.</li>
                  <li>
                    Akun operator akan dinonaktifkan sehingga tidak bisa masuk
                    lagi.
                  </li>
                  <li>
                    Keanggotaan kanal milik agent dan operatornya akan dilepas.
                  </li>
                  <li>
                    Agent akan hilang dari daftar agent. Riwayat pesan tetap
                    disimpan dan agent lain tidak disentuh.
                  </li>
                </ul>
              </div>

              <div className="mt-4">
                <label
                  htmlFor="delete-agent-slug-input"
                  className="block text-xs font-medium text-slate-800 sm:text-sm dark:text-slate-200"
                >
                  Untuk melanjutkan, ketik slug agent persis seperti tertulis:{" "}
                  <code
                    data-testid="delete-agent-expected-slug"
                    className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-xs font-bold text-rose-900 dark:bg-rose-950 dark:text-rose-200"
                  >
                    {agent.slug}
                  </code>
                </label>

                <input
                  ref={slugInputRef}
                  id="delete-agent-slug-input"
                  type="text"
                  value={confirmSlug}
                  onChange={(e) => {
                    setConfirmSlug(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder={agent.slug}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={submitting}
                  data-testid="delete-agent-slug-input"
                  className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-950 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:placeholder:text-slate-500"
                />

                {confirmSlug.length > 0 && !isSlugExactMatch ? (
                  <p
                    data-testid="delete-agent-slug-mismatch-hint"
                    className="mt-1.5 text-xs text-rose-700 dark:text-rose-300"
                  >
                    Slug belum cocok. Ketik{" "}
                    <span className="font-mono font-semibold">
                      {agent.slug}
                    </span>{" "}
                    persis sama.
                  </p>
                ) : null}
              </div>

              {errorMsg ? (
                <div
                  role="alert"
                  data-testid="delete-agent-error"
                  className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                >
                  {errorMsg}
                </div>
              ) : null}

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={closeModal}
                  data-testid="cancel-delete-agent-btn"
                  className={buttonClasses("secondary")}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!isSlugExactMatch || submitting}
                  data-testid="confirm-delete-agent-btn"
                  className={buttonClasses("destructive")}
                >
                  {submitting ? "Menghapus..." : "Hapus Agent Sekarang"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
