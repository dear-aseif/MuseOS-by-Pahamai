"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import Link from "next/link";
import { AgentCard } from "@/components/agent-card";
import { AgentDisplayName } from "@/components/agent-display-name";
import { OpenAddAgentButton } from "@/components/agents-page-client";
import { AgentTokensManager } from "@/components/agent-tokens-manager";
import { AgentVmMonitorPanel } from "@/components/agent-vm-monitor-panel";
import { ApprovalsCenter } from "@/components/approvals-center";
import { ChannelChat } from "@/components/channel-chat";
import { DailyReportsView } from "@/components/daily-reports-view";
import { DeleteAgentSection } from "@/components/delete-agent-section";
import { DmHub } from "@/components/dm-hub";
import type { TaskFilter } from "@/components/filtered-task-list";
import {
  GlobalSearch,
  type ExtendedSearchTypeFilter,
} from "@/components/global-search";
import { NotificationsCenter } from "@/components/notifications-center";
import { OwnerDashboard } from "@/components/owner-dashboard";
import { ProjectBoard } from "@/components/project-board";
import { ProjectsManager } from "@/components/projects-manager";
import { SharedContextBoard } from "@/components/shared-context-board";
import { TemplatesManager } from "@/components/templates-manager";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  buildPreviewSearchResults,
  PREVIEW_AGENT_AVATAR_BY_SLUG,
  PREVIEW_AGENT_DM_CHANNELS,
  PREVIEW_AGENT_HEALTH_BY_SLUG,
  PREVIEW_AGENT_PRESENCE,
  PREVIEW_AGENT_ROWS,
  PREVIEW_AGENTS,
  PREVIEW_ALL_TOKENS,
  PREVIEW_APPROVALS,
  PREVIEW_BOARD_HANDOFFS_BY_PROJECT,
  PREVIEW_BOARD_TASKS_BY_PROJECT,
  PREVIEW_CHANNEL_ACTIVITIES,
  PREVIEW_CHANNEL_MEMBER_AGENT_IDS,
  PREVIEW_CHANNEL_MEMBER_ROLES,
  PREVIEW_CHANNEL_UNREAD,
  PREVIEW_CHANNELS,
  PREVIEW_DAILY_REPORTS_BY_DATE,
  PREVIEW_DASHBOARD_DATA,
  PREVIEW_DM_CHANNELS_BY_SLUG,
  PREVIEW_DM_TARGETS,
  PREVIEW_ENRICHED_AGENT_DMS,
  PREVIEW_ENRICHED_DM_TARGETS,
  PREVIEW_MESSAGES_BY_SLUG,
  PREVIEW_NOTIFICATIONS_DATA,
  PREVIEW_NOW_ISO,
  PREVIEW_OWNER_PROFILE,
  PREVIEW_PROJECTS,
  PREVIEW_RECENT_REPORTS,
  PREVIEW_ROUTINE_GENERATED_TASKS,
  PREVIEW_ROUTINE_RUNS,
  PREVIEW_ROUTINE_TEMPLATES,
  PREVIEW_ROUTINES,
  PREVIEW_SEARCH_HISTORY,
  PREVIEW_SHARED_CONTEXT_ENTRIES,
  PREVIEW_TASK_FILTER_DATA,
  PREVIEW_TODAY_WITA,
  PREVIEW_YESTERDAY_WITA,
} from "@/lib/preview/fixtures";
import { acquirePreviewFetchBridge } from "@/lib/preview/mock-fetch";
import {
  previewDisabledProps,
  PreviewNavigationProvider,
  type PreviewNavigationContextValue,
} from "@/lib/preview/navigation-context";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";
import {
  readSearchHistory,
  searchHistoryStorageKey,
} from "@/lib/workspace/search-history";

interface VirtualRoute {
  pathname: string;
  search: string;
}

const PREVIEW_CHANNEL_SLUGS = new Set(PREVIEW_CHANNELS.map((c) => c.slug));
const PREVIEW_DM_SLUGS = new Set(Object.keys(PREVIEW_DM_CHANNELS_BY_SLUG));
const PREVIEW_AGENT_SLUGS = new Set(PREVIEW_AGENT_ROWS.map((a) => a.slug));
const PREVIEW_PROJECT_IDS = new Set(PREVIEW_PROJECTS.map((p) => p.id));

const PAGE_PARAM_TO_ROUTE: Record<string, VirtualRoute> = {
  dashboard: { pathname: "/dashboard", search: "" },
  "ruang-umum": { pathname: "/channels/umum", search: "" },
  "otak-bersama": { pathname: "/context", search: "" },
  "divisi-leo-nara": { pathname: "/channels/leo-nara", search: "" },
  "divisi-mira-komet": { pathname: "/channels/mira-komet", search: "" },
  rutinitas: { pathname: "/rutinitas", search: "" },
  "laporan-harian": { pathname: "/rutinitas", search: "view=laporan" },
  "briefing-pagi": {
    pathname: "/rutinitas",
    search: "view=template&id=routine-briefing-pagi",
  },
  projects: { pathname: "/projects", search: "" },
  proyek: { pathname: "/channels/game-pixel-dash", search: "" },
  "proyek-board": {
    pathname: "/projects/proj-pixel-dash/board",
    search: "",
  },
  dm: { pathname: "/dm", search: "" },
  "dm-nara": { pathname: "/dm/dm-nara", search: "" },
  "dm-leo": { pathname: "/dm/dm-leo", search: "" },
  "dm-mira": { pathname: "/dm/dm-mira", search: "" },
  "dm-komet": { pathname: "/dm/dm-komet", search: "" },
  "dm-nara-leo": { pathname: "/dm/dm-agent-nara-leo", search: "" },
  search: { pathname: "/search", search: "" },
  approvals: { pathname: "/approvals", search: "" },
  notifications: { pathname: "/notifications", search: "" },
  agents: { pathname: "/agents", search: "" },
  "agent-tokens": { pathname: "/agents/tokens", search: "" },
  "agent-nara": { pathname: "/agents/nara", search: "" },
  "agent-leo": { pathname: "/agents/leo", search: "" },
  "agent-mira": { pathname: "/agents/mira", search: "" },
  "agent-komet": { pathname: "/agents/komet", search: "" },
};

