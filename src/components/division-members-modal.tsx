"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AgentDisplayName } from "@/components/agent-display-name";
import { UserAvatar } from "@/components/user-avatar";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent, WorkspaceChannel } from "@/lib/workspace/data";
import { CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH } from "@/lib/workspace/channels";
import { buttonClasses } from "@/components/ui/button";

interface DivisionMembersModalProps {
  channel: WorkspaceChannel | null;
  agents: WorkspaceAgent[];
  initialMemberAgentIds: string[];
  initialMemberRoles: Record<string, string>;
  onClose: () => void;
  onSaved: (payload: {
    channelId: string;
    memberAgentIds: string[];
    memberRoles: Record<string, string>;
  }) => void;
}

export function DivisionMembersModal({
  channel,
  agents,
  initialMemberAgentIds,
  initialMemberRoles,
  onClose,
  onSaved,
}: DivisionMembersModalProps) {
  if (!channel) return null;

  return (
    <DivisionMembersModalContent
      key={channel.id}
      channel={channel}
      agents={agents}
      initialMemberAgentIds={initialMemberAgentIds}
      initialMemberRoles={initialMemberRoles}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function DivisionMembersModalContent({
  channel,
  agents,
  initialMemberAgentIds,
  initialMemberRoles,
  onClose,
  onSaved,
}: Omit<DivisionMembersModalProps, "channel"> & { channel: WorkspaceChannel }) {
  const router = useRouter();
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>(() => {
    const ids = new Set(initialMemberAgentIds);
    if (channel.agent_id) {
      ids.add(channel.agent_id);
    }
    return Array.from(ids);
  });
  const [roleByAgentId, setRoleByAgentId] = useState<Record<string, string>>(
    () => ({ ...initialMemberRoles })
  );
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  const toggleAgent = (agentId: string) => {
    setSelectedAgentIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId]
    );
    if (errorMessage) setErrorMessage(null);
  };

  const handleDone = async () => {
    if (selectedAgentIds.length === 0) {
      setErrorMessage("Pilih minimal satu agent untuk divisi ini.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    try {
      const members = selectedAgentIds.map((agentId) => {
        const trimmedRole = (roleByAgentId[agentId] ?? "").trim();
        return {
          agent_id: agentId,
          role_label: trimmedRole.length > 0 ? trimmedRole : null,
        };
      });

      const res = await fetch(
        `/api/channels/${encodeURIComponent(channel.slug)}/members`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ members }),
        }
      );

      const payload = (await res.json().catch(() => ({}))) as {
        member_agent_ids?: string[];
        member_roles?: Record<string, string>;
        error?: string;
      };

      if (!res.ok) {
        setErrorMessage(
          payload.error ?? "Gagal menyimpan anggota divisi. Coba lagi sebentar."
        );
        return;
      }

      onSaved({
        channelId: channel.id,
        memberAgentIds: payload.member_agent_ids ?? selectedAgentIds,
        memberRoles: payload.member_roles ?? {},
      });
      onClose();
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[1px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="division-members-modal-title"
      data-testid="division-members-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="division-members-modal-title"
              className="text-base font-bold text-slate-950 dark:text-slate-50"
            >
              Tambah Anggota Divisi
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Pilih agent yang menjadi anggota #{channel.name}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Tutup jendela anggota divisi"
            data-testid="division-members-close-btn"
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
            data-testid="division-members-error"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {errorMessage}
          </p>
        ) : null}

        <div className="mt-4 space-y-2">
          {agents.map((agent) => {
            const selected = selectedAgentIds.includes(agent.id);
            return (
              <div
                key={agent.id}
                data-testid={`division-members-item-${agent.slug}`}
                className={`rounded-xl border p-2.5 transition-colors ${
                  selected
                    ? "border-slate-900 bg-slate-50 dark:border-slate-200 dark:bg-slate-800/60"
                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleAgent(agent.id)}
                    disabled={saving}
                    data-testid={`division-members-checkbox-${agent.slug}`}
                    className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500 dark:border-slate-600 dark:bg-slate-900"
                  />
                  <UserAvatar
                    name={getAgentDisplayParts(agent).baseName}
                    avatarUrl={agent.avatar_url ?? null}
                    brandColor={agent.brand_color}
                    sizeClassName="h-6 w-6 text-[11px]"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <AgentDisplayName agent={agent} />
                    </span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {agent.division}
                    </span>
                  </div>
                </label>

                {selected ? (
                  <div className="mt-2 pl-6">
                    <label
                      htmlFor={`division-members-role-${agent.slug}`}
                      className="sr-only"
                    >
                      Peran {formatAgentDisplayName(agent)}
                    </label>
                    <input
                      id={`division-members-role-${agent.slug}`}
                      data-testid={`division-members-role-${agent.slug}`}
                      type="text"
                      value={roleByAgentId[agent.id] ?? ""}
                      onChange={(event) =>
                        setRoleByAgentId((prev) => ({
                          ...prev,
                          [agent.id]: event.target.value,
                        }))
                      }
                      placeholder="Peran di divisi (opsional)"
                      maxLength={CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH}
                      disabled={saving}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            data-testid="division-members-cancel-btn"
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleDone()}
            disabled={saving || selectedAgentIds.length === 0}
            data-testid="division-members-done-btn"
            className={buttonClasses("primary", "base", "base")}
          >
            {saving ? "Menyimpan..." : "Selesai"}
          </button>
        </div>
      </div>
    </div>
  );
}
