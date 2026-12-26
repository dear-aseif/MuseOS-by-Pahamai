"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DivisionDialog } from "@/components/division-dialog";
import { DivisionMembersModal } from "@/components/division-members-modal";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent, WorkspaceChannel } from "@/lib/workspace/data";

export interface DivisionRow {
  channel: WorkspaceChannel;
  memberAgentIds: string[];
  memberRoles: Record<string, string>;
  archived: boolean;
}

export function DivisionsManager({
  divisions,
  agents,
  isOwner,
}: {
  divisions: DivisionRow[];
  agents: WorkspaceAgent[];
  isOwner: boolean;
}) {
  const router = useRouter();
  const [editTarget, setEditTarget] = useState<DivisionRow | null>(null);
  const [membersTarget, setMembersTarget] = useState<DivisionRow | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function setArchived(row: DivisionRow, archived: boolean) {
    setBusySlug(row.channel.slug);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/channels/${row.channel.slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_archived: archived }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMessage(payload?.error ?? "Gagal mengubah arsip divisi.");
        return;
      }
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
    } finally {
      setBusySlug(null);
    }
  }

  const active = divisions.filter((d) => !d.archived);
  const archived = divisions.filter((d) => d.archived);

  function renderRow(row: DivisionRow) {
    const memberNames = row.memberAgentIds
      .map((id) => {
        const matched = agents.find((a) => a.id === id);
        return matched ? formatAgentDisplayName(matched) : null;
      })
      .filter(Boolean)
      .join(", ");
    return (
      <li
        key={row.channel.id}
        data-testid={`division-manage-row-${row.channel.slug}`}
        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
      >
        <div className="min-w-0 flex-1">
          {row.archived ? (
            <p className="truncate font-medium text-[var(--text-muted)]">{row.channel.name}</p>
          ) : (
            <Link
              href={`/channels/${row.channel.slug}`}
              className="truncate font-medium text-[var(--text-primary)] hover:underline"
            >
              {row.channel.name}
            </Link>
          )}
          <p className="truncate text-sm text-[var(--text-muted)]">
            {row.memberAgentIds.length} anggota
            {memberNames ? `: ${memberNames}` : ""}
            {" · Proyek: belum terhubung ke divisi"}
          </p>
          {row.channel.description ? (
            <p className="truncate text-sm text-[var(--text-muted)]">{row.channel.description}</p>
          ) : null}
        </div>
        {isOwner ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {!row.archived ? (
              <>
                <button type="button" onClick={() => setEditTarget(row)} className={buttonClasses("secondary", "sm")}>
                  Sunting
                </button>
                <button type="button" onClick={() => setMembersTarget(row)} className={buttonClasses("secondary", "sm")}>
                  Anggota
                </button>
                <button
                  type="button"
                  disabled={busySlug === row.channel.slug}
                  onClick={() => void setArchived(row, true)}
                  className={buttonClasses("secondary-destructive", "sm")}
                >
                  Arsipkan
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busySlug === row.channel.slug}
                onClick={() => void setArchived(row, false)}
                className={buttonClasses("secondary", "sm")}
              >
                Pulihkan
              </button>
            )}
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-6 pb-12"
      data-testid="divisions-page"
    >
      <PageHeader
        testId="divisions-page-header"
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
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="3.5" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16.5 3.63a3.5 3.5 0 0 1 0 6.74" />
          </svg>
        }
        title="Kelola Divisi"
        description="Divisi adalah rumah tim: kanal diskusinya di sini. Proyek belum terhubung ke divisi, hubungan itu fase berikutnya. Arsipkan menyembunyikan divisi dari sidebar, riwayat pesannya tetap tersimpan dan bisa dipulihkan."
      />
      {errorMessage ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200">
          {errorMessage}
        </p>
      ) : null}
      <ul className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)]">
        {active.length > 0 ? active.map(renderRow) : (
          <li className="px-4 py-5 text-sm text-[var(--text-muted)]">Belum ada divisi.</li>
        )}
      </ul>
      {archived.length > 0 ? (
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Arsip</h2>
          <ul className="mt-2 divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] dark:bg-[var(--bg-rail)]">
            {archived.map(renderRow)}
          </ul>
        </div>
      ) : null}
      <DivisionDialog
        open={Boolean(editTarget)}
        mode="edit"
        agents={agents}
        initialChannel={editTarget?.channel ?? null}
        initialMemberAgentIds={editTarget?.memberAgentIds ?? []}
        initialMemberRoles={editTarget?.memberRoles ?? {}}
        onClose={() => setEditTarget(null)}
        onSaved={() => {
          setEditTarget(null);
          router.refresh();
        }}
      />
      <DivisionMembersModal
        channel={membersTarget?.channel ?? null}
        agents={agents}
        initialMemberAgentIds={membersTarget?.memberAgentIds ?? []}
        initialMemberRoles={membersTarget?.memberRoles ?? {}}
        onClose={() => setMembersTarget(null)}
        onSaved={() => {
          setMembersTarget(null);
          router.refresh();
        }}
      />
    </div>
  );
}