function routeToPageParam(route: VirtualRoute): string {
  for (const [key, candidate] of Object.entries(PAGE_PARAM_TO_ROUTE)) {
    if (
      candidate.pathname === route.pathname &&
      candidate.search === route.search
    ) {
      return key;
    }
  }
  for (const [key, candidate] of Object.entries(PAGE_PARAM_TO_ROUTE)) {
    if (candidate.pathname === route.pathname && candidate.search === "") {
      return key;
    }
  }
  return "dashboard";
}

/**
 * Menerima perpindahan ke seluruh permukaan baca-saja pratinjau jalan tengah:
 * - Dashboard, semua kanal sidebar (umum, divisi, rutinitas, proyek), Konteks Bersama
 * - Daftar proyek & Papan Tugas untuk setiap proyek contoh
 * - Semua DM agent & DM antar agent
 * - Semua detail agent (Nara, Leo, Mira, Komet) & halaman Token API baca-saja
 * - Tab Aktivitas lengkap (Persetujuan & Pusat Tugas)
 * - Pencarian global dengan filter aktif pada data dummy
 * Rute live lain tetap ditelan sehingga pratinjau tidak pernah keluar dari /app-preview.
 */
function resolveAllowedPreviewRoute(rawHref: string): VirtualRoute | null {
  let url: URL;
  try {
    url = new URL(rawHref, "https://preview.museos.local");
  } catch {
    return null;
  }

  if (url.origin !== "https://preview.museos.local") {
    return null;
  }

  const normalizedPath = url.pathname.replace(/\/+$/, "") || "/";
  const rawSearch = url.search.startsWith("?") ? url.search.slice(1) : "";

  if (normalizedPath === "/" || normalizedPath === "/dashboard") {
    return { pathname: "/dashboard", search: "" };
  }

  if (normalizedPath.startsWith("/channels/")) {
    const slug = decodeURIComponent(normalizedPath.slice("/channels/".length));
    if (PREVIEW_CHANNEL_SLUGS.has(slug)) {
      return { pathname: `/channels/${slug}`, search: "" };
    }
    return null;
  }

  if (normalizedPath === "/context") {
    return { pathname: "/context", search: rawSearch };
  }

  if (normalizedPath === "/rutinitas") {
    const qs = new URLSearchParams(rawSearch);
    const view = qs.get("view");
    // Jangan buka mode tambah rutinitas di pratinjau baca-saja.
    if (view === "tambah") {
      return { pathname: "/rutinitas", search: "" };
    }
    return { pathname: "/rutinitas", search: rawSearch };
  }

  if (normalizedPath === "/projects") {
    return { pathname: "/projects", search: "" };
  }

  const boardMatch = normalizedPath.match(/^\/projects\/([^/]+)\/board$/);
  if (boardMatch) {
    const projectId = decodeURIComponent(boardMatch[1]);
    if (PREVIEW_PROJECT_IDS.has(projectId)) {
      return { pathname: `/projects/${projectId}/board`, search: "" };
    }
    return null;
  }

  // Tautan tugas dari Dashboard / Pusat Tugas / Persetujuan diarahkan ke Papan Tugas proyeknya.
  const taskMatch = normalizedPath.match(/^\/projects\/([^/]+)\/tasks\/[^/]+$/);
  if (taskMatch) {
    const projectId = decodeURIComponent(taskMatch[1]);
    if (PREVIEW_PROJECT_IDS.has(projectId)) {
      return { pathname: `/projects/${projectId}/board`, search: "" };
    }
    return null;
  }

  if (normalizedPath === "/dm") {
    return { pathname: "/dm", search: "" };
  }

  if (normalizedPath.startsWith("/dm/")) {
    const slug = decodeURIComponent(normalizedPath.slice("/dm/".length));
    if (PREVIEW_DM_SLUGS.has(slug)) {
      return { pathname: `/dm/${slug}`, search: "" };
    }
    return null;
  }

  if (normalizedPath === "/search") {
    return { pathname: "/search", search: rawSearch };
  }

  if (normalizedPath === "/approvals") {
    return { pathname: "/approvals", search: rawSearch };
  }

  if (normalizedPath === "/notifications") {
    return { pathname: "/notifications", search: rawSearch };
  }

  if (normalizedPath === "/agents" || normalizedPath === "/agents/tokens") {
    return { pathname: normalizedPath, search: "" };
  }

  if (normalizedPath.startsWith("/agents/")) {
    const slug = decodeURIComponent(normalizedPath.slice("/agents/".length));
    if (PREVIEW_AGENT_SLUGS.has(slug)) {
      return { pathname: `/agents/${slug}`, search: "" };
    }
    return null;
  }

  return null;
}

