import { redirect } from "next/navigation";
import { AgentTokensManager } from "@/components/agent-tokens-manager";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchAgentAdminData } from "@/lib/workspace/agent-admin-data";

export const dynamic = "force-dynamic";

/**
 * Semua token API agent (khusus Owner). Token per agent juga bisa dikelola
 * dari halaman detail masing-masing agent di menu Agent.
 */
export default async function AgentTokensPage() {
  const { supabase, profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  const { agents, tokens, now } = await fetchAgentAdminData(supabase);

  return (
    <div className="mx-auto w-full max-w-6xl">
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
        variant="page"
      />
    </div>
  );
}
