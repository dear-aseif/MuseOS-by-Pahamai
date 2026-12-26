"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  previewDisabledProps,
  useAppRouter,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { buttonClasses } from "@/components/ui/button";
import { AGENT_NAME_MAX_LENGTH } from "@/lib/workspace/agent-registration";

interface RenameAgentButtonProps {
  slug: string;
  currentName: string;
}

/**
 * Tombol dan dialog sederhana Ganti Nama agent (khusus Owner di halaman detail).
 * Hanya nama tampilan dan nama operator pendamping ("Operator <Nama>") yang berubah;
 * slug dan platform tetap sama.
 */
export function RenameAgentButton({
  slug,
  currentName,
}: RenameAgentButtonProps) {
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(currentName);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openModal = useCallback(() => {
    if (isPreview) return;
    setName(currentName);
    setErrorMsg(null);
    setOpen(true);
  }, [currentName, isPreview]);

  const closeModal = useCallback(() => {
    if (submitting) return;
    setOpen(false);
    setErrorMsg(null);
  }, [submitting]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closeModal]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);

    const cleaned = name.replace(/\s+/g, " ").trim();
    if (!cleaned) {
      setErrorMsg("Nama baru wajib diisi.");
      inputRef.current?.focus();
      return;
    }
    if (cleaned.length > AGENT_NAME_MAX_LENGTH) {
      setErrorMsg(`Nama agent maksimal ${AGENT_NAME_MAX_LENGTH} karakter.`);
      inputRef.current?.focus();
      return;
    }
    if (cleaned === currentName.trim()) {
      setOpen(false);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Gagal mengganti nama agent.");
        return;
      }

      setOpen(false);
      router.refresh();
    } catch {
      setErrorMsg("Gangguan jaringan saat mengganti nama agent.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        {...previewDisabledProps(isPreview)}
        onClick={openModal}
        data-testid="agent-rename-open-btn"
        className="inline-flex h-8 min-h-8 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        Ganti Nama
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-agent-modal-title"
          data-testid="rename-agent-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h2
              id="rename-agent-modal-title"
              className="text-lg font-semibold text-slate-950 dark:text-slate-50"
            >
              Ganti Nama Agent
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Hanya nama tampilan dan nama operator pendamping yang berubah.
              Slug <span className="font-mono">@{slug}</span> dan platform tetap
              sama.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              {errorMsg ? (
                <p
                  role="alert"
                  data-testid="rename-agent-error"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                >
                  {errorMsg}
                </p>
              ) : null}

              <div>
                <label
                  htmlFor="rename-agent-input"
                  className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                >
                  Nama baru
                </label>
                <input
                  ref={inputRef}
                  id="rename-agent-input"
                  data-testid="rename-agent-input"
                  type="text"
                  maxLength={AGENT_NAME_MAX_LENGTH}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="Contoh: Leo"
                  className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  data-testid="rename-agent-cancel-btn"
                  className={buttonClasses("ghost")}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="rename-agent-submit-btn"
                  className={buttonClasses("primary")}
                >
                  {submitting ? "Menyimpan..." : "Simpan Nama"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
