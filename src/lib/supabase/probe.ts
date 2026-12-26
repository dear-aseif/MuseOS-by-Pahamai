import { createClient } from "@supabase/supabase-js";
import type { AgentRow } from "@/types/database";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";

export type ConnectionState = "connected" | "unconfigured" | "error";

export interface DatabaseProbeResult {
  state: ConnectionState;
  message: string;
  checkedAt: string;
  latencyMs: number | null;
  missingVars: string[];
  agents: AgentRow[];
}

const AGENT_SORT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

/**
 * Mengambil status koneksi Supabase dan daftar 4 agent MuseOS dari server.
 * Menggunakan SUPABASE_SERVICE_ROLE_KEY khusus di sisi server agar RLS tetap ketat
 * tanpa membuka akses anonim ke tabel database sebelum fitur login dibangun pada task berikutnya.
 */
export async function fetchAgentsConnectionProbe(): Promise<DatabaseProbeResult> {
  const checkedAt = new Date().toISOString();
  const env = await getSupabaseServerEnv();

  if (!env.url || !env.serviceRoleKey) {
    return {
      state: "unconfigured",
      message:
        "Konfigurasi variabel lingkungan Supabase belum lengkap. Atur variabel pada .env.local atau Cloudflare Workers Secrets.",
      checkedAt,
      latencyMs: null,
      missingVars: env.missingVars,
      agents: [],
    };
  }

  const startedAt = Date.now();

  try {
    const supabase = createClient(env.url, env.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data, error } = await withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .select(
            "id, slug, name, platform, division, description, brand_color, is_orchestrator, is_active, created_at, updated_at"
          )
          .eq("is_active", true),
      () =>
        supabase
          .from("agents")
          .select(
            "id, slug, name, division, description, brand_color, is_orchestrator, is_active, created_at, updated_at"
          )
          .eq("is_active", true)
    );

    const latencyMs = Date.now() - startedAt;

    if (error) {
      return {
        state: "error",
        message: `Query ke tabel agents gagal: ${error.message}`,
        checkedAt,
        latencyMs,
        missingVars: env.missingVars,
        agents: [],
      };
    }

    const agents = ((data ?? []) as AgentRow[]).sort((a, b) => {
      const rankA = AGENT_SORT_ORDER[a.slug] ?? 99;
      const rankB = AGENT_SORT_ORDER[b.slug] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    });

    if (agents.length === 0) {
      return {
        state: "connected",
        message:
          "Koneksi Supabase berhasil, tetapi tabel agents belum memiliki data. Jalankan migrasi seed agents terlebih dahulu.",
        checkedAt,
        latencyMs,
        missingVars: env.missingVars,
        agents: [],
      };
    }

    return {
      state: "connected",
      message: `Koneksi database aktif dan berhasil membaca ${agents.length} agent dari tabel agents.`,
      checkedAt,
      latencyMs,
      missingVars: env.missingVars,
      agents,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const detail =
      err instanceof Error ? err.message : "Terjadi kesalahan jaringan yang tidak diketahui.";
    return {
      state: "error",
      message: `Tidak dapat menghubungi Supabase: ${detail}`,
      checkedAt,
      latencyMs,
      missingVars: env.missingVars,
      agents: [],
    };
  }
}
