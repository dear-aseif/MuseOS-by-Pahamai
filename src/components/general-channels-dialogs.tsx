"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import type { WorkspaceChannel } from "@/lib/workspace/data";
import { canArchiveGeneralChannel } from "@/lib/workspace/sidebar-order";

interface ArchivedChannelRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "general" | "division" | "project" | "dm";
  agent_id: string | null;
  project_id: string | null;
  owner_only_write?: boolean;
  archived_at?: string | null;
  updated_at?: string | null;
}

interface ArchiveGeneralChannelDialogProps {
  channel: WorkspaceChannel | null;
  onClose: () => void;
  onArchived: (channel: WorkspaceChannel) => void;
}

export function ArchiveGeneralChannelDialog({
  channel,
  onClose,
  onArchived,
}: ArchiveGeneralChannelDialogProps) {
  if (!channel) return null;

  return (
    <ArchiveGeneralChannelDialogContent
      key={channel.id}
      channel={channel}
      onClose={onClose}
      onArchived={onArchived}
    />
  );
}

function ArchiveGeneralChannelDialogContent({
  channel,
  onClose,
  onArchived,
}: {
  channel: WorkspaceChannel;
  onClose: () => void;
  onArchived: (channel: WorkspaceChannel) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

  const handleConfirm = async () => {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/channels/${encodeURIComponent(channel.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_archived: true }),
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(
          payload.error ?? "Gagal mengarsipkan kanal. Coba lagi sebentar."
        );
        return;
      }
      onArchived(channel);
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
      aria-labelledby="archive-channel-dialog-title"
      data-testid="archive-channel-confirm-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <h2
          id="archive-channel-dialog-title"
          className="text-base font-bold text-slate-950 dark:text-slate-50"
        >
          Hapus Kanal #{channel.slug}?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Kanal{" "}
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {channel.name}
          </span>{" "}
          yang dihapus akan diarsipkan dan disembunyikan dari sidebar. Riwayat pesan
          tidak hilang selamanya dan kanal ini bisa dikembalikan kapan saja melalui
          menu Kelola di bagian Umum.
        </p>

        {errorMessage ? (
          <p
            role="alert"
            data-testid="archive-channel-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            data-testid="archive-channel-cancel-btn"
            className={buttonClasses("secondary", "base", "base")}
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            data-testid="archive-channel-confirm-btn"
            className={buttonClasses("destructive", "base", "base")}
          >
            {submitting ? "Mengarsipkan..." : "Hapus Kanal"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ManageGeneralChannelsDialogProps {
  open: boolean;
  activeGeneralChannels: WorkspaceChannel[];
  onClose: () => void;
  onRequestArchive: (channel: WorkspaceChannel) => void;
  onRestored: (channel: WorkspaceChannel) => void;
}

export function ManageGeneralChannelsDialog({
  open,
  activeGeneralChannels,
  onClose,
  onRequestArchive,
  onRestored,
}: ManageGeneralChannelsDialogProps) {
  if (!open) return null;

  return (
    <ManageGeneralChannelsDialogContent
      activeGeneralChannels={activeGeneralChannels}
      onClose={onClose}
      onRequestArchive={onRequestArchive}
      onRestored={onRestored}
    />
  );
}

function ManageGeneralChannelsDialogContent({
  activeGeneralChannels,
  onClose,
  onRequestArchive,
  onRestored,
}: Omit<ManageGeneralChannelsDialogProps, "open">) {
  const [archivedChannels, setArchivedChannels] = useState<ArchivedChannelRow[]>(
    []
  );
  const [loading, setLoading] = useState(true);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetch("/api/channels?kind=general&archived=1", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          channels?: ArchivedChannelRow[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setErrorMessage(data.error ?? "Gagal memuat daftar kanal terarsip.");
          return;
        }
        setArchivedChannels(Array.isArray(data.channels) ? data.channels : []);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Tidak dapat terhubung ke server.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busySlug) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [busySlug, onClose]);

  const customActiveChannels = activeGeneralChannels.filter((ch) =>
    canArchiveGeneralChannel(ch)
  );

  const handleRestore = async (row: ArchivedChannelRow) => {
    setBusySlug(row.slug);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/channels/${encodeURIComponent(row.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_archived: false }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        channel?: WorkspaceChannel;
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(payload.error ?? "Gagal memulihkan kanal.");
        return;
      }
      setArchivedChannels((prev) => prev.filter((item) => item.id !== row.id));
      onRestored({
        id: row.id,
        slug: row.slug,
        name: payload.channel?.name ?? row.name,
        description: payload.channel?.description ?? row.description,
        kind: "general",
        agent_id: row.agent_id,
        project_id: row.project_id,
        owner_only_write: Boolean(row.owner_only_write),
        agent: null,
      });
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server.");
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-general-channels-title"
      data-testid="manage-general-channels-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busySlug) {
          onClose();
        }
      }}
    >
      <div className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="manage-general-channels-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              Kelola Kanal Umum
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Kanal bawaan sistem tidak dapat dihapus. Kanal buatan Anda yang dihapus
              tersimpan di daftar arsip dan bisa dipulihkan kembali.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busySlug)}
            aria-label="Tutup kelola kanal umum"
            data-testid="manage-general-close-btn"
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
            data-testid="manage-general-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <div className="mt-4 space-y-5">
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Kanal Buatan Aktif
            </h3>
            {customActiveChannels.length > 0 ? (
              <ul
                className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800"
                data-testid="manage-general-active-list"
              >
                {customActiveChannels.map((ch) => (
                  <li
                    key={ch.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        #{ch.slug}
                      </p>
                      {ch.description ? (
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {ch.description}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestArchive(ch);
                      }}
                      data-testid={`manage-general-archive-btn-${ch.slug}`}
                      className={buttonClasses("secondary-destructive", "sm")}
                    >
                      Hapus
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Belum ada kanal buatan aktif di bagian Umum.
              </p>
            )}
          </section>

          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Kanal Terarsip
            </h3>
            {loading ? (
              <p className="mt-2 text-xs text-slate-400">Memuat daftar arsip...</p>
            ) : archivedChannels.length > 0 ? (
              <ul
                className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800"
                data-testid="manage-general-archived-list"
              >
                {archivedChannels.map((row) => (
                  <li
                    key={row.id}
                    data-testid={`archived-general-row-${row.slug}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-700 dark:text-slate-200">
                        #{row.slug}
                      </p>
                      {row.description ? (
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {row.description}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busySlug === row.slug}
                      onClick={() => void handleRestore(row)}
                      data-testid={`restore-general-channel-btn-${row.slug}`}
                      className={buttonClasses("secondary", "sm")}
                    >
                      {busySlug === row.slug ? "Memulihkan..." : "Pulihkan"}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p
                className="mt-2 text-xs text-slate-500 dark:text-slate-400"
                data-testid="manage-general-archived-empty"
              >
                Belum ada kanal umum yang diarsipkan.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
