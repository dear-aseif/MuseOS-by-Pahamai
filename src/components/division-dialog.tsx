"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AgentDisplayName } from "@/components/agent-display-name";
import { Avatar } from "@/components/ui/avatar";
import { MemberPicker } from "@/components/ui/member-picker";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent, WorkspaceChannel } from "@/lib/workspace/data";
import {
  CHANNEL_DESCRIPTION_MAX_LENGTH,
  CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH,
  CHANNEL_NAME_MAX_LENGTH,
} from "@/lib/workspace/channels";
import { buttonClasses } from "@/components/ui/button";

export interface DivisionSavedPayload {
  channel: WorkspaceChannel;
  memberAgentIds: string[];
  memberRoles: Record<string, string>;
}

interface DivisionDialogProps {
  open: boolean;
  mode: "create" | "edit";
  agents: WorkspaceAgent[];
  initialChannel?: WorkspaceChannel | null;
  initialMemberAgentIds?: string[];
  initialMemberRoles?: Record<string, string>;
  onClose: () => void;
  onSaved?: (payload: DivisionSavedPayload) => void;
}

export function DivisionDialog({
  open,
  mode,
  agents,
  initialChannel = null,
  initialMemberAgentIds = [],
  initialMemberRoles = {},
  onClose,
  onSaved,
}: DivisionDialogProps) {
  if (!open) return null;

  return (
    <DivisionDialogContent
      key={mode === "edit" && initialChannel ? initialChannel.id : "create"}
      mode={mode}
      agents={agents}
      initialChannel={initialChannel}
      initialMemberAgentIds={initialMemberAgentIds}
      initialMemberRoles={initialMemberRoles}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function DivisionDialogContent({
  mode,
  agents,
  initialChannel,
  initialMemberAgentIds,
  initialMemberRoles,
  onClose,
  onSaved,
}: Omit<DivisionDialogProps, "open">) {
  const router = useRouter();
  const [name, setName] = useState(
    mode === "edit" && initialChannel ? initialChannel.name : ""
  );
  const [description, setDescription] = useState(
    mode === "edit" && initialChannel ? (initialChannel.description ?? "") : ""
  );
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>(() => {
    if (mode !== "edit") return [];
    const ids = new Set(initialMemberAgentIds ?? []);
    if (initialChannel?.agent_id) {
      ids.add(initialChannel.agent_id);
    }
    return Array.from(ids);
  });
  const [roleByAgentId, setRoleByAgentId] = useState<Record<string, string>>(
    () => (mode === "edit" ? { ...(initialMemberRoles ?? {}) } : {})
  );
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

  const handleSelectedAgentsChange = (ids: string[]) => {
    setSelectedAgentIds(ids);
    if (errorMessage) setErrorMessage(null);
  };

  const trimmedName = name.trim();
  const canSubmit =
    !submitting && trimmedName.length > 0 && selectedAgentIds.length > 0;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!trimmedName) {
      setErrorMessage("Nama divisi wajib diisi.");
      nameInputRef.current?.focus();
      return;
    }

    if (selectedAgentIds.length === 0) {
      setErrorMessage("Pilih minimal satu agent sebagai anggota divisi.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const membersPayload = selectedAgentIds.map((agentId) => {
        const rawRole = (roleByAgentId[agentId] ?? "").trim();
        return {
          agent_id: agentId,
          role_label: rawRole.length > 0 ? rawRole : null,
        };
      });

      const isEdit = mode === "edit" && initialChannel;
      const endpoint = isEdit
        ? `/api/channels/${encodeURIComponent(initialChannel.slug)}`
        : "/api/channels";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isEdit ? {} : { kind: "division" }),
          name: trimmedName,
          description: description.trim() || null,
          members: membersPayload,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        channel?: WorkspaceChannel;
        member_agent_ids?: string[];
        member_roles?: Record<string, string>;
        error?: string;
      };

      if (!res.ok || !payload.channel) {
        setErrorMessage(
          payload.error ??
            (isEdit
              ? "Gagal menyimpan perubahan divisi."
              : "Gagal membuat divisi baru.")
        );
        return;
      }

      const savedChannel: WorkspaceChannel = {
        ...payload.channel,
        agent:
          payload.channel.agent_id
            ? (agents.find((a) => a.id === payload.channel!.agent_id) ?? null)
            : null,
      };

      onSaved?.({
        channel: savedChannel,
        memberAgentIds: payload.member_agent_ids ?? selectedAgentIds,
        memberRoles: payload.member_roles ?? {},
      });
      onClose();

      if (!isEdit) {
        router.push(`/channels/${encodeURIComponent(savedChannel.slug)}`);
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
      aria-labelledby="division-dialog-title"
      data-testid="division-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="division-dialog-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              {mode === "edit" ? "Ubah Divisi" : "Buat Divisi Baru"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {mode === "edit"
                ? "Atur nama divisi, anggota agent, dan peran masing-masing anggota."
                : "Pilih lebih dari satu agent dan beri peran per anggota sesuai kebutuhan."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup jendela divisi"
            data-testid="division-dialog-close-btn"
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
            data-testid="division-dialog-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="division-name-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              Nama Divisi
            </label>
            <input
              ref={nameInputRef}
              id="division-name-input"
              data-testid="division-name-input"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Contoh: Divisi Konten"
              maxLength={CHANNEL_NAME_MAX_LENGTH}
              required
              disabled={submitting}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          <div>
            <label
              htmlFor="division-description-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              Deskripsi Singkat (opsional)
            </label>
            <textarea
              id="division-description-input"
              data-testid="division-description-input"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Fokus kerja divisi atau catatan singkat..."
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
                options={agents.map((agent) => ({
                  id: agent.id,
                  name: agent.name,
                  slug: agent.slug,
                  avatarUrl: agent.avatar_url ?? null,
                  brandColor: agent.brand_color,
                  subtitle: agent.division,
                }))}
                selectedIds={selectedAgentIds}
                onChange={handleSelectedAgentsChange}
                disabled={submitting}
                testIdPrefix="division-agent-picker"
              />
            </div>

            {selectedAgentIds.length > 0 ? (
              <div className="mt-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    Peran Anggota
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Opsional, bisa dikosongkan
                  </span>
                </div>
                <div className="mt-2 space-y-1.5">
                  {agents
                    .filter((agent) => selectedAgentIds.includes(agent.id))
                    .map((agent) => (
                      <div
                        key={agent.id}
                        data-testid={`division-agent-row-${agent.slug}`}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <Avatar
                          name={getAgentDisplayParts(agent).baseName}
                          avatarUrl={agent.avatar_url ?? null}
                          brandColor={agent.brand_color}
                          size="sm"
                        />
                        <span className="w-36 shrink-0 sm:w-44 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          <AgentDisplayName agent={agent} />
                        </span>
                        <label
                          htmlFor={`division-role-${agent.slug}`}
                          className="sr-only"
                        >
                          Peran {formatAgentDisplayName(agent)} di divisi
                        </label>
                        <input
                          id={`division-role-${agent.slug}`}
                          data-testid={`division-agent-role-${agent.slug}`}
                          type="text"
                          value={roleByAgentId[agent.id] ?? ""}
                          onChange={(event) =>
                            setRoleByAgentId((prev) => ({
                              ...prev,
                              [agent.id]: event.target.value,
                            }))
                          }
                          placeholder="Peran di divisi"
                          maxLength={CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH}
                          disabled={submitting}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
                        />
                      </div>
                    ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              data-testid="division-dialog-cancel-btn"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              data-testid="division-dialog-submit-btn"
              className={buttonClasses("primary", "base", "base")}
            >
              {submitting
                ? "Menyimpan..."
                : mode === "edit"
                  ? "Simpan Divisi"
                  : "Buat Divisi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
