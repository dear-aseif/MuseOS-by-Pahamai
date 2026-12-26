import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import {
  AGENT_TOKEN_PREFIX,
  hashAgentToken,
  isAgentTokenExpired,
  VALID_AGENT_SCOPES,
  type AgentApiScope,
} from "@/lib/agent-api/tokens";
import {
  attachAgentContextToRequest,
  buildSafeErrorDetail,
  logAppError,
  markErrorResponseLogged,
} from "@/lib/server/error-log";

export interface AuthenticatedAgentContext {
  admin: SupabaseClient;
  tokenId: string;
  tokenLabel: string;
  scopes: AgentApiScope[];
  agent: {
    id: string;
    slug: string;
    name: string;
    division: string;
    brand_color: string;
  };
  operatorUserId: string | null;
}

export interface AgentAccessibleChannel {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "general" | "division" | "project";
  agent_id: string | null;
  project_id: string | null;
  owner_only_write?: boolean;
}

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function parsePositiveIntEnv(envKey: string, fallback: number): number {
  const envRecord =
    typeof process !== "undefined"
      ? (process.env as Record<string, string | undefined>)
      : {};
  const raw = envRecord[envKey];
  if (typeof raw !== "string") {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

export const AGENT_API_RATE_LIMIT_MAX = parsePositiveIntEnv(
  "AGENT_API_RATE_LIMIT_MAX",
  300
);

export const AGENT_API_RATE_LIMIT_WINDOW_SECONDS = parsePositiveIntEnv(
  "AGENT_API_RATE_LIMIT_WINDOW_SECONDS",
  300
);

function resolveRequestRoutePath(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "/api/agent";
  }
}

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json(
    { error: message },
    { status, headers: NO_STORE_HEADERS }
  );
}

