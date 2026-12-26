import Link from "next/link";
import { redirect } from "next/navigation";
import { DailyReportsView } from "@/components/daily-reports-view";
import { TemplatesManager } from "@/components/templates-manager";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import {
  getWorkspaceShellContext,
  type WorkspaceAgent,
} from "@/lib/workspace/data";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  fetchDailyReportsByDate,
  fetchOperatorReportHistory,
  getTodayWitaDate,
  isValidIsoDate,
} from "@/lib/workspace/reports";
import {
  fetchTemplatesAndGeneratedTasks,
  runDueTemplatesAutoCheck,
} from "@/lib/workspace/templates";

export const dynamic = "force-dynamic";

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

type RutinitasView = "daftar" | "laporan" | "template" | "tambah";

interface RutinitasPageProps {
  searchParams: Promise<{ date?: string; view?: string; id?: string }>;
}

/**
 * Rumah rutinitas: halaman daftar adalah halaman pengelolaannya.
 * Laporan Harian rutinitas bawaan paling atas, lalu rutinitas terjadwal.
 * Klik satu rutinitas membuka isinya saja. Kalender Bersama rumah sendiri
 * di /calendar.
 */
export default async function RutinitasPage({
  searchParams,
}: RutinitasPageProps) {
  const { date: requestedDate, view: requestedView, id: selectedId } =
    await searchParams;

  // Tautan lama: kalender pindah rumah, kelola adalah daftar ini sendiri.
  if (requestedView === "kalender") redirect("/calendar");

  const view: RutinitasView =
    requestedView === "laporan" ||
    requestedView === "template" ||
    requestedView === "tambah"
      ? requestedView
      : "daftar";
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    redirect("/login");
  }

  const isOwner = profile.role === "owner";
  const todayWita = getTodayWitaDate();
  const selectedDate = isValidIsoDate(requestedDate)
    ? requestedDate!
    : todayWita;

  if (isOwner && view === "laporan" && selectedDate === todayWita) {
    await supabase
      .from("daily_reports")
      .update({ owner_read_at: new Date().toISOString() })
      .eq("report_date", todayWita)
      .is("owner_read_at", null)
      .not("blockers_text", "is", null)
      .neq("blockers_text", "");
  }

  const { generatedCount, generatedTaskCount, generatedRunCount } =
    await runDueTemplatesAutoCheck(supabase, user.id);

  const [
    agentsResult,
    ownerReportsResult,
    shellCtx,
    operatorHistoryResult,
    templatesData,
    projectsData,
  ] = await Promise.all([
    withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .select(
            "id, slug, name, platform, division, description, brand_color, is_orchestrator"
          )
          .eq("is_active", true),
      () =>
        supabase
          .from("agents")
          .select(
            "id, slug, name, division, description, brand_color, is_orchestrator"
          )
          .eq("is_active", true)
    ),
    isOwner
      ? fetchDailyReportsByDate(supabase, selectedDate)
      : Promise.resolve({ reports: [] }),
    getWorkspaceShellContext(),
    !isOwner && profile.agent_id
      ? fetchOperatorReportHistory(supabase, profile.agent_id)
      : Promise.resolve({ reports: [] }),
    fetchTemplatesAndGeneratedTasks(supabase),
    fetchVisibleProjects(supabase),
  ]);

  // Foto avatar hidup di users, dipetakan shell per agent. Tanpa peta ini
  // komponen Avatar jatuh balik ke inisial.
  const allAgents = ((agentsResult.data ?? []) as WorkspaceAgent[])
    .map((agent) => ({
      ...agent,
      avatar_url: shellCtx.avatarMaps.byAgentId[agent.id] ?? null,
    }))
    .sort(
    (a, b) => {
      const rankA = AGENT_ORDER[a.slug] ?? 99;
      const rankB = AGENT_ORDER[b.slug] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    }
  );

  const agentSlugToDmSlug: Record<string, string> = {};
  for (const target of shellCtx.shell.dmTargets) {
    if (!target.is_owner) {
      agentSlugToDmSlug[target.target_key] = target.dm_slug;
    }
  }

  const selectableChannels = shellCtx.shell.channels
    .filter((ch) => !ch.project_archived && ch.kind !== "dm")
    .map((ch) => ({
      slug: ch.slug,
      name: ch.name,
      kind: ch.kind,
      owner_only_write: Boolean(ch.owner_only_write),
    }));

  const operatorAgent =
    allAgents.find((a) => a.id === profile.agent_id) ?? null;
  const selectedTemplate =
    view === "template"
      ? (templatesData.templates.find((t) => t.id === selectedId) ?? null)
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
            view === "daftar" || view === "tambah" ? (
              <>
                <Link
                  href="/calendar"
                  aria-label="Kalender Bersama"
                  title="Kalender Bersama"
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
                </Link>
                <Link
                  href="/rutinitas?view=tambah"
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
                </Link>
              </>
            ) : undefined
          }
        />
      </div>

      {view === "laporan" ? (
        <DailyReportsView
          isOwner={isOwner}
          todayWita={todayWita}
          selectedDate={isOwner ? selectedDate : todayWita}
          allAgents={isOwner ? allAgents : []}
          ownerReports={ownerReportsResult.reports}
          operatorAgent={isOwner ? null : operatorAgent}
          operatorHistory={operatorHistoryResult.reports}
          agentDmSlugs={agentSlugToDmSlug}
        />
      ) : view === "template" && !selectedTemplate ? (
        <div
          data-testid="rutinitas-not-found"
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
        >
          Rutinitas ini tidak ditemukan atau sudah dihapus.{" "}
          <Link href="/rutinitas" className="font-semibold hover:underline">
            Kembali ke daftar rutinitas
          </Link>
        </div>
      ) : (
        <>
          {view === "daftar" || view === "tambah" ? (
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
                  className={buttonClasses("secondary", "sm", "base", "relative z-10")}
                >
                  Buka
                </Link>
              </div>
            </article>
          ) : null}

          <TemplatesManager
            todayWita={templatesData.todayWita}
            renderedAtIso={new Date().toISOString()}
            initialTemplates={templatesData.templates}
            initialGeneratedTasks={templatesData.generatedTasks}
            initialRoutineRuns={templatesData.routineRuns}
            projects={projectsData.projects}
            channels={selectableChannels}
            autoGeneratedCount={generatedCount}
            autoGeneratedTaskCount={generatedTaskCount}
            autoGeneratedRunCount={generatedRunCount}
            autoOpenCreate={view === "tambah"}
            mode={view === "template" ? "detail" : "list"}
          />
        </>
      )}
    </div>
  );
}
