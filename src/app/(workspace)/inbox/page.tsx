import { redirect } from "next/navigation";
import { AgentInbox } from "@/components/agent-inbox";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import { fetchAgentInboxItems } from "@/lib/workspace/inbox";

export const dynamic = "force-dynamic";

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

/**
 * Inbox: item masuk yang perlu ditindaklanjuti. Pintu masuknya panel
 * lonceng top bar. Owner melihat inbox semua agent secara hanya lihat,
 * operator melihat inbox agentnya sendiri.
 */
export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string; item?: string }>;
}) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    redirect("/login");
  }

  const { agent: requestedSlug, item: requestedItemId } = await searchParams;
  const isOwner = profile.role === "owner";
  const { data: agentsData } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("agents")
        .select("id, slug, name, platform, division, description, brand_color, is_orchestrator")
        .eq("is_active", true),
    () =>
      supabase
        .from("agents")
        .select("id, slug, name, division, description, brand_color, is_orchestrator")
        .eq("is_active", true)
  );

  const allAgents = ((agentsData ?? []) as WorkspaceAgent[]).sort((a, b) => {
    const rankA = AGENT_ORDER[a.slug] ?? 99;
    const rankB = AGENT_ORDER[b.slug] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name);
  });

  let selectedAgent: WorkspaceAgent | null = null;
  if (isOwner) {
    if (requestedSlug) {
      selectedAgent =
        allAgents.find((a) => a.slug === requestedSlug) ?? allAgents[0] ?? null;
    } else if (requestedItemId) {
      const { data: itemRow } = await supabase
        .from("agent_inbox_items")
        .select("agent_id")
        .eq("id", requestedItemId)
        .maybeSingle();
      selectedAgent =
        allAgents.find((a) => a.id === itemRow?.agent_id) ??
        allAgents[0] ??
        null;
    } else {
      selectedAgent = allAgents[0] ?? null;
    }
  } else {
    selectedAgent = allAgents.find((a) => a.id === profile.agent_id) ?? null;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-12">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Inbox
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--text-muted)]">
          Item masuk yang perlu ditindaklanjuti: tugas, serah terima, dan
          keputusan persetujuan.
        </p>
      </header>
      {selectedAgent ? (
        <AgentInbox
          key={selectedAgent.id}
          selectedAgent={selectedAgent}
          allAgents={isOwner ? allAgents : []}
          initialItems={
            (await fetchAgentInboxItems(supabase, selectedAgent.id)).items
          }
          isReadOnly={isOwner}
          selectedItemId={requestedItemId ?? null}
        />
      ) : (
        <div
          className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
          data-testid="inbox-unavailable"
        >
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Inbox Belum Tersedia
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Agent yang terikat ke akun ini tidak ditemukan.
          </p>
        </div>
      )}
    </div>
  );
}
