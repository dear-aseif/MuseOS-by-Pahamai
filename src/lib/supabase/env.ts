import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface SupabaseEnvConfig {
  url: string | null;
  anonKey: string | null;
  serviceRoleKey: string | null;
  missingVars: string[];
}

function normalizeEnvValue(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function readCloudflareEnvRecord(): Promise<Record<string, unknown>> {
  try {
    const context = await getCloudflareContext({ async: true });
    return (context.env ?? {}) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Membaca konfigurasi variabel lingkungan Supabase pada runtime server.
 * Mendukung Cloudflare Workers (melalui getCloudflareContext) maupun Node.js lokal (process.env).
 */
export async function getSupabaseServerEnv(): Promise<SupabaseEnvConfig> {
  const cfEnv = await readCloudflareEnvRecord();
  const nodeEnv = process.env as Record<string, string | undefined>;

  const url =
    normalizeEnvValue(cfEnv["NEXT_PUBLIC_SUPABASE_URL"]) ??
    normalizeEnvValue(nodeEnv["NEXT_PUBLIC_SUPABASE_URL"]);

  const anonKey =
    normalizeEnvValue(cfEnv["NEXT_PUBLIC_SUPABASE_ANON_KEY"]) ??
    normalizeEnvValue(nodeEnv["NEXT_PUBLIC_SUPABASE_ANON_KEY"]);

  const serviceRoleKey =
    normalizeEnvValue(cfEnv["SUPABASE_SERVICE_ROLE_KEY"]) ??
    normalizeEnvValue(nodeEnv["SUPABASE_SERVICE_ROLE_KEY"]);

  const missingVars: string[] = [];
  if (!url) missingVars.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!anonKey) missingVars.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!serviceRoleKey) missingVars.push("SUPABASE_SERVICE_ROLE_KEY");

  return {
    url,
    anonKey,
    serviceRoleKey,
    missingVars,
  };
}