export async function createServerAdminClient(): Promise<SupabaseClient | null> {
  const env = await getSupabaseServerEnv();
  if (!env.url || !env.serviceRoleKey) {
    return null;
  }
  return createClient(env.url, env.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = header.slice(7).trim();
  if (
    !token ||
    !token.startsWith(AGENT_TOKEN_PREFIX) ||
    token.length < AGENT_TOKEN_PREFIX.length + 32
  ) {
    return null;
  }
  return token;
}

/**
 * Mengautentikasi permintaan endpoint /api/agent/* melalui header Authorization: Bearer <token>.
 * - Token tidak dikenal, format salah, tidak aktif, sudah dicabut, atau sudah kedaluwarsa -> 401.
 * - Token valid tetapi tidak memiliki izin (scope) yang disyaratkan -> 403.
 * - Token valid yang melampaui batas kecepatan per jendela tetap -> 429 + Retry-After.
 * - Setiap pemakaian token valid yang lolos autentikasi & batas kecepatan memperbarui last_used_at.
 */
// Cache operator per agent di memori isolate (TTL 60 detik) untuk jalur
// ringan doorbell: menghindari satu query Supabase tiap polling.
// Perubahan operator tertunda maks 60 detik di jalur ringan saja.
const OPERATOR_CACHE_TTL_MS = 60 * 1000;
const operatorCache = new Map<string, { userId: string | null; at: number }>();

// Batas kecepatan jalur ringan (doorbell) di memori isolate: 30 permintaan
// per menit per token, tanpa query DB. Polling sah jauh di bawah ini;
// token bocor atau loop bug tidak lagi membanjiri DB tanpa batas.
// Per isolate, jadi batas efektif bisa berlipat antar-isolate Cloudflare.
const LIGHTWEIGHT_RATE_LIMIT_MAX = 30;
const LIGHTWEIGHT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const lightweightRateWindows = new Map<
  string,
  { windowStartMs: number; count: number }
>();

function checkLightweightRateLimit(tokenId: string): number | null {
  const nowMs = Date.now();
  const windowStartMs =
    Math.floor(nowMs / LIGHTWEIGHT_RATE_LIMIT_WINDOW_MS) *
    LIGHTWEIGHT_RATE_LIMIT_WINDOW_MS;
  if (lightweightRateWindows.size > 10000) {
    for (const [key, entry] of lightweightRateWindows) {
      if (entry.windowStartMs < windowStartMs) {
        lightweightRateWindows.delete(key);
      }
    }
  }
  const entry = lightweightRateWindows.get(tokenId);
  if (!entry || entry.windowStartMs !== windowStartMs) {
    lightweightRateWindows.set(tokenId, { windowStartMs, count: 1 });
    return null;
  }
  entry.count += 1;
  if (entry.count > LIGHTWEIGHT_RATE_LIMIT_MAX) {
    return Math.max(
      1,
      Math.ceil((windowStartMs + LIGHTWEIGHT_RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
    );
  }
  return null;
}

export async function authenticateAgentRequest(
  request: Request,
  requiredAnyOfScopes: AgentApiScope | AgentApiScope[],
  options?: { lightweight?: boolean }
): Promise<
  | { ok: true; ctx: AuthenticatedAgentContext }
  | { ok: false; response: NextResponse }
> {
  const rawToken = extractBearerToken(request);
  if (!rawToken) {
    return {
      ok: false,
      response: jsonError("Token API agent tidak ditemukan atau tidak valid.", 401),
    };
  }

  const admin = await createServerAdminClient();
  if (!admin) {
    let routePath = "/api/agent";
    try {
      routePath = new URL(request.url).pathname;
    } catch {
      // Gunakan fallback routePath
    }
    await logAppError({
      source: "agent_api",
      route: routePath,
      message: "Konfigurasi server belum lengkap saat autentikasi agent.",
      detail: buildSafeErrorDetail({
        method: request.method,
        route: routePath,
        statusCode: 503,
      }),
      statusCode: 503,
    });
    return {
      ok: false,
      response: markErrorResponseLogged(
        jsonError("Konfigurasi server belum lengkap.", 503)
      ),
    };
  }

  const tokenHash = await hashAgentToken(rawToken);

  const { data: tokenRow, error: tokenError } = await admin
    .from("agent_api_tokens")
    .select(
      `
      id,
      agent_id,
      label,
      scopes,
      is_active,
      revoked_at,
      expires_at,
      last_used_at,
      agent:agents!agent_api_tokens_agent_id_fkey(id, slug, name, division, brand_color, is_active)
    `
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (tokenError) {
    const routePath = resolveRequestRoutePath(request);
    await logAppError({
      source: "agent_api",
      route: routePath,
      message: "Gagal memverifikasi token API agent pada database.",
      detail: buildSafeErrorDetail({
        method: request.method,
        route: routePath,
        statusCode: 500,
        error: tokenError,
      }),
      statusCode: 500,
    });
  }

  if (tokenError || !tokenRow) {
    return {
      ok: false,
      response: jsonError("Token API agent tidak dikenal atau telah dicabut.", 401),
    };
  }

  const rawAgent = Array.isArray(tokenRow.agent)
    ? tokenRow.agent[0]
    : tokenRow.agent;

  if (
    !tokenRow.is_active ||
    tokenRow.revoked_at !== null ||
    !rawAgent ||
    !rawAgent.is_active
  ) {
    return {
      ok: false,
      response: jsonError("Token API agent tidak aktif atau telah dicabut.", 401),
    };
  }

  if (isAgentTokenExpired(tokenRow.expires_at)) {
    return {
      ok: false,
      response: jsonError("Token API agent sudah kedaluwarsa.", 401),
    };
  }

  const scopes = ((tokenRow.scopes ?? []) as string[]).filter(
    (s): s is AgentApiScope => VALID_AGENT_SCOPES.has(s)
  );

  const requiredList = Array.isArray(requiredAnyOfScopes)
    ? requiredAnyOfScopes
    : [requiredAnyOfScopes];

  const hasScope = requiredList.some((scope) => scopes.includes(scope));
  if (!hasScope) {
    return {
      ok: false,
      response: jsonError("Token tidak memiliki izin untuk melakukan aksi ini.", 403),
    };
  }

  // Batas kecepatan per token dengan jendela tetap (fixed window).
  // Bila RPC gagal (misalnya migrasi belum diterapkan), lewati batas kecepatan (fail open)
  // dan catat ke app_error_logs agar terlihat di panel Error Terbaru.
  const nowMs = Date.now();
  const windowMs = AGENT_API_RATE_LIMIT_WINDOW_SECONDS * 1000;
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowEndMs = windowStartMs + windowMs;
  const windowStartIso = new Date(windowStartMs).toISOString();

  try {
    if (options?.lightweight) {
      // Jalur ringan (doorbell): RPC rate limit dilewati demi diet egress,
      // diganti batas in-memory per token di atas. Token tetap
      // diverifikasi penuh sebelum titik ini.
      const retryAfterSeconds = checkLightweightRateLimit(tokenRow.id);
      if (retryAfterSeconds !== null) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Batas kecepatan permintaan tercapai. Coba lagi nanti." },
            {
              status: 429,
              headers: {
                ...NO_STORE_HEADERS,
                "Retry-After": String(retryAfterSeconds),
              },
            }
          ),
        };
      }
      throw new Error("__skip_rate_limit__");
    }
    const { data: rateCountRaw, error: rateLimitError } = await admin.rpc(
      "increment_agent_rate_limit",
      {
        p_token_id: tokenRow.id,
        p_window_start: windowStartIso,
      }
    );

    const rateCount =
      typeof rateCountRaw === "number"
        ? rateCountRaw
        : typeof rateCountRaw === "string" && /^\d+$/.test(rateCountRaw)
          ? Number.parseInt(rateCountRaw, 10)
          : NaN;

    if (rateLimitError || !Number.isFinite(rateCount)) {
      const routePath = resolveRequestRoutePath(request);
      await logAppError({
        source: "agent_api",
        route: routePath,
        message: "Gagal memeriksa batas kecepatan permintaan API agent (fail open).",
        detail: buildSafeErrorDetail({
          method: request.method,
          route: routePath,
          statusCode: 500,
          agentSlug: rawAgent.slug,
          error:
            rateLimitError ??
            "Hasil RPC increment_agent_rate_limit tidak valid.",
        }),
        statusCode: 500,
        agentId: rawAgent.id,
      });
    } else if (rateCount > AGENT_API_RATE_LIMIT_MAX) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowEndMs - Date.now()) / 1000)
      );
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Batas kecepatan permintaan tercapai. Coba lagi nanti." },
          {
            status: 429,
            headers: {
              ...NO_STORE_HEADERS,
              "Retry-After": String(retryAfterSeconds),
            },
          }
        ),
      };
    }
  } catch (rateLimitException) {
    if (
      rateLimitException instanceof Error &&
      rateLimitException.message === "__skip_rate_limit__"
    ) {
      // Jalur ringan sudah melewati batas in-memory di atas.
    } else {
    const routePath = resolveRequestRoutePath(request);
    await logAppError({
      source: "agent_api",
      route: routePath,
      message:
        "Pengecualian saat memeriksa batas kecepatan permintaan API agent (fail open).",
      detail: buildSafeErrorDetail({
        method: request.method,
        route: routePath,
        statusCode: 500,
        agentSlug: rawAgent.slug,
        error: rateLimitException,
      }),
      statusCode: 500,
      agentId: rawAgent.id,
    });
    }
  }

  // Perbarui last_used_at, di jalur ringan hanya bila sudah >5 menit
  // (polling doorbell tiap beberapa detik tidak perlu menulis tiap kali).
  const lastUsedMs = tokenRow.last_used_at
    ? new Date(tokenRow.last_used_at as string).getTime()
    : 0;
  if (!options?.lightweight || Date.now() - lastUsedMs > 5 * 60 * 1000) {
    await admin
      .from("agent_api_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", tokenRow.id);
  }

  // Cari akun operator aktif yang terikat ke agent ini (untuk menentukan keanggotaan proyek/channel).
  let operatorUser: { id: string } | null = null;
  const cachedOperator = options?.lightweight
    ? operatorCache.get(rawAgent.id)
    : undefined;
  if (cachedOperator && Date.now() - cachedOperator.at < OPERATOR_CACHE_TTL_MS) {
    operatorUser = cachedOperator.userId ? { id: cachedOperator.userId } : null;
  } else {
    const { data } = await admin
      .from("users")
      .select("id")
      .eq("role", "operator")
      .eq("agent_id", rawAgent.id)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    operatorUser = data;
    if (options?.lightweight) {
      operatorCache.set(rawAgent.id, {
        userId: data?.id ?? null,
        at: Date.now(),
      });
    }
  }

  attachAgentContextToRequest(request, {
    agentId: rawAgent.id,
    agentSlug: rawAgent.slug,
  });

  return {
    ok: true,
    ctx: {
      admin,
      tokenId: tokenRow.id,
      tokenLabel: tokenRow.label,
      scopes,
      agent: {
        id: rawAgent.id,
        slug: rawAgent.slug,
        name: rawAgent.name,
        division: rawAgent.division,
        brand_color: rawAgent.brand_color,
      },
      operatorUserId: operatorUser?.id ?? null,
    },
  };
}

