"use client";

import Link from "next/link";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import type {
  DashboardAttention,
  DashboardOfflineAgent,
} from "@/lib/workspace/dashboard";

interface NeedsAttentionCardProps {
  attention: DashboardAttention;
  offlineAgents?: DashboardOfflineAgent[];
}

interface AttentionChipItem {
  key: "overdue" | "blockers" | "errors" | "unread";
  testId: string;
  label: string;
  count: number;
  href: string;
  tone: "rose" | "amber";
  isAnchor: boolean;
}

const CHIP_TONE_CLASSES: Record<
  "rose" | "amber",
  { link: string; badge: string }
> = {
  rose: {
    link: "border-rose-200 bg-rose-50/80 text-rose-800 hover:border-rose-300 hover:bg-rose-100/90 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:border-rose-700 dark:hover:bg-rose-950/80",
    badge:
      "bg-rose-600 text-white dark:bg-rose-500/90 dark:text-white",
  },
  amber: {
    link: "border-amber-200 bg-amber-50/80 text-amber-900 hover:border-amber-300 hover:bg-amber-100/90 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:border-amber-700 dark:hover:bg-amber-950/80",
    badge:
      "bg-amber-600 text-white dark:bg-amber-500/90 dark:text-slate-950",
  },
};

function formatOfflineAgentDescription(agent: DashboardOfflineAgent): string {
  const displayName = formatAgentDisplayName({
    name: agent.agentName,
    slug: agent.agentSlug,
    platform: agent.agentPlatform,
  });
  if (agent.latestSignalWita) {
    return `${displayName} tidak terhubung, sinyal agent terakhir ${agent.latestSignalWita} WITA`;
  }
  if (agent.reason === "token") {
    return `${displayName} tidak terhubung (token belum aktif)`;
  }
  return `${displayName} tidak terhubung (belum ada sinyal agent)`;
}

export function NeedsAttentionCard({
  attention,
  offlineAgents = [],
}: NeedsAttentionCardProps) {
  const chips: AttentionChipItem[] = [
    {
      key: "overdue",
      testId: "attention-chip-overdue",
      label: "Tugas lewat tenggat",
      count: attention.overdue_tasks,
      href: "/notifications?tab=tugas&filter=overdue",
      tone: "rose",
      isAnchor: false,
    },
    {
      key: "blockers",
      testId: "attention-chip-blockers",
      label: "Hambatan laporan hari ini",
      count: attention.report_blockers,
      href: "#dashboard-blockers-section",
      tone: "rose",
      isAnchor: true,
    },
    {
      key: "errors",
      testId: "attention-chip-errors",
      label: "Error tercatat 24 jam terakhir",
      count: attention.recent_errors_24h,
      href: "/status#status-error",
      tone: "amber",
      isAnchor: false,
    },
    {
      key: "unread",
      testId: "attention-chip-unread",
      label: "Notifikasi belum dibaca",
      count: attention.unread_notifications,
      href: "/notifications",
      tone: "amber",
      isAnchor: false,
    },
  ];

  const visibleChips = chips.filter((chip) => chip.count > 0);
  const needsCount = attention.needs_attention_total;
  const hasAttention = needsCount > 0;
  const hasRoseItem = visibleChips.some((chip) => chip.tone === "rose");

  const cardBorderClass = !hasAttention
    ? "border-[var(--border-subtle)]"
    : hasRoseItem
      ? "border-rose-200/90 dark:border-rose-900/70"
      : "border-amber-200/90 dark:border-amber-900/70";

  return (
    <section
      aria-labelledby="needs-attention-heading"
      data-testid="needs-attention-card"
      className={`flex flex-col rounded-2xl border bg-[var(--bg-card)] p-3.5 shadow-xs sm:p-4 dark:bg-[var(--bg-rail)] ${cardBorderClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3
            id="needs-attention-heading"
            className="text-sm font-bold text-slate-950 dark:text-slate-50"
          >
            Butuh Perhatian
          </h3>
          {needsCount > 0 ? (
            <span
              data-testid="needs-attention-total"
              className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                hasRoseItem
                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/70"
                  : "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70"
              }`}
            >
              {needsCount}
            </span>
          ) : null}
        </div>
        <Link
          href="/notifications"
          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline dark:text-[var(--text-secondary)]"
        >
          Aktivitas ({attention.bell_badge_total})
        </Link>
      </div>

      {!hasAttention ? (
        <p
          data-testid="needs-attention-clear"
          className="mt-3 flex items-center gap-2 text-xs text-[var(--text-secondary)]"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
            aria-hidden="true"
          />
          <span>Semua beres, tidak ada kendala operasional saat ini.</span>
        </p>
      ) : (
        <div className="mt-3 space-y-2.5">
          {offlineAgents.length > 0 ? (
            <div data-testid="attention-chip-agents" className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                Agent Tidak Terhubung ({offlineAgents.length})
              </p>
              <ul className="space-y-1">
                {offlineAgents.map((agent) => (
                  <li key={agent.agentId}>
                    <Link
                      href={`/agents/${agent.agentSlug}`}
                      data-testid={`attention-offline-agent-${agent.agentSlug}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/60 px-2.5 py-1.5 text-xs font-medium text-amber-950 transition-colors hover:border-amber-300 hover:bg-amber-100/70 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:border-amber-700"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-slate-400 dark:bg-slate-500"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatOfflineAgentDescription(agent)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        Periksa
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : attention.offline_agents > 0 ? (
            <Link
              href="/agents"
              data-testid="attention-chip-agents"
              className={`inline-flex min-h-8 max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${CHIP_TONE_CLASSES.amber.link}`}
            >
              <span className="truncate">Agent tidak terhubung</span>
              <span
                className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[12px] font-bold leading-none ${CHIP_TONE_CLASSES.amber.badge}`}
              >
                {attention.offline_agents}
              </span>
            </Link>
          ) : null}

          {visibleChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {visibleChips.map((chip) => {
                const toneClasses = CHIP_TONE_CLASSES[chip.tone];
                const chipClassName = `inline-flex min-h-8 max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${toneClasses.link}`;
                const chipContent = (
                  <>
                    <span className="truncate">{chip.label}</span>
                    <span
                      className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[12px] font-bold leading-none ${toneClasses.badge}`}
                    >
                      {chip.count}
                    </span>
                  </>
                );

                if (chip.isAnchor) {
                  return (
                    <a
                      key={chip.key}
                      href={chip.href}
                      data-testid={chip.testId}
                      className={chipClassName}
                    >
                      {chipContent}
                    </a>
                  );
                }

                return (
                  <Link
                    key={chip.key}
                    href={chip.href}
                    data-testid={chip.testId}
                    className={chipClassName}
                  >
                    {chipContent}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
