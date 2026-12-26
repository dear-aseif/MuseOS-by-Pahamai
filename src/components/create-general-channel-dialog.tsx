"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MemberPicker } from "@/components/ui/member-picker";
import type { WorkspaceAgent, WorkspaceChannel } from "@/lib/workspace/data";
import {
  CHANNEL_DESCRIPTION_MAX_LENGTH,
  CHANNEL_NAME_MAX_LENGTH,
} from "@/lib/workspace/channels";
import { buttonClasses } from "@/components/ui/button";

interface CreateGeneralChannelDialogProps {
  open: boolean;
  agents: WorkspaceAgent[];
  onClose: () => void;
  onCreated?: (payload: {
    channel: WorkspaceChannel;
    memberAgentIds: string[];
  }) => void;
}

export function CreateGeneralChannelDialog({
  open,
  agents,
  onClose,
  onCreated,
}: CreateGeneralChannelDialogProps) {
  if (!open) return null;

  return (
    <CreateGeneralChannelDialogContent
      agents={agents}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function CreateGeneralChannelDialogContent({
  agents,
  onClose,
  onCreated,
}: Omit<CreateGeneralChannelDialogProps, "open">) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>(() =>
    agents.map((a) => a.id)
  );
  const [ownerOnlyWrite, setOwnerOnlyWrite] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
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


  const trimmedName = name.trim();
  const canSubmit = !submitting && trimmedName.length > 0;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!trimmedName) {
      setErrorMessage("Nama kanal wajib diisi.");
      nameInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "general",
          name: trimmedName,
          description: description.trim() || null,
          agent_ids: selectedAgentIds,
          owner_only_write: ownerOnlyWrite,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        channel?: WorkspaceChannel;
        member_agent_ids?: string[];
        error?: string;
      };

      if (!res.ok || !payload.channel) {
        setErrorMessage(
          payload.error ?? "Gagal membuat kanal umum baru. Coba lagi sebentar."
        );
        return;
      }

      const createdChannel: WorkspaceChannel = {
        ...payload.channel,
        owner_only_write: Boolean(payload.channel.owner_only_write),
        agent: null,
      };

      onCreated?.({
        channel: createdChannel,
        memberAgentIds: payload.member_agent_ids ?? selectedAgentIds,
      });
      onClose();
      router.push(`/channels/${encodeURIComponent(createdChannel.slug)}`);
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
      aria-labelledby="general-channel-dialog-title"
      data-testid="create-general-channel-dialog"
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
              id="general-channel-dialog-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              Buat Kanal Umum Baru
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Buat kanal informasi bersama seperti rules atau panduan pemula.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup jendela buat kanal umum"
            data-testid="general-channel-close-btn"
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
            data-testid="general-channel-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="general-channel-name-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              Nama Kanal
            </label>
            <input
              ref={nameInputRef}
              id="general-channel-name-input"
              data-testid="general-channel-name-input"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Contoh: rules atau panduan-pemula"
              maxLength={CHANNEL_NAME_MAX_LENGTH}
              required
              disabled={submitting}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          <div>
            <label
              htmlFor="general-channel-description-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              Deskripsi Singkat (opsional)
            </label>
            <textarea
              id="general-channel-description-input"
              data-testid="general-channel-description-input"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Aturan kerja, panduan awal, atau informasi penting tim..."
              maxLength={CHANNEL_DESCRIPTION_MAX_LENGTH}
              disabled={submitting}
              className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Pilih Anggota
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
                testIdPrefix="general-channel-agent-chip"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <input
              type="checkbox"
              checked={ownerOnlyWrite}
              onChange={(event) => setOwnerOnlyWrite(event.target.checked)}
              disabled={submitting}
              data-testid="general-channel-owner-only-checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-slate-900 focus:ring-slate-500 dark:border-slate-600 dark:bg-slate-900"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hanya Owner yang bisa menulis
              </span>
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                Anggota terpilih tetap bisa membaca isi kanal, tetapi tidak bisa
                mengirim pesan baru.
              </span>
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              data-testid="general-channel-cancel-btn"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              data-testid="general-channel-submit-btn"
              className={buttonClasses("primary", "base", "base")}
            >
              {submitting ? "Membuat..." : "Buat Kanal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