/**
 * Mengembalikan seluruh ID proyek aktif/terlihat yang dapat diakses oleh agent
 * (sejajar dengan fungsi RLS public.can_access_project).
 */
export async function getAgentAccessibleProjectIds(
  ctx: AuthenticatedAgentContext
): Promise<Set<string>> {
  const projectIds = new Set<string>();

  const { data: leadProjects } = await ctx.admin
    .from("projects")
    .select("id")
    .eq("lead_agent_id", ctx.agent.id)
    .is("archived_at", null);

  for (const row of leadProjects ?? []) {
    if (row.id) projectIds.add(row.id);
  }

  if (ctx.operatorUserId) {
    const { data: memberships } = await ctx.admin
      .from("channel_members")
      .select("channel_id")
      .eq("user_id", ctx.operatorUserId);

    const memberChannelIds = (memberships ?? []).map((m) => m.channel_id);
    if (memberChannelIds.length > 0) {
      const { data: projectChannels } = await ctx.admin
        .from("channels")
        .select("project_id")
        .in("id", memberChannelIds)
        .eq("kind", "project")
        .not("project_id", "is", null);

      for (const ch of projectChannels ?? []) {
        if (ch.project_id) projectIds.add(ch.project_id);
      }
    }
  }

  return projectIds;
}

