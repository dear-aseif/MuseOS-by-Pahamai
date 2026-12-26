import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchOwnerAgentTokens } from "@/lib/agent-api/tokens";
import { fetchAgentsConnectionProbe } from "@/lib/supabase/probe";
import { fetchAgentHealth } from "@/lib/workspace/agent-health";

/**
 * Data bersama halaman menu Agent (khusus Owner): daftar agent, token API,
 * dan kesehatan agent. Dipakai ringkasan, detail per agent, dan halaman
 * semua token supaya ketiganya membaca sumber yang sama.
 */
export async function fetchAgentAdminData(supabase: SupabaseClient) {
  const now = new Date();
  const [probe, tokensRes] = await Promise.all([
    fetchAgentsConnectionProbe(),
    fetchOwnerAgentTokens(supabase),
  ]);
  const healthRes = await fetchAgentHealth(supabase, {
    tokens: tokensRes.tokens,
    now,
  });

  return {
    agents: probe.agents,
    tokens: tokensRes.tokens,
    tokensError: tokensRes.error,
    healthItems: healthRes.items,
    healthError: healthRes.error,
    now,
  };
}
