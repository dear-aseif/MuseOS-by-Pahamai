import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AgentCard } from "@/components/agent-card";
import {
  AgentsAutoOpenModal,
  AgentsDeletedNotice,
  OpenAddAgentButton,
} from "@/components/agents-page-client";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchAgentAdminData } from "@/lib/workspace/agent-admin-data";
import {
  fetchOwnerOperationalAttentionCounts,
  markAttentionSeen,
} from "@/lib/workspace/attention";

export const dynamic = "force-dynamic";

/**
 * Ringkasan menu Agent (khusus Owner): daftar semua agent.
 * Klik satu agent untuk membuka detailnya, atau daftarkan agent baru
 * dari tombol di kanan atas.
 */
export default async function AgentsPage() {
  const { supabase, profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  const { agents, healthItems } = await fetchAgentAdminData(supabase);

  // Owner membuka halaman Agent = agent offline sudah dilihat, angka
  // lonceng untuk komponen itu hilang sampai ada yang baru offline.
  if (profile) {
    const raw = await fetchOwnerOperationalAttentionCounts(supabase);
    await markAttentionSeen(supabase, profile.id, "offline_agents", raw.offlineAgents);
  }
  const avatarUrlByAgentId = new Map(
    healthItems.map((item) => [item.agent.id, item.agent.avatar_url ?? null])
  );

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Suspense fallback={null}>
        <AgentsAutoOpenModal />
      </Suspense>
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
        description="Semua urusan agent ada di sini: siapa saja agent-nya, token API mereka, dan monitor resource VM masing-masing. Pilih satu agent di sidebar atau kartu di bawah untuk melihat detailnya."
        rightSlot={
          <OpenAddAgentButton
            label="Daftarkan Agent"
            testId="agents-header-add-btn"
            className="self-start"
          />
        }
      />

      <Suspense fallback={null}>
        <AgentsDeletedNotice />
      </Suspense>

      <section aria-labelledby="daftar-agent-heading" className="mt-6">
        <h2
          id="daftar-agent-heading"
          className="text-lg font-semibold text-slate-900 dark:text-slate-100"
        >
          Daftar Agent
        </h2>

        {agents.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {agents.map((agent) => (
              <Link
                key={agent.id}
                href={`/agents/${agent.slug}`}
                data-testid={`agent-overview-link-${agent.slug}`}
                className="block rounded-2xl transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:focus-visible:ring-slate-400"
              >
                <AgentCard
                  agent={agent}
                  avatarUrl={avatarUrlByAgentId.get(agent.id) ?? null}
                  hideSlug
                />
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Belum ada agent terdaftar.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Mulai dengan mendaftarkan agent pertama Anda.
            </p>
            <OpenAddAgentButton />
          </div>
        )}
      </section>
    </div>
  );
}