/**
 * Mengembalikan seluruh channel non-DM aktif yang dapat diakses oleh agent
 * (sejajar dengan fungsi RLS public.can_access_channel):
 * - general (semua agent)
 * - division milik agent ini saja
 * - project yang diikuti operator agent ini
 */
export async function getAgentAccessibleChannels(
  ctx: AuthenticatedAgentContext
): Promise<AgentAccessibleChannel[]> {
  let memberChannelIds: string[] = [];
  if (ctx.operatorUserId) {
    const { data: memberships } = await ctx.admin
      .from("channel_members")
      .select("channel_id")
      .eq("user_id", ctx.operatorUserId);
    memberChannelIds = (memberships ?? []).map((m) => m.channel_id);
  }
  const memberSet = new Set(memberChannelIds);

  const primaryChannelsRes = await ctx.admin
    .from("channels")
    .select(
      "id, slug, name, description, kind, agent_id, project_id, owner_only_write"
    )
    .eq("is_archived", false)
    .in("kind", ["general", "division", "project"])
    .order("name", { ascending: true });

  // R-04: fallback tanpa owner_only_write hanya bila kolomnya memang belum
  // ada (42703). Error lain gagal tertutup (daftar kosong), bukan fail-open
  // yang menganggap semua kanal boleh ditulis agent.
  const channels = primaryChannelsRes.error
    ? primaryChannelsRes.error.code === "42703"
      ? (
          await ctx.admin
            .from("channels")
            .select("id, slug, name, description, kind, agent_id, project_id")
            .eq("is_archived", false)
            .in("kind", ["general", "division", "project"])
            .order("name", { ascending: true })
        ).data
      : []
    : primaryChannelsRes.data;

  const accessible: AgentAccessibleChannel[] = [];
  for (const row of (channels ?? []) as AgentAccessibleChannel[]) {
    if (
      row.kind === "general" &&
      (row.slug === "umum" ||
        row.slug === "pengumuman" ||
        memberSet.has(row.id))
    ) {
      accessible.push({ ...row, owner_only_write: Boolean(row.owner_only_write) });
    } else if (
      row.kind === "division" &&
      (row.agent_id === ctx.agent.id || memberSet.has(row.id))
    ) {
      accessible.push({ ...row, owner_only_write: Boolean(row.owner_only_write) });
    } else if (row.kind === "project" && memberSet.has(row.id)) {
      accessible.push({ ...row, owner_only_write: Boolean(row.owner_only_write) });
    }
  }

  return accessible;
}

export interface AgentActivityChannel {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "general" | "division" | "project" | "dm";
  agent_id: string | null;
  project_id: string | null;
  owner_only_write?: boolean;
}

