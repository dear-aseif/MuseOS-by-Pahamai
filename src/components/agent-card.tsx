import { AgentDisplayName } from "@/components/agent-display-name";
import { AvatarChangeOverlay } from "@/components/avatar-upload-button";
import { RenameAgentButton } from "@/components/rename-agent-button";
import { UserAvatar } from "@/components/user-avatar";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";
import type { AgentActivityState } from "@/lib/workspace/channel-activity";
import type {
  AgentDisplayStatus,
  AgentHealthItem,
} from "@/lib/workspace/agent-health";
import { agentDisplayStatusLabel } from "@/lib/workspace/agent-status";
import type { AgentRow } from "@/types/database";

interface AgentCardProps {
  agent: AgentRow;
  avatarUrl?: string | null;
  /** Bila diisi, avatar di kartu bisa diklik untuk diganti manual oleh
   * Owner dengan lapisan Change saat di-hover. */
  avatarChangeSlug?: string;
  /** Bila diisi (halaman detail), status kesehatan terpadu di kartu yang
   * sama: status kanan atas dan tiga kolom Token, Operator, Laporan
   * Terakhir di bawah garis pemisah. */
  health?: AgentHealthItem | null;
  healthError?: string | null;
  lastReportDateLabel?: string | null;
  /** Sembunyikan label platform pada nama, untuk halaman detail yang
   * judulnya sudah menyebut nama lengkap dengan platform. */
  hidePlatform?: boolean;
  /** Sembunyikan slug @... pada kartu ringkasan di halaman Semua Agent. */
  hideSlug?: boolean;
  /** Tampilkan tombol Ganti Nama (khusus Owner di halaman detail agent). */
  canRename?: boolean;
}

const STATUS_STYLE: Record<
  AgentDisplayStatus,
  { textClass: string; dotClass: string }
> = {
  working: {
    textClass: "text-emerald-700 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  standby: {
    textClass: "text-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
  disconnected: {
    textClass: "text-[var(--text-muted)] dark:text-[var(--text-secondary)]",
    dotClass: "bg-slate-400 dark:bg-slate-500",
  },
};

const ACTIVITY_STATE_LABEL: Record<AgentActivityState, string> = {
  reading: "Membaca",
  working: "Bekerja",
  idle: "Diam",
};

export function AgentCard({
  agent,
  avatarUrl,
  avatarChangeSlug,
  health,
  healthError,
  lastReportDateLabel,
  hidePlatform = false,
  hideSlug = false,
  canRename = false,
}: AgentCardProps) {
  const isOfflineToken = health?.status === "offline" && health.reason === "token";
  const { baseName } = getAgentDisplayParts(agent);
  const status = health ? STATUS_STYLE[health.displayStatus] : null;

  return (
    <article
      data-testid={health ? `agent-health-card-${agent.slug}` : undefined}
      className="flex h-full flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-xs transition-shadow hover:shadow-sm sm:p-6 dark:bg-[var(--bg-rail)]"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-4">
            {avatarChangeSlug ? (
              <AvatarChangeOverlay
                name={baseName}
                avatarUrl={avatarUrl ?? null}
                brandColor={agent.brand_color}
                agentSlug={avatarChangeSlug}
                sizeClassName="h-14 w-14 text-lg"
                testId={`agent-card-avatar-change-${agent.slug}`}
              />
            ) : (
              <UserAvatar
                name={baseName}
                avatarUrl={avatarUrl}
                brandColor={agent.brand_color}
                sizeClassName="h-14 w-14 text-lg"
                roundedClassName="rounded-full"
                className="shadow-xs"
                testId={`agent-card-avatar-${agent.slug}`}
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                  {hidePlatform ? baseName : <AgentDisplayName agent={agent} />}
                </h3>
                {!hideSlug ? (
                  <span
                    data-testid={`agent-card-slug-${agent.slug}`}
                    className="text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                  >
                    @{agent.slug}
                  </span>
                ) : null}
                {agent.is_orchestrator ? (
                  <span className="shrink-0 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] dark:border-slate-700 dark:text-slate-300">
                    Calon Orchestrator
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                {agent.division}
              </p>
              {health && status ? (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                  <span
                    data-testid={`agent-health-status-${agent.slug}`}
                    data-status={health.displayStatus}
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${status.textClass}`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${status.dotClass}`}
                      aria-hidden="true"
                    />
                    {agentDisplayStatusLabel(health.displayStatus)}
                  </span>
                  <span>
                    {health.latestSignalWita
                      ? `sinyal agent terakhir ${health.latestSignalWita}`
                      : "belum ada sinyal agent"}
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          {canRename ? (
            <RenameAgentButton slug={agent.slug} currentName={baseName} />
          ) : !health ? (
            <span className="shrink-0 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Aktif
            </span>
          ) : null}
        </div>

        {agent.description.trim() ? (
          <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)]">
            {agent.description}
          </p>
        ) : null}
      </div>

      {health ? (
        <div className="mt-5 border-t border-slate-100 pt-4 dark:border-[var(--border-subtle)]">
          {healthError ? (
            <p className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-secondary)] dark:bg-slate-800/50">
              Sebagian sinyal kesehatan gagal dimuat: {healthError}
            </p>
          ) : null}
          {isOfflineToken ? (
            <p className="mb-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              Token dicabut atau tidak ada token aktif
            </p>
          ) : null}
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase dark:text-[var(--text-secondary)]">
                Operator membuka MuseOS
              </dt>
              <dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                {health.operatorLastSeenWita
                  ? `Terakhir terlihat ${health.operatorLastSeenWita}`
                  : "Belum pernah terlihat"}
              </dd>
              <dd className="text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                {health.lastActivityState && health.lastActivityWita
                  ? `${ACTIVITY_STATE_LABEL[health.lastActivityState]} · ${health.lastActivityWita}`
                  : "belum ada aktivitas tercatat"}
              </dd>
              {health.lastActivityDetail ? (
                <dd
                  data-testid={`agent-health-activity-detail-${agent.slug}`}
                  title={health.lastActivityDetail}
                  className="truncate text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                >
                  {health.lastActivityDetail}
                </dd>
              ) : null}
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase dark:text-[var(--text-secondary)]">
                Laporan Terakhir
              </dt>
              <dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                {lastReportDateLabel ?? "Belum ada laporan"}
              </dd>
              <dd className="text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                berikutnya sekitar 21.00
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </article>
  );
}
