import { redirect } from "next/navigation";
import { DmHub } from "@/components/dm-hub";
import { getCurrentProfile } from "@/lib/auth/profile";
import { getWorkspaceShellData } from "@/lib/workspace/data";
import {
  fetchDmSummariesBatch,
  sortAgentDmsByRecent,
  sortDmTargetsByRecent,
} from "@/lib/workspace/dm-list";

export const dynamic = "force-dynamic";

export default async function DmIndexPage() {
  const [{ supabase, user, profile }, shell] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellData(),
  ]);

  if (!user || !profile || !profile.is_active) {
    redirect("/login");
  }

  const { dmTargets, agentDmChannels, agentPresence } = shell;

  const readOnlySlugs = new Set(agentDmChannels.map((c) => c.slug));
  const allSlugs = [
    ...dmTargets.map((t) => t.dm_slug),
    ...agentDmChannels.map((c) => c.slug),
  ];

  const summaries = await fetchDmSummariesBatch(
    supabase,
    user.id,
    allSlugs,
    readOnlySlugs
  );

  const enrichedTargets = sortDmTargetsByRecent(dmTargets, summaries);
  const enrichedAgentDms = sortAgentDmsByRecent(agentDmChannels, summaries);

  return (
    <DmHub
      dmTargets={enrichedTargets}
      agentDmChannels={enrichedAgentDms}
      agentPresence={agentPresence}
      isOwner={profile.role === "owner"}
    />
  );
}