async function authorizeAgentChannelRow(
  ctx: AuthenticatedAgentContext,
  channel: AgentActivityChannel
): Promise<AgentActivityChannel | null> {
  const normalized: AgentActivityChannel = {
    ...channel,
    owner_only_write: Boolean(channel.owner_only_write),
  };

  if (normalized.kind === "general") {
    if (normalized.slug === "umum" || normalized.slug === "pengumuman") {
      return normalized;
    }
    if (ctx.operatorUserId) {
      const { data: membership } = await ctx.admin
        .from("channel_members")
        .select("id")
        .eq("channel_id", normalized.id)
        .eq("user_id", ctx.operatorUserId)
        .maybeSingle();
      if (membership) {
        return normalized;
      }
    }
    return null;
  }

  if (normalized.kind === "division") {
    if (normalized.agent_id === ctx.agent.id) {
      return normalized;
    }
    if (ctx.operatorUserId) {
      const { data: membership } = await ctx.admin
        .from("channel_members")
        .select("id")
        .eq("channel_id", normalized.id)
        .eq("user_id", ctx.operatorUserId)
        .maybeSingle();
      if (membership) {
        return normalized;
      }
    }
    return null;
  }

  if (normalized.kind === "project") {
    if (ctx.operatorUserId) {
      const { data: membership } = await ctx.admin
        .from("channel_members")
        .select("id")
        .eq("channel_id", normalized.id)
        .eq("user_id", ctx.operatorUserId)
        .maybeSingle();

      if (membership) {
        return normalized;
      }
    }

    if (normalized.project_id) {
      const accessibleProjects = await getAgentAccessibleProjectIds(ctx);
      if (accessibleProjects.has(normalized.project_id)) {
        return normalized;
      }
    }

    return null;
  }

  if (normalized.kind === "dm") {
    if (!ctx.operatorUserId) {
      return null;
    }
    const { data: membership } = await ctx.admin
      .from("channel_members")
      .select("id")
      .eq("channel_id", normalized.id)
      .eq("user_id", ctx.operatorUserId)
      .maybeSingle();

    return membership ? normalized : null;
  }

  return null;
}

/**
 * Menyelesaikan satu channel aktif berdasarkan slug (termasuk DM yang diikuti
 * operator agent ini) apabila agent pemilik token berhak mengaksesnya.
 * Mengembalikan null bila channel tidak ada, diarsipkan, atau di luar akses agent.
 */
export async function resolveAgentAccessibleChannelBySlug(
  ctx: AuthenticatedAgentContext,
  slug: string
): Promise<AgentActivityChannel | null> {
  const primaryRes = await ctx.admin
    .from("channels")
    .select(
      "id, slug, name, description, kind, agent_id, project_id, owner_only_write"
    )
    .eq("slug", slug)
    .eq("is_archived", false)
    .maybeSingle();

  // R-04: fallback tanpa owner_only_write hanya pada 42703 (kolom belum
  // ada); error lain gagal tertutup (null), bukan fail-open.
  const channelRow = primaryRes.error
    ? primaryRes.error.code === "42703"
      ? (
          await ctx.admin
            .from("channels")
            .select("id, slug, name, description, kind, agent_id, project_id")
            .eq("slug", slug)
            .eq("is_archived", false)
            .maybeSingle()
        ).data
      : null
    : primaryRes.data;

  if (!channelRow) {
    return null;
  }

  return authorizeAgentChannelRow(ctx, channelRow as AgentActivityChannel);
}

/**
 * Menyelesaikan satu channel aktif berdasarkan ID (termasuk DM yang diikuti
 * operator agent ini) apabila agent pemilik token berhak mengaksesnya.
 */
export async function resolveAgentAccessibleChannelById(
  ctx: AuthenticatedAgentContext,
  channelId: string
): Promise<AgentActivityChannel | null> {
  const primaryRes = await ctx.admin
    .from("channels")
    .select(
      "id, slug, name, description, kind, agent_id, project_id, owner_only_write"
    )
    .eq("id", channelId)
    .eq("is_archived", false)
    .maybeSingle();

  // R-04: fallback tanpa owner_only_write hanya pada 42703 (kolom belum
  // ada); error lain gagal tertutup (null), bukan fail-open.
  const channelRow = primaryRes.error
    ? primaryRes.error.code === "42703"
      ? (
          await ctx.admin
            .from("channels")
            .select("id, slug, name, description, kind, agent_id, project_id")
            .eq("id", channelId)
            .eq("is_archived", false)
            .maybeSingle()
        ).data
      : null
    : primaryRes.data;

  if (!channelRow) {
    return null;
  }

  return authorizeAgentChannelRow(ctx, channelRow as AgentActivityChannel);
}

/**
 * Menyelesaikan satu channel aktif berdasarkan channel_id atau channel_slug
 * di seluruh jenis kanal (general, division, project, dm).
 */
export async function resolveAgentAccessibleChannel(
  ctx: AuthenticatedAgentContext,
  params: { channelId?: string; channelSlug?: string }
): Promise<AgentActivityChannel | null> {
  if (params.channelId) {
    const byId = await resolveAgentAccessibleChannelById(ctx, params.channelId);
    if (!byId) return null;
    if (params.channelSlug && byId.slug !== params.channelSlug) {
      return null;
    }
    return byId;
  }

  if (params.channelSlug) {
    return resolveAgentAccessibleChannelBySlug(ctx, params.channelSlug);
  }

  return null;
}

export { NO_STORE_HEADERS };
