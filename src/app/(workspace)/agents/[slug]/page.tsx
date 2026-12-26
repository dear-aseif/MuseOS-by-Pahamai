import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AgentCard } from "@/components/agent-card";
import { AgentDisplayName } from "@/components/agent-display-name";
import { AgentTokensManager } from "@/components/agent-tokens-manager";
import { AgentVmMonitorPanel } from "@/components/agent-vm-monitor-panel";
import { DeleteAgentSection } from "@/components/delete-agent-section";
import { getCurrentProfile } from "@/lib/auth/profile";
import { hasVmMonitor } from "@/lib/server/vm-monitor";
import { fetchAgentAdminData } from "@/lib/workspace/agent-admin-data";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";

export const dynamic = "force-dynamic";

/**
 * Detail satu agent (khusus Owner): profil, kesehatan, Monitor Resource VM,
 * dan token API milik agent itu. Semua kebutuhan satu agent dalam satu
 * halaman supaya pengguna baru tidak perlu berpindah-pindah.
 */
export default async function AgentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { supabase, profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  const [{ agents, tokens, healthItems, healthError, now }, vmMonitorReady] =
    await Promise.all([
      fetchAgentAdminData(supabase),
      hasVmMonitor(),
    ]);

  const agent = agents.find((item) => item.slug === slug);
  if (!agent) {
    notFound();
  }

  const healthItem =
    healthItems.find((item) => item.agent.id === agent.id) ?? null;

  const { data: lastReport } = await supabase
    .from("daily_reports")
    .select("report_date")
    .eq("agent_id", agent.id)
    .order("report_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastReportDateLabel = lastReport?.report_date
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Makassar",
      }).format(new Date(`${lastReport.report_date}T12:00:00+08:00`))
    : null;


  const agentBaseName = getAgentDisplayParts(agent).baseName;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
          <AgentDisplayName agent={agent} />
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Profil, kesehatan koneksi, monitor resource VM, dan token API
          dalam satu halaman.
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
          {vmMonitorReady ? (
            <a
              href={`/api/vm-monitor?agent=${encodeURIComponent(agent.slug)}`}
              target="_blank"
              rel="noreferrer"
              referrerPolicy="no-referrer"
              data-testid="agent-vm-monitor-open-link"
              className="inline-flex h-8 min-h-8 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Lihat Detail
            </a>
          ) : null}
        </div>

        {vmMonitorReady ? (
          <AgentVmMonitorPanel agentSlug={agent.slug} agentName={agentBaseName} />
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-800/40">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Monitor belum terhubung ke MuseOS.
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Owner perlu memasang variabel lingkungan{" "}
              <code className="font-mono">VM_MONITOR_URL</code> di Cloudflare
              berisi alamat monitor VM lengkap dengan kuncinya. Sesudah itu
              panel monitor VM {agentBaseName} tampil di sini.
            </p>
          </div>
        )}
      </section>

      <section data-testid="agent-health-panel" className="min-w-0">
        <AgentCard
          agent={agent}
          avatarUrl={healthItem?.agent.avatar_url ?? null}
          avatarChangeSlug={agent.slug}
          hidePlatform
          canRename
          health={healthItem}
          healthError={healthError}
          lastReportDateLabel={lastReportDateLabel}
        />
      </section>
      </div>

      <div className="mt-6">
        <AgentTokensManager
          agents={agents.map((a) => ({
            id: a.id,
            slug: a.slug,
            name: a.name,
            platform: a.platform ?? null,
            brand_color: a.brand_color,
          }))}
          initialTokens={tokens}
          initialNowIso={now.toISOString()}
          fixedAgentId={agent.id}
        />
      </div>

      <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
        Butuh melihat token semua agent sekaligus?{" "}
        <Link
          href="/agents/tokens"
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