function getInitialRoute(initialPage?: string): VirtualRoute {
  if (initialPage && PAGE_PARAM_TO_ROUTE[initialPage]) {
    return PAGE_PARAM_TO_ROUTE[initialPage];
  }
  return { pathname: "/dashboard", search: "" };
}

function PreviewAgentsOverview() {
  return (
    <div
      className="mx-auto w-full max-w-5xl"
      data-testid="preview-agents-overview"
    >
      <PageHeader
        testId="agents-page-header"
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
            <rect x="4" y="8" width="16" height="11" rx="3" />
            <path d="M12 4v4" />
            <circle cx="12" cy="3" r="1" />
            <circle cx="9.5" cy="13.5" r="1" fill="currentColor" />
            <circle cx="14.5" cy="13.5" r="1" fill="currentColor" />
          </svg>
        }
        title="Semua Agent"
        description="Semua urusan agent ada di sini: siapa saja agent-nya, token API mereka, dan monitor resource VM masing-masing. Klik salah satu agent untuk membaca detailnya."
        rightSlot={
          <OpenAddAgentButton
            label="Daftarkan Agent"
            testId="agents-header-add-btn"
            className="self-start"
          />
        }
      />

      <section aria-labelledby="daftar-agent-heading" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="daftar-agent-heading"
            className="text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            Daftar Agent
          </h2>
          <Link
            href="/agents/tokens"
            data-testid="agents-overview-open-tokens-link"
            className="text-xs font-semibold text-slate-700 hover:text-slate-950 hover:underline dark:text-slate-300 dark:hover:text-white"
          >
            Lihat Semua Token API →
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {PREVIEW_AGENT_ROWS.map((agent) => (
            <Link
              key={agent.id}
              href={`/agents/${agent.slug}`}
              data-testid={`agent-overview-link-${agent.slug}`}
              className="block rounded-2xl transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:focus-visible:ring-slate-400"
            >
              <AgentCard
                agent={agent}
                avatarUrl={PREVIEW_AGENT_AVATAR_BY_SLUG[agent.slug] ?? null}
                hideSlug
              />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function PreviewAgentDetail({ slug }: { slug: string }) {
  const agent =
    PREVIEW_AGENT_ROWS.find((item) => item.slug === slug) ??
    PREVIEW_AGENT_ROWS[0];
  const baseName = getAgentDisplayParts(agent).baseName;
  const health =
    PREVIEW_AGENT_HEALTH_BY_SLUG[agent.slug] ??
    PREVIEW_AGENT_HEALTH_BY_SLUG.leo;

  return (
    <div
      className="mx-auto w-full max-w-5xl"
      data-testid={`preview-agent-detail-${agent.slug}`}
    >
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
          <AgentDisplayName agent={agent} />
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Profil, kesehatan koneksi, monitor resource VM, dan token API dalam
          satu halaman.
        </p>
      </header>

      <div className="mt-6 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="monitor-resource-vm-heading"
          data-testid="agent-vm-monitor-section"
          className="h-full min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2
              id="monitor-resource-vm-heading"
              className="text-base font-bold text-slate-950 sm:text-lg dark:text-slate-50"
            >
              Monitor Resource VM
            </h2>
            <button
              type="button"
              {...previewDisabledProps(true)}
              data-testid="agent-vm-monitor-open-link"
              className="inline-flex h-8 min-h-8 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Lihat Detail
            </button>
          </div>

          <AgentVmMonitorPanel
            key={agent.slug}
            agentSlug={agent.slug}
            agentName={baseName}
          />
        </section>

        <section data-testid="agent-health-panel" className="min-w-0">
          <AgentCard
            agent={agent}
            avatarUrl={PREVIEW_AGENT_AVATAR_BY_SLUG[agent.slug] ?? null}
            hidePlatform
            canRename
            health={health}
            lastReportDateLabel="20 Jan 2027"
          />
        </section>
      </div>

      <div className="mt-6">
        <AgentTokensManager
          key={agent.id}
          agents={PREVIEW_AGENT_ROWS.map((a) => ({
            id: a.id,
            slug: a.slug,
            name: a.name,
            platform: a.platform ?? null,
            brand_color: a.brand_color,
          }))}
          initialTokens={PREVIEW_ALL_TOKENS}
          initialNowIso={PREVIEW_NOW_ISO}
          fixedAgentId={agent.id}
        />
      </div>

      <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
        Butuh melihat token semua agent sekaligus?{" "}
        <Link
          href="/agents/tokens"
          data-testid="agent-detail-open-tokens-link"
          className="font-semibold text-slate-800 underline hover:text-slate-950 dark:text-slate-200 dark:hover:text-white"
        >
          Buka halaman Token API
        </Link>
        .
      </p>

      <DeleteAgentSection
        agent={{
          id: agent.id,
          slug: agent.slug,
          name: agent.name,
          platform: agent.platform ?? null,
          is_orchestrator: agent.is_orchestrator,
        }}
      />
    </div>
  );
}

function PreviewRutinitasPage({
  params,
  navigate,
}: {
  params: URLSearchParams;
  navigate: (href: string, options?: { replace?: boolean }) => void;
}) {
  const requestedView = params.get("view");
  const view: "daftar" | "laporan" | "template" =
    requestedView === "laporan" || requestedView === "template"
      ? requestedView
      : "daftar";
  const selectedId = params.get("id");
  const requestedDate = params.get("date");
  const selectedDate =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
      ? requestedDate
      : PREVIEW_TODAY_WITA;

  const selectedTemplate =
    view === "template"
      ? (PREVIEW_ROUTINE_TEMPLATES.find((t) => t.id === selectedId) ?? null)
      : null;

  const title =
    view === "laporan"
      ? "Laporan Harian"
      : view === "template"
        ? (selectedTemplate?.title ?? "Rutinitas")
        : "Rutinitas";
  const subtitle =
    view === "laporan"
      ? "Rutinitas bawaan: laporan harian tiap agent, masuk sekitar pukul 21.00 WITA."
      : view === "template"
        ? selectedTemplate?.routine_kind === "pesan"
          ? "Kartu perintah rutinitas ini: jadwal, kanal tujuan laporan, dan riwayat hasil kirimnya."
          : "Isi rutinitas ini saja: jadwalnya, kanal tujuan laporan, dan tugas yang sudah dilahirkannya."
        : "Semua kegiatan berulang di satu daftar. Laporan Harian rutinitas bawaan, sisanya rutinitas terjadwal berupa pesan ke kanal tujuan atau melahirkan tugas.";

  const agentDmSlugs: Record<string, string> = {};
  for (const target of PREVIEW_DM_TARGETS) {
    if (!target.is_owner) {
      agentDmSlugs[target.target_key] = target.dm_slug;
    }
  }

  const selectableChannels = PREVIEW_CHANNELS.filter(
    (ch) => ch.kind !== "dm"
  ).map((ch) => ({
    slug: ch.slug,
    name: ch.name,
    kind: ch.kind,
    owner_only_write: Boolean(ch.owner_only_write),
  }));

  const ownerReportsForDate = PREVIEW_DAILY_REPORTS_BY_DATE[selectedDate] ?? [];

  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-6 pb-12"
      data-testid="rutinitas-page"
    >
      <div className="space-y-2">
        {view === "laporan" || view === "template" ? (
          <nav
            aria-label="Breadcrumb"
            data-testid="rutinitas-breadcrumb"
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]"
          >
            <span>Rutinitas</span>
            <span aria-hidden="true">/</span>
            <Link
              href="/rutinitas"
              data-testid="rutinitas-back-link"
              className="hover:text-[var(--text-primary)] hover:underline"
            >
              Kelola
            </Link>
          </nav>
        ) : null}

        <PageHeader
          testId="rutinitas-page-header"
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
              <path d="M17 2.5 20.5 6 17 9.5" />
              <path d="M3.5 11.5V10a4 4 0 0 1 4-4h13" />
              <path d="M7 21.5 3.5 18 7 14.5" />
              <path d="M20.5 12.5V14a4 4 0 0 1-4 4h-13" />
            </svg>
          }
          title={title}
          description={subtitle}
          rightSlot={
            view === "daftar" ? (
              <>
                <button
                  type="button"
                  {...previewDisabledProps(true)}
                  aria-label="Kalender Bersama"
                  data-testid="rutinitas-calendar-btn"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-slate-500 transition-colors hover:text-slate-950 dark:bg-[var(--bg-rail)] dark:text-slate-400 dark:hover:text-white"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.9}
                    className="h-5 w-5"
                    aria-hidden="true"
                  >
                    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                    <path strokeLinecap="round" d="M3.5 10h17M8 3v4M16 3v4" />
                  </svg>
                </button>
                <button
                  type="button"
                  {...previewDisabledProps(true)}
                  data-testid="rutinitas-add-btn"
                  className={buttonClasses("primary", "base", "base", "shrink-0")}
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                  </svg>
                  Tambah Rutinitas
                </button>
              </>
            ) : undefined
          }
        />
      </div>

      {view === "laporan" ? (
        <div className="space-y-4">
          {selectedDate === PREVIEW_TODAY_WITA ? (
            <div
              data-testid="preview-reports-yesterday-hint"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"
            >
              <span>
                Hari ini (21 Jan 2027, 09.45 WITA) laporan harian belum masuk
                (jadwal 21.00 WITA).
              </span>
              <button
                type="button"
                data-testid="preview-reports-open-yesterday-btn"
                onClick={() =>
                  navigate(
                    `/rutinitas?view=laporan&date=${PREVIEW_YESTERDAY_WITA}`
                  )
                }
                className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
              >
                Lihat contoh laporan lengkap 20 Jan 2027 (4/4) →
              </button>
            </div>
          ) : null}
          <DailyReportsView
            isOwner
            todayWita={PREVIEW_TODAY_WITA}
            selectedDate={selectedDate}
            allAgents={PREVIEW_AGENTS}
            ownerReports={ownerReportsForDate}
            operatorAgent={null}
            operatorHistory={[]}
            agentDmSlugs={agentDmSlugs}
          />
        </div>
      ) : view === "template" && !selectedTemplate ? (
        <div
          data-testid="rutinitas-not-found"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
        >
          Rutinitas contoh ini tidak ditemukan.{" "}
          <Link href="/rutinitas" className="font-semibold hover:underline">
            Kembali ke daftar rutinitas
          </Link>
        </div>
      ) : (
        <>
          {view === "daftar" ? (
            <article
              data-testid="routine-bawaan-laporan-harian"
              className="group relative cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/60"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                    Aktif
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Bawaan
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Harian 21.00 WITA
                  </span>
                </div>
              </div>
              <h2 className="mt-2 text-base font-bold text-slate-950 dark:text-slate-50">
                <Link
                  href="/rutinitas?view=laporan"
                  data-testid="routine-open-laporan-harian"
                  className="after:absolute after:inset-0 hover:underline"
                >
                  Laporan Harian
                </Link>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Contoh rutinitas bawaan MuseOS: tiap agent mengirim laporan
                hariannya sendiri, Owner membaca ringkasannya per tanggal.
                Rutinitas ini tidak bisa dihapus.
              </p>
              <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Link
                  href="/rutinitas?view=laporan"
                  data-testid="routine-buka-laporan-harian"
                  className={buttonClasses(
                    "secondary",
                    "sm",
                    "base",
                    "relative z-10"
                  )}
                >
                  Buka
                </Link>
              </div>
            </article>
          ) : null}

          <TemplatesManager
            todayWita={PREVIEW_TODAY_WITA}
            renderedAtIso={PREVIEW_NOW_ISO}
            initialTemplates={PREVIEW_ROUTINE_TEMPLATES}
            initialGeneratedTasks={PREVIEW_ROUTINE_GENERATED_TASKS}
            initialRoutineRuns={PREVIEW_ROUTINE_RUNS}
            projects={PREVIEW_PROJECTS}
            channels={selectableChannels}
            autoGeneratedCount={0}
            autoOpenCreate={false}
            mode={view === "template" ? "detail" : "list"}
          />
        </>
      )}
    </div>
  );
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Dipasang sebagai saudara pertama sebelum WorkspaceShell agar bridge
 * window.fetch aktif pada fase layout effect sebelum useEffect komponen
 * live mana pun (WorkspaceShell, AgentVmMonitorPanel, ChatDmSidebar) berjalan.
 */
function PreviewFetchBridgeInstaller() {
  useIsomorphicLayoutEffect(() => acquirePreviewFetchBridge(), []);
  return null;
}

const PREVIEW_BANNER_MESSAGES = [
  "Menampilkan komponen live MuseOS dengan data dummy.",
  "Tanpa koneksi server produksi — bebas dijelajahi.",
  "Aksi simpan, ubah, dan hapus dinonaktifkan.",
] as const;

const READONLY_TOAST_DURATION_MS = 2200;

export function AppPreviewClient({
  initialPage,
  embed = false,
  forceDark = false,
}: {
  initialPage?: string;
  embed?: boolean;
  forceDark?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [readOnlyToast, setReadOnlyToast] = useState<{
    visible: boolean;
    seq: number;
  }>({ visible: false, seq: 0 });
  const [route, setRoute] = useState<VirtualRoute>(() =>
    getInitialRoute(initialPage)
  );

  // Paksa tema gelap khusus pratinjau di iframe tanpa mengubah localStorage
  // preferensi tema milik pengguna di workspace asli.
  useIsomorphicLayoutEffect(() => {
    if (!forceDark || typeof document === "undefined") return;
    const htmlEl = document.documentElement;
    const prevHadDark = htmlEl.classList.contains("dark");
    const prevColorScheme = htmlEl.style.colorScheme;
    const prevBodyBg = document.body.style.backgroundColor;

    const enforceDark = () => {
      htmlEl.classList.add("dark");
      htmlEl.style.colorScheme = "dark";
      document.body.style.backgroundColor = "#121212";
    };

    enforceDark();
    window.addEventListener("storage", enforceDark);

    return () => {
      window.removeEventListener("storage", enforceDark);
      htmlEl.classList.toggle("dark", prevHadDark);
      htmlEl.style.colorScheme = prevColorScheme;
      document.body.style.backgroundColor = prevBodyBg;
    };
  }, [forceDark]);

  const showReadOnlyToast = useCallback(() => {
    setReadOnlyToast((prev) => ({ visible: true, seq: prev.seq + 1 }));
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setReadOnlyToast((prev) => ({ ...prev, visible: false }));
      toastTimerRef.current = null;
    }, READONLY_TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Isi riwayat pencarian dummy sekali bila kosong agar SearchSidebar langsung terisi.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const existing = readSearchHistory(PREVIEW_OWNER_PROFILE.id);
    if (existing.length === 0) {
      try {
        window.localStorage.setItem(
          searchHistoryStorageKey(PREVIEW_OWNER_PROFILE.id),
          JSON.stringify(PREVIEW_SEARCH_HISTORY)
        );
        window.dispatchEvent(
          new CustomEvent("museos:search-history-updated", {
            detail: {
              userId: PREVIEW_OWNER_PROFILE.id,
              history: PREVIEW_SEARCH_HISTORY,
            },
          })
        );
      } catch {
        // Abaikan bila localStorage dibatasi
      }
    }
  }, []);

  const navigate = useCallback(
    (href: string, options?: { replace?: boolean }) => {
      const target = resolveAllowedPreviewRoute(href);
      if (!target) return;

      setRoute((prev) => {
        if (
          prev.pathname === target.pathname &&
          prev.search === target.search
        ) {
          return prev;
        }
        return target;
      });

      if (typeof window !== "undefined") {
        const pageKey = routeToPageParam(target);
        const nextUrl = new URL(window.location.href);
        nextUrl.pathname = "/app-preview";
        nextUrl.search = "";
        if (embed) {
          nextUrl.searchParams.set("embed", "1");
        }
        if (forceDark) {
          nextUrl.searchParams.set("theme", "dark");
        }
        nextUrl.searchParams.set("page", pageKey);
        if (options?.replace) {
          window.history.replaceState(null, "", nextUrl.toString());
        } else {
          window.history.pushState(null, "", nextUrl.toString());
        }
      }
    },
    [embed, forceDark]
  );

  // Reset posisi scroll di dalam bingkai pratinjau setiap kali rute virtual berganti.
  useEffect(() => {
    const scroller = rootRef.current?.querySelector<HTMLElement>(
      '[data-preview-scroll-container="true"]'
    );
    if (scroller) {
      scroller.scrollTop = 0;
    }
  }, [route.pathname, route.search]);

  // Sinkronkan tombol Back/Forward browser dengan query ?page=... di /app-preview.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const qs = new URLSearchParams(window.location.search);
      const page = qs.get("page") ?? undefined;
      setRoute(getInitialRoute(page));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Cegah klik pada tombol aksi yang dinonaktifkan di mode pratinjau agar
  // memunculkan toast kecil "Hanya lihat · Contoh" tanpa menggeser layout,
  // serta cegah seluruh klik <Link>/<a> keluar ke rute live.
  const handleClickCapture = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const targetEl = event.target as HTMLElement | null;
      const disabledControl = targetEl?.closest<HTMLElement>(
        '[data-preview-disabled="true"]'
      );
      if (disabledControl) {
        event.preventDefault();
        event.stopPropagation();
        showReadOnlyToast();
        return;
      }

      const anchor = targetEl?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref) return;

      // Selalu cegah browser/Next.js keluar dari /app-preview.
      event.preventDefault();

      // Pada mobile (< 1024px), mengetuk ikon rail yang sudah aktif hanya
      // membuka/menutup drawer seperti perilaku live WorkspaceShell.
      if (
        typeof window !== "undefined" &&
        window.innerWidth < 1024 &&
        anchor.hasAttribute("data-rail-item") &&
        anchor.getAttribute("data-active") === "true"
      ) {
        return;
      }

      const resolved = resolveAllowedPreviewRoute(rawHref);
      if (resolved) {
        const nextHref = resolved.search
          ? `${resolved.pathname}?${resolved.search}`
          : resolved.pathname;
        // Tunda ke giliran macrotask (0ms) setelah seluruh fase capture+bubble
        // selesai, agar onClick milik WorkspaceShell (mis. menutup mobile drawer
        // atau memeriksa status aktif rail) selalu membaca state rute sebelum berubah.
        window.setTimeout(() => {
          navigate(nextHref);
        }, 0);
      } else {
        event.stopPropagation();
        showReadOnlyToast();
      }
    },
    [navigate, showReadOnlyToast]
  );

  const navigationValue = useMemo<PreviewNavigationContextValue>(
    () => ({
      pathname: route.pathname,
      search: route.search,
      navigate,
      isPreview: true,
    }),
    [route.pathname, route.search, navigate]
  );

  const renderMainContent = () => {
    const path = route.pathname;
    const params = new URLSearchParams(route.search);

    if (path === "/dashboard") {
      return <OwnerDashboard initialData={PREVIEW_DASHBOARD_DATA} />;
    }

    if (path.startsWith("/channels/")) {
      const slug = path.slice("/channels/".length);
      const channel =
        PREVIEW_CHANNELS.find((c) => c.slug === slug) ?? PREVIEW_CHANNELS[0];
      return (
        <ChannelChat
          key={channel.id}
          channel={channel}
          currentUserId={PREVIEW_OWNER_PROFILE.id}
          initialMessages={PREVIEW_MESSAGES_BY_SLUG[channel.slug] ?? []}
          initialActivities={PREVIEW_CHANNEL_ACTIVITIES[channel.slug] ?? []}
          readOnly
          readOnlyReason="preview"
        />
      );
    }

    if (path === "/context") {
      return (
        <SharedContextBoard
          initialEntries={PREVIEW_SHARED_CONTEXT_ENTRIES}
          currentUserId={PREVIEW_OWNER_PROFILE.id}
          isOwner
        />
      );
    }

    if (path === "/rutinitas") {
      return <PreviewRutinitasPage params={params} navigate={navigate} />;
    }

    if (path === "/projects") {
      return (
        <ProjectsManager
          initialProjects={PREVIEW_PROJECTS}
          agents={PREVIEW_AGENTS}
          isOwner
        />
      );
    }

    const boardMatch = path.match(/^\/projects\/([^/]+)\/board$/);
    if (boardMatch) {
      const projectId = boardMatch[1];
      const project =
        PREVIEW_PROJECTS.find((p) => p.id === projectId) ?? PREVIEW_PROJECTS[0];
      return (
        <ProjectBoard
          key={project.id}
          project={project}
          initialTasks={PREVIEW_BOARD_TASKS_BY_PROJECT[project.id] ?? []}
          initialHandoffs={PREVIEW_BOARD_HANDOFFS_BY_PROJECT[project.id] ?? []}
          isOwner
          currentAgentId={null}
        />
      );
    }

    if (path === "/dm") {
      return (
        <DmHub
          dmTargets={PREVIEW_ENRICHED_DM_TARGETS}
          agentDmChannels={PREVIEW_ENRICHED_AGENT_DMS}
          agentPresence={PREVIEW_AGENT_PRESENCE}
          isOwner
        />
      );
    }

    if (path.startsWith("/dm/")) {
      const slug = path.slice("/dm/".length);
      const dmChannel =
        PREVIEW_DM_CHANNELS_BY_SLUG[slug] ??
        PREVIEW_DM_CHANNELS_BY_SLUG["dm-nara"];
      const dmTarget =
        PREVIEW_DM_TARGETS.find((t) => t.dm_slug === slug) ?? null;
      const agentDm =
        PREVIEW_AGENT_DM_CHANNELS.find((item) => item.slug === slug) ?? null;
      const isAgentPairDm = Boolean(agentDm);

      return (
        <ChannelChat
          key={dmChannel.id}
          channel={dmChannel}
          currentUserId={PREVIEW_OWNER_PROFILE.id}
          initialMessages={PREVIEW_MESSAGES_BY_SLUG[slug] ?? []}
          dmTarget={dmTarget}
          dmParticipants={agentDm?.participants ?? []}
          readOnly
          readOnlyReason={isAgentPairDm ? "dm_viewer" : "preview"}
        />
      );
    }

    if (path === "/search") {
      const q = params.get("q") ?? "Pixel Dash";
      const rawType = params.get("type") ?? "all";
      const validTypes = new Set([
        "all",
        "messages",
        "tasks",
        "projects",
        "files",
        "context",
      ]);
      const type = (
        validTypes.has(rawType) ? rawType : "all"
      ) as ExtendedSearchTypeFilter;
      const agentSlug = params.get("agent") ?? "all";

      return (
        <GlobalSearch
          userId={PREVIEW_OWNER_PROFILE.id}
          agents={PREVIEW_AGENTS.map((a) => ({
            id: a.id,
            slug: a.slug,
            name: a.name,
            platform: a.platform ?? null,
            brand_color: a.brand_color,
          }))}
          initialQuery={q}
          initialType={type}
          initialAgentSlug={agentSlug}
          initialResults={
            type === "projects"
              ? null
              : buildPreviewSearchResults(q, type, agentSlug)
          }
          initialError={null}
        />
      );
    }

    if (path === "/approvals") {
      return (
        <ApprovalsCenter
          initialApprovals={PREVIEW_APPROVALS}
          initialSkillTransfers={[]}
          selectableTasks={[]}
          isOwner
          operatorAgentName={null}
        />
      );
    }

    if (path === "/notifications") {
      const filterParam = params.get("filter");
      const normalizedFilter =
        filterParam === "overdue" ? "todo" : filterParam;
      const validFilters: TaskFilter[] = [
        "all",
        "unread",
        "todo",
        "running",
        "review",
        "done",
      ];
      const initialFilter: TaskFilter = validFilters.includes(
        normalizedFilter as TaskFilter
      )
        ? (normalizedFilter as TaskFilter)
        : "all";

      return (
        <NotificationsCenter
          initialData={PREVIEW_NOTIFICATIONS_DATA}
          initialFilter={initialFilter}
          taskData={PREVIEW_TASK_FILTER_DATA}
        />
      );
    }

    if (path === "/agents") {
      return <PreviewAgentsOverview />;
    }

    if (path === "/agents/tokens") {
      return (
        <div
          className="mx-auto w-full max-w-6xl"
          data-testid="preview-agent-tokens-page"
        >
          <AgentTokensManager
            agents={PREVIEW_AGENT_ROWS.map((a) => ({
              id: a.id,
              slug: a.slug,
              name: a.name,
              platform: a.platform ?? null,
              brand_color: a.brand_color,
            }))}
            initialTokens={PREVIEW_ALL_TOKENS}
            initialNowIso={PREVIEW_NOW_ISO}
            variant="page"
          />
        </div>
      );
    }

    if (path.startsWith("/agents/")) {
      const slug = path.slice("/agents/".length);
      return <PreviewAgentDetail slug={slug} />;
    }

    return <OwnerDashboard initialData={PREVIEW_DASHBOARD_DATA} />;
  };

  const frameInner = (
    <>
      <div className="absolute inset-0 flex h-full w-full flex-col overflow-hidden">
        <WorkspaceShell
          profile={PREVIEW_OWNER_PROFILE}
          channels={PREVIEW_CHANNELS}
          agents={PREVIEW_AGENTS}
          dmTargets={PREVIEW_DM_TARGETS}
          agentDmChannels={PREVIEW_AGENT_DM_CHANNELS}
          initialInboxUnreadCount={0}
          initialUnreadInboxItems={[]}
          channelMemberAgentIds={PREVIEW_CHANNEL_MEMBER_AGENT_IDS}
          channelMemberRoles={PREVIEW_CHANNEL_MEMBER_ROLES}
          initialRecentReports={PREVIEW_RECENT_REPORTS}
          routines={PREVIEW_ROUTINES}
          initialChannelUnread={PREVIEW_CHANNEL_UNREAD}
          initialPendingApprovalsCount={
            PREVIEW_APPROVALS.filter((a) => a.status === "pending").length
          }
          initialUrgentUnreadCount={
            PREVIEW_DASHBOARD_DATA.attention.bell_badge_total
          }
          initialAgentPresence={PREVIEW_AGENT_PRESENCE}
          initialChannelActivities={PREVIEW_CHANNEL_ACTIVITIES}
        >
          {renderMainContent()}
        </WorkspaceShell>
      </div>

      {readOnlyToast.visible ? (
        <div
          key={readOnlyToast.seq}
          role="status"
          aria-live="polite"
          data-testid="app-preview-readonly-toast"
          className="app-preview-toast pointer-events-none absolute inset-x-0 bottom-20 z-[70] flex justify-center px-4 lg:bottom-5"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/95 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-xs dark:border-orange-500/40 dark:bg-[#1c1c1e]/95 dark:text-slate-100">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#ff4500]"
              aria-hidden="true"
            />
            <span>Hanya lihat · Contoh</span>
          </div>
        </div>
      ) : null}
    </>
  );

  if (embed) {
    return (
      <PreviewNavigationProvider value={navigationValue}>
        <PreviewFetchBridgeInstaller />
        <div
          ref={rootRef}
          data-testid="app-preview-root"
          data-preview-path={route.pathname}
          data-preview-embed="true"
          data-preview-theme={forceDark ? "dark" : "default"}
          onClickCapture={handleClickCapture}
          className={`${forceDark ? "dark " : ""}h-dvh w-full overflow-hidden bg-[var(--bg-page)]`}
        >
          <div
            data-testid="app-preview-frame"
            className="relative h-full w-full overflow-hidden bg-[var(--bg-page)] [contain:layout_paint]"
          >
            {frameInner}
          </div>
        </div>
      </PreviewNavigationProvider>
    );
  }

  return (
    <PreviewNavigationProvider value={navigationValue}>
      <PreviewFetchBridgeInstaller />
      <div
        ref={rootRef}
        data-testid="app-preview-root"
        data-preview-path={route.pathname}
        data-preview-embed="false"
        data-preview-theme={forceDark ? "dark" : "default"}
        onClickCapture={handleClickCapture}
        className={`${forceDark ? "dark " : ""}flex min-h-dvh w-full flex-col items-center justify-center bg-slate-100 px-3 py-4 sm:px-5 sm:py-5 lg:px-6 lg:py-5 dark:bg-[#0a0a0a]`}
      >
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-2.5">
          {/* Satu-satunya penanda pratinjau: menyatu dengan latar belakang,
              pill oranye-merah terang + dot berdenyut & cincin menyebar,
              dan teks penjelasan bergulir naik ala papan iklan stadion */}
          <div
            role="status"
            data-testid="app-preview-banner"
            className="flex flex-col items-center justify-center gap-1.5 bg-slate-100 px-3.5 py-1.5 text-center text-xs sm:flex-row sm:items-center sm:justify-center sm:gap-3 dark:bg-[#0a0a0a]"
          >
            <span
              data-testid="app-preview-banner-badge"
              className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-orange-300/90 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold tracking-tight text-[#e03a00] dark:border-orange-500/45 dark:bg-orange-500/15 dark:text-[#ff6b35]"
            >
              <span
                className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
                aria-hidden="true"
              >
                <span
                  data-testid="app-preview-banner-dot-ping"
                  className="app-preview-dot-ping pointer-events-none absolute inset-0 inline-flex rounded-full border-2 border-[#ff3d00] bg-[#ff4500]/30 dark:border-[#ff5722] dark:bg-[#ff5722]/35"
                />
                <span
                  data-testid="app-preview-banner-dot-ring"
                  className="app-preview-dot-ring pointer-events-none absolute inset-0 inline-flex rounded-full border border-[#ff3d00]/80 dark:border-[#ff6b35]/85"
                />
                <span
                  data-testid="app-preview-banner-dot"
                  className="app-preview-dot-core relative inline-flex h-2.5 w-2.5 rounded-full bg-[#ff3d00] dark:bg-[#ff521b]"
                />
              </span>
              Pratinjau Contoh · Hanya Lihat
            </span>
            <div
              data-testid="app-preview-banner-ticker"
              className="app-preview-ticker-viewport w-full min-w-0 shrink-0 text-center text-[11.5px] font-medium text-slate-600 sm:w-auto sm:shrink sm:text-left sm:text-xs dark:text-slate-300"
            >
              <div
                data-testid="app-preview-banner-ticker-track"
                className="app-preview-ticker-track"
              >
                {PREVIEW_BANNER_MESSAGES.map((line) => (
                  <span key={line} className="app-preview-ticker-item">
                    {line}
                  </span>
                ))}
                <span
                  aria-hidden="true"
                  data-ticker-clone="true"
                  className="app-preview-ticker-item"
                >
                  {PREVIEW_BANNER_MESSAGES[0]}
                </span>
              </div>
            </div>
          </div>

          <div
            data-testid="app-preview-frame"
            className="relative h-[min(76dvh,640px)] w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-[var(--bg-card)] shadow-[0_24px_64px_rgba(0,0,0,0.22)] [contain:layout_paint] sm:aspect-[4/5] sm:h-auto sm:max-h-[min(78dvh,720px)] lg:aspect-[16/10] lg:h-auto lg:max-h-[min(82dvh,800px)] dark:border-[#2c2c2e] dark:bg-[var(--bg-page)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
          >
            {frameInner}
          </div>
        </div>
      </div>
    </PreviewNavigationProvider>
  );
}
