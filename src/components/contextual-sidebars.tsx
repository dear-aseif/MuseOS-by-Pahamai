"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  useAppPathname,
  useAppSearchParams,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { AgentDisplayName } from "@/components/agent-display-name";
import { UserAvatar } from "@/components/user-avatar";
import { useLanguage } from "@/components/language-provider";
import type { Locale, MessageKey } from "@/lib/i18n";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";
import type { ApprovalItem } from "@/lib/workspace/approvals";
import type {
  ShellRecentReportItem,
  WorkspaceAgent,
  WorkspaceAgentDmItem,
  WorkspaceDmTarget,
} from "@/lib/workspace/data";
import {
  sortAgentDmsByRecent,
  sortDmTargetsByRecent,
  type DmChannelSummary,
} from "@/lib/workspace/dm-list";
import type { AgentPresenceItem } from "@/lib/workspace/presence";
import type {
  AgentActivityState,
  ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import type { ProjectItem } from "@/lib/workspace/projects";
import {
  clearSearchHistory,
  readSearchHistory,
} from "@/lib/workspace/search-history";
import {
  SHARED_CONTEXT_CATEGORIES,
  type SharedContextItem,
} from "@/lib/workspace/shared-context";
import {
} from "@/lib/workspace/templates";


function formatShortTimeWib(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

/**
 * Kelas standar label bagian sidebar untuk semua rail/sidebar
 * (keputusan Owner 24 Des 2026: uppercase, 12px desktop).
 * Nama menu di bawahnya TIDAK uppercase.
 */
export const SIDEBAR_SECTION_LABEL_CLASS =
  "text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[var(--text-secondary)]";

export interface SidebarAccordionHeaderProps {
  headingId: string;
  title: string;
  expanded: boolean;
  controlsId: string;
  toggleTestId: string;
  chevronTestId: string;
  onToggle: () => void;
  rightSlot?: React.ReactNode;
}

export function SidebarAccordionHeader({
  headingId,
  title,
  expanded,
  controlsId,
  toggleTestId,
  chevronTestId,
  onToggle,
  rightSlot,
}: SidebarAccordionHeaderProps) {
  return (
    <div className="group/header flex items-center justify-between gap-1 rounded-lg px-2 py-0.5 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/60">
      <h2 id={headingId} className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={controlsId}
          data-testid={toggleTestId}
          className="group/toggle -ml-3.5 flex w-[calc(100%+0.875rem)] items-center rounded-md py-0.5 pl-0.5 pr-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:focus-visible:ring-slate-400"
        >
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            data-testid={chevronTestId}
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-[opacity,transform] duration-150 dark:text-slate-500 ${
              expanded ? "rotate-0" : "-rotate-90"
            } ${
              expanded
                ? "opacity-60 lg:[@media(hover:hover)]:opacity-0 lg:[@media(hover:hover)]:group-hover/header:opacity-100 lg:[@media(hover:hover)]:group-focus-within/header:opacity-100"
                : "opacity-75 group-hover/header:opacity-100"
            }`}
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
          <span
            className={`truncate ${SIDEBAR_SECTION_LABEL_CLASS} transition-colors group-hover/header:text-slate-700 dark:group-hover/header:text-slate-200`}
          >
            {title}
          </span>
        </button>
      </h2>
      {rightSlot ? (
        <div className="flex shrink-0 items-center gap-1">{rightSlot}</div>
      ) : null}
    </div>
  );
}

// ============================================================================
// 2. KONTEKS CHAT: SEKSI ANGGOTA CHANNEL INI (NON-KLIK, HANYA ANGGOTA)
// ============================================================================

interface ChatMembersSectionProps {
  members: WorkspaceAgent[];
  agentPresence: AgentPresenceItem[];
  agentActivities?: ChannelAgentActivity[];
  memberRoles?: Record<string, string>;
  emptyMessage?: string;
  variant?: "sidebar" | "dropdown";
}

const ACTIVITY_STATE_LABEL: Record<
  Exclude<AgentActivityState, "idle">,
  MessageKey
> = {
  reading: "members.reading",
  working: "members.working",
};

export function ChatMembersSection({
  members,
  agentPresence,
  agentActivities = [],
  memberRoles = {},
  emptyMessage,
  variant = "sidebar",
}: ChatMembersSectionProps) {
  const { t } = useLanguage();
  const resolvedEmptyMessage = emptyMessage ?? t("sidebar.noAgentMembersChannel");
  const memberItems = useMemo(() => {
    return members.map((agent) => {
      const presence =
        agentPresence.find(
          (p) => p.agent_id === agent.id || p.agent_slug === agent.slug
        ) ?? null;
      const state = presence?.state ?? "offline";
      const label = presence ? t(presence.state === "active" ? "members.operatorOpen" : presence.state === "recent" ? "members.operatorRecent" : "members.operatorClosed") : t("members.operatorClosed");
      // Kalimat kegiatan yang hidup (Task 49): pakai effective_detail dari
      // kanal ini bila masih segar; bila state bukan idle tetapi tidak ada
      // detail, pakai label state. Bila idle, tidak ada baris kegiatan.
      const activity = agentActivities.find(
        (a) => a.agent_id === agent.id || a.agent?.slug === agent.slug
      );
      const activityText =
        activity && activity.effective_state !== "idle"
          ? (activity.effective_detail ??
            t(ACTIVITY_STATE_LABEL[activity.effective_state]))
          : null;
      return { agent, state, label, activityText };
    });
  }, [members, agentPresence, agentActivities, t]);

  const onlineCount = memberItems.filter((m) => m.state === "active").length;
  const offlineCount = memberItems.length - onlineCount;
  const isDropdown = variant === "dropdown";
  const headingId = isDropdown
    ? "channel-info-members-heading"
    : "chat-sidebar-members-heading";

  return (
    <section
      aria-labelledby={headingId}
      data-testid={isDropdown ? "channel-info-members" : "chat-sidebar-members"}
      className={
        isDropdown
          ? "mt-3 border-t border-[var(--border-subtle)] pt-3"
          : "border-t border-[var(--border-subtle)] pt-3"
      }
    >
      <div className={isDropdown ? "" : "px-2"}>
        <div className="flex items-center justify-between gap-2">
          <h2
            id={headingId}
            className={
              isDropdown
                ? "text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                : SIDEBAR_SECTION_LABEL_CLASS
            }
          >
            {t("members.heading")}
          </h2>
          {isDropdown ? (
            <span
              data-testid="channel-info-members-count"
              className="rounded-full bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              {memberItems.length}
            </span>
          ) : null}
        </div>
        <p
          data-testid={
            isDropdown
              ? "channel-info-members-summary"
              : "chat-sidebar-members-summary"
          }
          className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-[var(--text-secondary)]"
        >
          {t("members.summary", { online: onlineCount, offline: offlineCount })}
        </p>
      </div>

      {memberItems.length === 0 ? (
        <p
          className={
            isDropdown
              ? "mt-2 text-[12px] text-slate-400 dark:text-slate-500"
              : "mt-1.5 px-2 text-[12px] text-slate-400 dark:text-slate-500"
          }
        >
          {resolvedEmptyMessage}
        </p>
      ) : (
        <ul
          className={
            isDropdown
              ? "mt-2 max-h-60 space-y-1 overflow-y-auto pr-0.5"
              : "mt-1.5 space-y-1"
          }
          data-testid={
            isDropdown
              ? "channel-info-members-list"
              : "chat-sidebar-members-list"
          }
        >
          {memberItems.map(({ agent, state, label, activityText }) => {
            const dotClass =
              state === "active"
                ? "bg-emerald-500"
                : state === "recent"
                  ? "bg-amber-400"
                  : "bg-slate-300 dark:bg-slate-600";
            const statusClass =
              state === "active"
                ? "text-emerald-700 dark:text-emerald-400"
                : state === "recent"
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-slate-500 dark:text-[var(--text-secondary)]";

            return (
              <li
                key={agent.id}
                data-testid={
                  isDropdown
                    ? `channel-info-member-${agent.slug}`
                    : `chat-member-${agent.slug}`
                }
                data-presence-state={state}
                className={
                  isDropdown
                    ? "flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-[13px] transition-colors hover:bg-[var(--bg-page)] dark:hover:bg-slate-800/60"
                    : "flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[13px]"
                }
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="relative shrink-0">
                    <UserAvatar
                      name={getAgentDisplayParts(agent).baseName}
                      avatarUrl={agent.avatar_url}
                      brandColor={agent.brand_color}
                      sizeClassName="h-6 w-6 text-[11px]"
                      testId={
                        isDropdown
                          ? `channel-info-member-avatar-${agent.slug}`
                          : `chat-member-avatar-${agent.slug}`
                      }
                    />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-white dark:ring-slate-900 ${dotClass}`}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="block truncate font-medium text-slate-900 dark:text-[var(--text-primary)]">
                        <AgentDisplayName agent={agent} />
                      </span>
                      {memberRoles[agent.id] ? (
                        <span
                          data-testid={
                            isDropdown
                              ? `channel-info-member-role-${agent.slug}`
                              : `chat-member-role-${agent.slug}`
                          }
                          className="shrink-0 rounded-full bg-[var(--bg-raised)] px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {memberRoles[agent.id]}
                        </span>
                      ) : null}
                    </div>
                    {activityText ? (
                      <span
                        data-testid={
                          isDropdown
                            ? `channel-info-member-activity-${agent.slug}`
                            : `chat-member-activity-${agent.slug}`
                        }
                        title={activityText}
                        className="block truncate text-[11px] leading-tight text-slate-500 dark:text-[var(--text-secondary)]"
                      >
                        {activityText}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span className={`shrink-0 text-[11px] font-medium ${statusClass}`}>
                  {label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ============================================================================
// 3. KONTEKS PERSETUJUAN: SIDEBAR PER PROYEK (HANYA PENDING)
// ============================================================================

interface ApprovalsSidebarProps {
  onNavigate?: () => void;
}

export function ApprovalsSidebar({ onNavigate }: ApprovalsSidebarProps) {
  const { locale, t } = useLanguage();
  const searchParams = useAppSearchParams();
  const isPreview = useIsPreview();
  const selectedId = searchParams.get("id");
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const [appRes, projRes] = await Promise.all([
          fetch("/api/approvals", { cache: "no-store" }),
          fetch("/api/projects", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (appRes.ok) {
          const data = (await appRes.json()) as { approvals?: ApprovalItem[] };
          if (active && Array.isArray(data.approvals)) {
            setApprovals(data.approvals);
          }
        }
        if (projRes.ok) {
          const data = (await projRes.json()) as { projects?: ProjectItem[] };
          if (active && Array.isArray(data.projects)) {
            setProjects(data.projects);
          }
        }
      } catch {
        // Abaikan kegagalan sementara
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    const handleUpdated = (event: Event) => {
      const custom = event as CustomEvent<{ approvals?: ApprovalItem[] }>;
      if (Array.isArray(custom.detail?.approvals)) {
        setApprovals(custom.detail.approvals);
        setLoading(false);
        return;
      }
      void load();
    };
    window.addEventListener("museos:approvals-pending-updated", handleUpdated);
    const interval = isPreview ? null : setInterval(load, 30000);

    return () => {
      active = false;
      if (interval) clearInterval(interval);
      window.removeEventListener(
        "museos:approvals-pending-updated",
        handleUpdated
      );
    };
  }, [isPreview]);

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status !== "archived"),
    [projects]
  );

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === "pending"),
    [approvals]
  );

  const groupedByProject = useMemo(() => {
    const projectMap = new Map(activeProjects.map((p) => [p.id, p]));
    const groups = new Map<
      string,
      { id: string; name: string; items: ApprovalItem[] }
    >();

    for (const item of pendingApprovals) {
      const pid = item.project_id ?? item.task?.project_id ?? null;
      const matchedProject = pid ? projectMap.get(pid) ?? null : null;
      const key = matchedProject ? matchedProject.id : "__other__";
      const name = matchedProject ? matchedProject.name : t("approvalsSidebar.noProject");
      const group = groups.get(key) ?? { id: key, name, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }

    return Array.from(groups.values());
  }, [activeProjects, pendingApprovals, t]);

  return (
    <div data-testid="approvals-sidebar" className="space-y-7">
      <div className="flex items-center justify-between px-2">
        <h2 className={SIDEBAR_SECTION_LABEL_CLASS}>
          {t("approvalsSidebar.heading")}
        </h2>
        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          {pendingApprovals.length}
        </span>
      </div>

      {selectedId ? (
        <div className="px-2">
          <Link
            href="/approvals"
            onClick={onNavigate}
            className="inline-flex text-[12px] font-semibold text-slate-600 hover:text-slate-950 hover:underline dark:text-[var(--text-secondary)] dark:hover:text-[var(--text-primary)]"
          >
            {t("approvalsSidebar.viewAll")}
          </Link>
        </div>
      ) : null}

      {loading ? (
        <p className="px-2 text-[12px] text-slate-400 dark:text-slate-500">
          {t("approvalsSidebar.loading")}
        </p>
      ) : groupedByProject.length > 0 ? (
        <div className="space-y-7">
          {groupedByProject.map((group) => (
            <section
              key={group.id}
              data-testid={`approvals-sidebar-project-${group.id}`}
              className="space-y-1"
            >
              <div className="flex items-center justify-between px-2">
                <h3 className="truncate text-[12px] font-bold text-slate-800 dark:text-slate-200">
                  {group.name}
                </h3>
                <span className="shrink-0 text-[11px] font-semibold text-slate-400">
                  {group.items.length}
                </span>
              </div>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const isActive = selectedId === item.id;
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/approvals?id=${encodeURIComponent(item.id)}`}
                        onClick={onNavigate}
                        data-testid="approvals-sidebar-item"
                        data-approval-id={item.id}
                        data-active={isActive ? "true" : "false"}
                        className={`block rounded-md px-2 py-1.5 transition-colors ${
                          isActive
                            ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white"
                            : "bg-slate-50/70 text-slate-800 hover:bg-slate-100 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:bg-slate-800"
                        }`}
                      >
                        <p className="truncate text-[15px] font-semibold leading-snug">
                          {item.title}
                        </p>
                        <p
                          className={`mt-0.5 truncate text-[11px] ${
                            isActive
                              ? "text-slate-300 dark:text-slate-600"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {t(`approval.category.${item.category}` as MessageKey)} ·{" "}
                          {formatShortTimeWib(item.created_at, locale)}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5 px-2" data-testid="approvals-sidebar-empty">
          <p className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-slate-50/70 px-2.5 py-2 text-[12px] text-slate-500 dark:bg-slate-800/40 dark:text-[var(--text-secondary)]">
            {t("approvalsSidebar.empty")}
          </p>
          {activeProjects.length > 0 ? (
            <div>
              <p className={SIDEBAR_SECTION_LABEL_CLASS}>
                {t("approvalsSidebar.activeProjects")}
              </p>
              <ul className="mt-1 space-y-1">
                {activeProjects.map((project) => (
                  <li
                    key={project.id}
                    className="rounded-md bg-slate-50/60 px-2 py-1.5 text-[12px] text-slate-700 dark:bg-slate-800/40 dark:text-slate-300"
                  >
                    <p className="truncate font-semibold">{project.name}</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      {t("approvalsSidebar.noneWaiting")}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 4. KONTEKS PENCARIAN: SARINGAN JENIS + PENCARIAN TERAKHIR
// ============================================================================

const SEARCH_SIDEBAR_FILTERS: ReadonlyArray<{
  value: string;
  labelKey: MessageKey;
}> = [
  { value: "all", labelKey: "searchSidebar.all" },
  { value: "messages", labelKey: "searchSidebar.messages" },
  { value: "tasks", labelKey: "searchSidebar.tasks" },
  { value: "projects", labelKey: "searchSidebar.projects" },
  { value: "context", labelKey: "searchSidebar.context" },
  { value: "files", labelKey: "searchSidebar.files" },
];

interface SearchSidebarProps {
  userId: string;
  onNavigate?: () => void;
}

const EMPTY_HISTORY_JSON = "[]";

function subscribeSearchHistory(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("museos:search-history-updated", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("museos:search-history-updated", callback);
    window.removeEventListener("storage", callback);
  };
}

export function SearchSidebar({ userId, onNavigate }: SearchSidebarProps) {
  const { t } = useLanguage();
  const searchParams = useAppSearchParams();
  const currentQ = searchParams.get("q") ?? "";
  const currentType = searchParams.get("type") ?? "all";
  const currentAgent = searchParams.get("agent") ?? "all";

  const historyJson = useSyncExternalStore(
    subscribeSearchHistory,
    () => JSON.stringify(readSearchHistory(userId)),
    () => EMPTY_HISTORY_JSON
  );
  const history = useMemo<string[]>(() => {
    try {
      const parsed: unknown = JSON.parse(historyJson);
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  }, [historyJson]);

  function buildSearchHref(next: { q?: string; type?: string }) {
    const qs = new URLSearchParams();
    const qVal = (next.q ?? currentQ).trim();
    const typeVal = next.type ?? currentType;
    if (qVal) qs.set("q", qVal);
    if (typeVal && typeVal !== "all") qs.set("type", typeVal);
    if (currentAgent && currentAgent !== "all") qs.set("agent", currentAgent);
    const str = qs.toString();
    return str ? `/search?${str}` : "/search";
  }

  return (
    <div data-testid="search-sidebar" className="space-y-7">
      <section aria-labelledby="search-sidebar-type-heading">
        <h2
          id="search-sidebar-type-heading"
          className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
        >
          {t("searchSidebar.resultType")}
        </h2>
        <ul className="mt-1 space-y-0.5">
          {SEARCH_SIDEBAR_FILTERS.map((filter) => {
            const isActive = currentType === filter.value;
            return (
              <li key={filter.value}>
                <Link
                  href={buildSearchHref({ type: filter.value })}
                  onClick={onNavigate}
                  data-testid={`search-sidebar-filter-${filter.value}`}
                  data-active={isActive ? "true" : "false"}
                  className={`flex min-h-9 items-center rounded-lg px-2.5 py-1 text-[15px] transition-colors ${
                    isActive
                      ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                      : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                  }`}
                >
                  {t(filter.labelKey)}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        aria-labelledby="search-sidebar-history-heading"
        data-testid="search-sidebar-history"
        className="border-t border-[var(--border-subtle)] pt-3"
      >
        <div className="flex items-center justify-between px-2">
          <h2
            id="search-sidebar-history-heading"
            className={SIDEBAR_SECTION_LABEL_CLASS}
          >
            {t("searchSidebar.recent")}
          </h2>
          {history.length > 0 ? (
            <button
              type="button"
              onClick={() => clearSearchHistory(userId)}
              data-testid="search-history-clear-btn"
              className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:text-[var(--text-secondary)] dark:hover:text-rose-400"
            >
              {t("searchSidebar.clear")}
            </button>
          ) : null}
        </div>

        {history.length === 0 ? (
          <p
            data-testid="search-history-empty"
            className="mt-1.5 px-2 text-[12px] text-slate-400 dark:text-slate-500"
          >
            {t("searchSidebar.noHistory")}
          </p>
        ) : (
          <ul className="mt-1 space-y-0.5">
            {history.map((term) => {
              const isActive =
                currentQ.trim().toLowerCase() === term.toLowerCase();
              return (
                <li key={term}>
                  <Link
                    href={buildSearchHref({ q: term })}
                    onClick={onNavigate}
                    data-testid="search-history-item"
                    data-history-term={term}
                    className={`block truncate rounded-md px-2 py-1 text-[13px] transition-colors ${
                      isActive
                        ? "bg-slate-200 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                    }`}
                  >
                    {term}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// ============================================================================
// 5. KONTEKS LAINNYA: SECTION SIDEBAR (/context, /reports, /calendar, /templates)
// ============================================================================

interface SectionSidebarProps {
  section: "context";
  initialRecentReports: ShellRecentReportItem[];
  agents?: WorkspaceAgent[];
  onNavigate?: () => void;
}

export function SectionSidebar({
  section,
  initialRecentReports,
  agents = [],
  onNavigate,
}: SectionSidebarProps) {
  void section;
  void initialRecentReports;
  void agents;
  return <ContextSectionSidebar onNavigate={onNavigate} />;
}

function ContextSectionSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLanguage();
  const searchParams = useAppSearchParams();
  const activeCategory = searchParams.get("category") ?? "all";
  const [entries, setEntries] = useState<SharedContextItem[]>([]);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const res = await fetch("/api/context", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { entries?: SharedContextItem[] };
        if (active && Array.isArray(data.entries)) {
          setEntries(data.entries);
        }
      } catch {
        // Abaikan
      }
    }

    void load();
    const handleUpdated = () => void load();
    window.addEventListener("museos:context-updated", handleUpdated);
    return () => {
      active = false;
      window.removeEventListener("museos:context-updated", handleUpdated);
    };
  }, []);

  return (
    <div data-testid="section-sidebar" data-section="context" className="space-y-2">
      <h2 className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}>
        {t("contextSidebar.categories")}
      </h2>
      <ul className="space-y-0.5">
        <li>
          <Link
            href="/context"
            onClick={onNavigate}
            data-testid="section-context-category-all"
            data-active={activeCategory === "all" ? "true" : "false"}
            className={`flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[15px] transition-colors ${
              activeCategory === "all"
                ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
            }`}
          >
            <span className="truncate">{t("contextSidebar.all")}</span>
            <span className="shrink-0 text-[11px] opacity-75">{entries.length}</span>
          </Link>
        </li>
        {SHARED_CONTEXT_CATEGORIES.map((cat) => {
          const count = entries.filter((e) => e.category === cat.value).length;
          const isActive = activeCategory === cat.value;
          return (
            <li key={cat.value}>
              <Link
                href={`/context?category=${encodeURIComponent(cat.value)}`}
                onClick={onNavigate}
                data-testid={`section-context-category-${cat.value}`}
                data-active={isActive ? "true" : "false"}
                className={`flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[15px] transition-colors ${
                  isActive
                    ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                    : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                }`}
              >
                <span className="truncate">{t(`context.category.${cat.value}` as MessageKey)}</span>
                <span className="shrink-0 text-[11px] opacity-75">{count}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function formatDmShortTimeWita(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    const now = new Date();
    const ymdFmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Makassar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    if (ymdFmt.format(dt) === ymdFmt.format(now)) {
      return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Makassar",
      }).format(dt);
    }
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Makassar",
    }).format(dt);
  } catch {
    return "";
  }
}

interface ChatDmSidebarProps {
  dmTargets: WorkspaceDmTarget[];
  agentDmChannels: WorkspaceAgentDmItem[];
  agentPresence: AgentPresenceItem[];
  activeDmSlug: string | null;
  searchQuery: string;
  isOwner: boolean;
  dmCollapsed?: boolean;
  onToggleDmCollapsed?: () => void;
  agentDmCollapsed?: boolean;
  onToggleAgentDmCollapsed?: () => void;
  onNavigate?: () => void;
}

export function ChatDmSidebar({
  dmTargets,
  agentDmChannels,
  agentPresence,
  activeDmSlug,
  searchQuery,
  isOwner,
  dmCollapsed,
  onToggleDmCollapsed,
  agentDmCollapsed,
  onToggleAgentDmCollapsed,
  onNavigate,
}: ChatDmSidebarProps) {
  const { locale, t } = useLanguage();
  const isPreview = useIsPreview();
  const [summaries, setSummaries] = useState<Record<string, DmChannelSummary>>(
    {}
  );
  const [localDmCollapsed, setLocalDmCollapsed] = useState(false);
  const [localAgentDmCollapsed, setLocalAgentDmCollapsed] = useState(false);

  const isDmCollapsed = dmCollapsed ?? localDmCollapsed;
  const isAgentDmCollapsed = agentDmCollapsed ?? localAgentDmCollapsed;
  const handleToggleDm =
    onToggleDmCollapsed ?? (() => setLocalDmCollapsed((prev) => !prev));
  const handleToggleAgentDm =
    onToggleAgentDmCollapsed ??
    (() => setLocalAgentDmCollapsed((prev) => !prev));

  // Satu batch query via /api/dm/summary khusus saat berada di konteks Chat/DM
  // (bukan di layout shell, menjaga pagar CPU 1102).
  useEffect(() => {
    let active = true;

    async function loadSummaries() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/dm/summary", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          summaries?: Record<string, DmChannelSummary>;
        };
        if (active && data.summaries && typeof data.summaries === "object") {
          setSummaries(data.summaries);
        }
      } catch {
        // Abaikan gangguan sementara pada pemuatan pratinjau DM
      }
    }

    void loadSummaries();
    const interval = isPreview ? null : setInterval(loadSummaries, 30000);
    return () => {
      active = false;
      if (interval) clearInterval(interval);
    };
  }, [activeDmSlug, isPreview]);

  const queryNormalized = searchQuery.trim().toLowerCase();
  const isSearching = queryNormalized.length > 0;

  const enrichedTargets = useMemo(() => {
    const sorted = sortDmTargetsByRecent(dmTargets, summaries);
    if (!isSearching) return sorted;
    return sorted.filter((item) => {
      const hay = [
        item.display_name,
        item.target_key,
        item.subtitle,
        item.summary.last_message_preview ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(queryNormalized);
    });
  }, [dmTargets, summaries, isSearching, queryNormalized]);

  const enrichedAgentDms = useMemo(() => {
    const sorted = sortAgentDmsByRecent(agentDmChannels, summaries);
    if (!isSearching) return sorted;
    return sorted.filter((item) => {
      const hay = [
        item.label,
        ...item.participants.flatMap((p) => [p.name, p.slug]),
        item.summary.last_message_preview ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(queryNormalized);
    });
  }, [agentDmChannels, summaries, isSearching, queryNormalized]);

  const noResult =
    isSearching &&
    enrichedTargets.length === 0 &&
    (!isOwner || enrichedAgentDms.length === 0);

  const isDmExpanded = !isDmCollapsed || isSearching;
  const isAgentDmExpanded = !isAgentDmCollapsed || isSearching;

  return (
    <div data-testid="chat-dm-sidebar" className="space-y-6">
      <section aria-labelledby="chat-dm-list-heading">
        <SidebarAccordionHeader
          headingId="chat-dm-list-heading"
          title={t("sidebar.directMessages")}
          expanded={isDmExpanded}
          controlsId="chat-sidebar-dm-list"
          toggleTestId="sidebar-dm-toggle"
          chevronTestId="sidebar-dm-chevron"
          onToggle={handleToggleDm}
          rightSlot={
            <span className="text-[11px] font-medium text-slate-400">
              {enrichedTargets.length}
            </span>
          }
        />

        {isDmExpanded ? (
          enrichedTargets.length > 0 ? (
            <ul
              id="chat-sidebar-dm-list"
              className="mt-1 space-y-0.5"
              data-testid="sidebar-dm-list"
            >
              {enrichedTargets.map((target) => {
                const isActive = target.dm_slug === activeDmSlug;
                const unread = isActive ? 0 : target.summary.unread_count;
                const timeLabel = formatDmShortTimeWita(target.summary.last_message_at, locale);
                const presence = !target.is_owner
                  ? (agentPresence.find(
                      (p) => p.agent_slug === target.target_key
                    ) ?? null)
                  : null;
                const presenceDot =
                  presence?.state === "active"
                    ? "bg-emerald-500"
                    : presence?.state === "recent"
                      ? "bg-amber-400"
                      : "bg-slate-300 dark:bg-slate-600";
                const previewText = target.summary.last_message_preview
                  ? target.summary.last_sender_is_self
                    ? t("sidebar.youPreview", { preview: target.summary.last_message_preview })
                    : target.summary.last_message_preview
                  : t("sidebar.noMessageYet");

                return (
                  <li key={target.target_key}>
                    <Link
                      href={`/dm/${target.dm_slug}`}
                      onClick={onNavigate}
                      aria-current={isActive ? "page" : undefined}
                      data-testid={`dm-link-${target.target_key}`}
                      data-active={isActive ? "true" : "false"}
                      className={`flex items-start gap-2.5 rounded-lg px-2 py-2 transition-colors ${
                        isActive
                          ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white"
                          : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                      }`}
                    >
                      <span className="relative mt-0.5 shrink-0">
                        <UserAvatar
                          name={
                            target.is_owner
                              ? target.display_name
                              : getAgentDisplayParts({
                                  name: target.display_name,
                                  slug: target.target_key,
                                  platform: target.platform,
                                }).baseName
                          }
                          avatarUrl={target.avatar_url}
                          brandColor={target.brand_color}
                          sizeClassName="h-8 w-8 text-[12px]"
                          roundedClassName="rounded-full"
                          testId={`dm-avatar-${target.target_key}`}
                        />
                        {!target.is_owner ? (
                          <span
                            aria-hidden="true"
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${presenceDot}`}
                          />
                        ) : null}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`truncate text-[14px] leading-tight ${
                              unread > 0 || isActive
                                ? "font-semibold text-slate-950 dark:text-white"
                                : "font-medium"
                            }`}
                          >
                            {target.is_owner ? (
                              target.display_name
                            ) : (
                              <AgentDisplayName
                                agent={{
                                  name: target.display_name,
                                  slug: target.target_key,
                                  platform: target.platform,
                                }}
                              />
                            )}
                          </span>
                          {timeLabel ? (
                            <span
                              data-testid={`dm-time-${target.target_key}`}
                              className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500"
                            >
                              {timeLabel}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-0.5 flex items-center justify-between gap-1.5">
                          <span
                            data-testid={`dm-preview-${target.target_key}`}
                            className={`truncate text-[12px] leading-tight ${
                              unread > 0
                                ? "font-medium text-slate-800 dark:text-slate-200"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            {previewText}
                          </span>
                          {unread > 0 ? (
                            <span
                              data-testid={`dm-unread-${target.target_key}`}
                              className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white"
                            >
                              {unread}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : !isSearching ? (
            <p
              id="chat-sidebar-dm-list"
              className="mt-1 px-2 text-[12px] text-slate-400"
            >
              {t("sidebar.noDmTargets")}
            </p>
          ) : null
        ) : null}
      </section>

      {isOwner ? (
        <section
          aria-labelledby="chat-sidebar-agent-dm-heading"
          data-testid="sidebar-agent-dm-section"
          className={
            isSearching && enrichedAgentDms.length === 0 ? "hidden" : undefined
          }
        >
          <SidebarAccordionHeader
            headingId="chat-sidebar-agent-dm-heading"
            title={t("sidebar.agentDms")}
            expanded={isAgentDmExpanded}
            controlsId="chat-sidebar-agent-dm-list"
            toggleTestId="sidebar-agent-dm-toggle"
            chevronTestId="sidebar-agent-dm-chevron"
            onToggle={handleToggleAgentDm}
            rightSlot={
              <span className="text-[11px] font-medium text-slate-400">
                {enrichedAgentDms.length}
              </span>
            }
          />

          {isAgentDmExpanded ? (
            enrichedAgentDms.length > 0 ? (
              <ul
                id="chat-sidebar-agent-dm-list"
                className="mt-1 space-y-0.5"
                data-testid="sidebar-agent-dm-list"
              >
                {enrichedAgentDms.map((item) => {
                  const isActive = item.slug === activeDmSlug;
                  const timeLabel = formatDmShortTimeWita(item.summary.last_message_at, locale);
                  const previewText = item.summary.last_message_preview
                    ? item.summary.last_sender_name
                      ? `${item.summary.last_sender_name}: ${item.summary.last_message_preview}`
                      : item.summary.last_message_preview
                    : t("sidebar.noMessageYet");

                  return (
                    <li key={item.id}>
                      <Link
                        href={`/dm/${item.slug}`}
                        onClick={onNavigate}
                        aria-current={isActive ? "page" : undefined}
                        data-testid={`agent-dm-link-${item.slug}`}
                        data-active={isActive ? "true" : "false"}
                        className={`flex items-start gap-2 rounded-lg px-2 py-2 transition-colors ${
                          isActive
                            ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white"
                            : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                        }`}
                      >
                        {item.participants.length > 0 ? (
                          <span className="mt-0.5 flex shrink-0 -space-x-1.5">
                            {item.participants.slice(0, 2).map((participant) => (
                              <UserAvatar
                                key={participant.id}
                                name={participant.name}
                                avatarUrl={participant.avatar_url}
                                brandColor={participant.brand_color}
                                sizeClassName="h-5 w-5 text-[10px]"
                                roundedClassName="rounded-full"
                                className="ring-1 ring-white dark:ring-slate-900"
                              />
                            ))}
                          </span>
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[14px] font-medium leading-tight">
                              {item.label}
                            </span>
                            <span className="shrink-0 rounded-full bg-[var(--bg-raised)] px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-[var(--text-secondary)]">
                              {t("sidebar.view")}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-1">
                            <span className="truncate text-[12px] leading-tight text-slate-500 dark:text-[var(--text-secondary)]">
                              {previewText}
                            </span>
                            {timeLabel ? (
                              <span className="shrink-0 text-[10px] text-slate-400 dark:text-slate-500">
                                {timeLabel}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p
                id="chat-sidebar-agent-dm-list"
                className="mt-1 px-2 text-[12px] text-slate-400"
                data-testid="sidebar-agent-dm-empty"
              >
                {t("sidebar.noAgentDms")}
              </p>
            )
          ) : null}
        </section>
      ) : null}

      {noResult ? (
        <p
          className="px-2 text-[13px] text-slate-500 dark:text-[var(--text-secondary)]"
          data-testid="sidebar-search-empty"
        >
          {t("sidebar.noDmFor", { query: searchQuery.trim() })}
        </p>
      ) : null}
    </div>
  );
}

// ============================================================================
// 8. KONTEKS AKTIVITAS: DUA MENU (PERSETUJUAN DAN TUGAS)
// ============================================================================

interface ActivitySidebarProps {
  counts: {
    approvals: number;
  };
  onNavigate?: () => void;
}

const ACTIVITY_MENU_ITEMS = [
  {
    id: "persetujuan",
    href: "/approvals",
    labelKey: "activitySidebar.approvals",
    countKey: "approvals",
  },
  {
    id: "tugas",
    href: "/notifications",
    labelKey: "activitySidebar.tasks",
    countKey: "none",
  },
] as const;

/**
 * Sidebar Aktivitas hanya berisi dua menu: Persetujuan (dengan badge jumlah
 * menunggu) dan Tugas. Keduanya membuka halaman penuh di dalam konteks Aktivitas.
 */
export function ActivitySidebar({ counts, onNavigate }: ActivitySidebarProps) {
  const { t } = useLanguage();
  const pathname = useAppPathname();

  const linkClass = (active: boolean) =>
    `flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
      active
        ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
        : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
    }`;

  return (
    <div data-testid="activity-sidebar" className="space-y-6">
      <section aria-labelledby="activity-sidebar-heading">
        <h2
          id="activity-sidebar-heading"
          className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
        >
          {t("activitySidebar.heading")}
        </h2>
        <ul className="mt-1 space-y-0.5">
          {ACTIVITY_MENU_ITEMS.map((item) => {
            const count = item.countKey === "none" ? 0 : counts[item.countKey];
            const isActive = pathname === item.href;
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  data-testid={`activity-sidebar-tab-${item.id}`}
                  className={linkClass(isActive)}
                >
                  <span className="truncate">{t(item.labelKey)}</span>
                  {count > 0 ? (
                    <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                      {count}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

// ============================================================================
// 9. KONTEKS STATUS: DAFTAR BAGIAN HALAMAN STATUS SISTEM (ZERO QUERY BARU)
// ============================================================================

interface StatusSidebarProps {
  onNavigate?: () => void;
}

const STATUS_SECTIONS = [
  { href: "#status-koneksi", labelKey: "statusSidebar.dbConnection" },
  { href: "#status-penyiapan", labelKey: "statusSidebar.setupCheck" },
  { href: "#status-pendaftar", labelKey: "statusSidebar.landingSignups" },
  { href: "#status-push", labelKey: "statusSidebar.pushNotifications" },
  { href: "#status-error", labelKey: "statusSidebar.serverErrors" },
  { href: "#status-penyimpanan", labelKey: "statusSidebar.fileStorage" },
] as const;

export function StatusSidebar({ onNavigate }: StatusSidebarProps) {
  const { t } = useLanguage();
  return (
    <div data-testid="status-sidebar" className="space-y-6">
      <section aria-labelledby="status-sidebar-sections-heading">
        <h2
          id="status-sidebar-sections-heading"
          className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
        >
          {t("statusSidebar.sections")}
        </h2>
        <ul className="mt-1 space-y-0.5">
          {STATUS_SECTIONS.map((sec) => (
            <li key={sec.href}>
              <a
                href={sec.href}
                onClick={onNavigate}
                className="flex min-h-9 items-center rounded-lg px-2.5 py-1 text-[15px] font-medium leading-tight text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
              >
                <span className="truncate">{t(sec.labelKey)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="status-sidebar-related-heading">
        <h2
          id="status-sidebar-related-heading"
          className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
        >
          {t("statusSidebar.related")}
        </h2>
        <ul className="mt-1 space-y-0.5">
          <li>
            <Link
              href="/agents"
              onClick={onNavigate}
              className="flex min-h-9 items-center rounded-lg px-2.5 py-1 text-[15px] font-medium leading-tight text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
            >
              <span className="truncate">{t("statusSidebar.agentMenuMonitor")}</span>
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
