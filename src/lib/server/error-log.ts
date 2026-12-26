import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { captureSentryError } from "@/lib/server/sentry";
import { getSupabaseServerEnv } from "@/lib/supabase/env";

export type AppErrorSource = "agent_api" | "web_api" | "web_page" | "other";

export interface AppErrorLogInput {
  source: AppErrorSource;
  route: string;
  message: string;
  detail?: string | null;
  statusCode?: number | null;
  agentId?: string | null;
  userId?: string | null;
}

export interface AppErrorLogRow {
  id: string;
  created_at: string;
  source: AppErrorSource;
  route: string;
  message: string;
  detail: string | null;
  status_code: number | null;
  agent_id: string | null;
  user_id: string | null;
}

const VALID_SOURCES = new Set<AppErrorSource>([
  "agent_api",
  "web_api",
  "web_page",
  "other",
]);

const MAX_ROUTE_LENGTH = 300;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_DETAIL_LENGTH = 4000;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const loggedResponses = new WeakSet<Response>();
const requestAgentContext = new WeakMap<
  Request,
  { agentId: string; agentSlug: string }
>();

/**
 * Mengaitkan identitas agent terautentikasi ke objek Request agar pembungkus
 * withApiErrorLogging dapat melengkapi agent_id dan agent=<slug> bila terjadi
 * error >= 500 atau pengecualian tak terduga.
 */
export function attachAgentContextToRequest(
  request: Request,
  context: { agentId: string; agentSlug: string }
): void {
  requestAgentContext.set(request, context);
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(0, maxLength);
}

/**
 * Menyaring teks agar token, kunci, kata sandi, atau header Authorization tidak
 * pernah masuk ke tabel app_error_logs secara tidak sengaja.
 */
export function sanitizeLogText(value: string): string {
  return value
    // S-07: detail Postgres "Key (kolom)=(nilai)" tidak boleh bocor.
    .replace(/\bKey\s*\([^)]*\)\s*=\s*\([^)]*\)/gi, "Key ([REDACTED])=([REDACTED])")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    // S-07: format token asli museos_<hex>, bukan hanya prefix lama muse_ag_.
    .replace(/\bmuseos_[A-Za-z0-9_-]{8,}/gi, "[REDACTED_TOKEN]")
    .replace(/\bmuse_ag_[A-Za-z0-9_-]+/gi, "[REDACTED_TOKEN]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]+/gi, "[REDACTED_TOKEN]")
    // JWT mentah (tiga segmen, atau segmen header eyJ... yang panjang).
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,}){1,2}\b/g,
      "[REDACTED_JWT]"
    )
    // URL berkredensial, mis. postgres://user:pass@host.
    .replace(
      /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi,
      "$1[REDACTED]@"
    )
    .replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
      "[REDACTED_EMAIL]"
    )
    .replace(
      /(authorization|password|passwd|secret|service_role_key|api[_-]?key|token)\s*[:=]\s*([^\s,;]+)/gi,
      "$1=[REDACTED]"
    );
}

function normalizeRoute(route: string): string {
  const cleaned = sanitizeLogText(String(route ?? "")).trim();
  if (!cleaned) {
    return "unknown";
  }
  return truncateText(cleaned, MAX_ROUTE_LENGTH);
}

function normalizeMessage(message: string): string {
  const cleaned = sanitizeLogText(String(message ?? "")).trim();
  if (!cleaned) {
    return "Terjadi kesalahan server.";
  }
  return truncateText(cleaned, MAX_MESSAGE_LENGTH);
}

function normalizeDetail(detail: string | null | undefined): string | null {
  if (typeof detail !== "string") {
    return null;
  }
  const cleaned = sanitizeLogText(detail).trim();
  if (!cleaned) {
    return null;
  }
  return truncateText(cleaned, MAX_DETAIL_LENGTH);
}

function normalizeSource(source: AppErrorSource): AppErrorSource {
  return VALID_SOURCES.has(source) ? source : "other";
}

function normalizeStatusCode(statusCode: number | null | undefined): number | null {
  if (typeof statusCode !== "number" || !Number.isFinite(statusCode)) {
    return null;
  }
  return Math.trunc(statusCode);
}

async function createErrorLogAdminClient(): Promise<SupabaseClient | null> {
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

/**
 * Mengekstrak ringkasan error yang aman (tanpa stack sensitif, header, atau body).
 */
export function extractSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return sanitizeLogText(error.message || error.name || "Error tak terduga");
  }
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; code?: unknown; details?: unknown };
    const parts: string[] = [];
    if (typeof record.code === "string" && record.code.trim()) {
      parts.push(`[${record.code.trim()}]`);
    }
    if (typeof record.message === "string" && record.message.trim()) {
      parts.push(record.message.trim());
    }
    if (parts.length > 0) {
      return sanitizeLogText(parts.join(" "));
    }
  }
  if (typeof error === "string" && error.trim()) {
    return sanitizeLogText(error.trim());
  }
  return "Error server tak terduga";
}

/**
 * Menyusun ringkasan konteks aman untuk kolom detail:
 * hanya method, route, status, slug agent bila diketahui, dan ringkasan error.
 * Tidak pernah menerima atau memasukkan header Authorization, token, password, atau body request.
 */
export function buildSafeErrorDetail(context: {
  method?: string | null;
  route?: string | null;
  statusCode?: number | null;
  agentSlug?: string | null;
  error?: unknown;
}): string | null {
  const parts: string[] = [];
  if (context.method) {
    parts.push(`method=${context.method.toUpperCase()}`);
  }
  if (context.route) {
    parts.push(`route=${context.route}`);
  }
  if (typeof context.statusCode === "number" && Number.isFinite(context.statusCode)) {
    parts.push(`status=${Math.trunc(context.statusCode)}`);
  }
  if (context.agentSlug) {
    parts.push(`agent=${context.agentSlug}`);
  }
  if (context.error !== undefined && context.error !== null) {
    const errText = extractSafeErrorMessage(context.error);
    if (errText) {
      parts.push(`error=${errText}`);
    }
  }
  if (parts.length === 0) {
    return null;
  }
  return normalizeDetail(parts.join(" | "));
}

/**
 * Mencatat satu baris error server ke tabel public.app_error_logs melalui
 * admin client server (service_role, melewati RLS).
 *
 * Dijamin TIDAK PERNAH melempar error ke pemanggil: kegagalan konfigurasi,
 * jaringan, atau database hanya ditulis ke console.error agar request utama
 * tidak ikut jatuh.
 */
export async function logAppError(input: AppErrorLogInput): Promise<void> {
  const normalizedDetail = normalizeDetail(input.detail);
  void captureSentryError({
    source: normalizeSource(input.source),
    route: normalizeRoute(input.route),
    message: normalizeMessage(input.message),
    detail: normalizedDetail,
    statusCode: normalizeStatusCode(input.statusCode),
  });
  try {
    const admin = await createErrorLogAdminClient();
    if (!admin) {
      console.error(
        "[app_error_logs] gagal mencatat error: konfigurasi SUPABASE_SERVICE_ROLE_KEY / URL belum tersedia."
      );
      return;
    }

    const payload = {
      source: normalizeSource(input.source),
      route: normalizeRoute(input.route),
      message: normalizeMessage(input.message),
      detail: normalizeDetail(input.detail),
      status_code: normalizeStatusCode(input.statusCode),
      agent_id: input.agentId ?? null,
      user_id: input.userId ?? null,
    };

    const { error } = await admin.from("app_error_logs").insert(payload);
    if (error) {
      console.error("[app_error_logs] gagal menyimpan baris log:", error.message);
    }
  } catch (err) {
    console.error("[app_error_logs] pengecualian saat mencatat error:", err);
  }
}

/**
 * Menandai respons agar tidak dicatat dua kali ketika route sudah memanggil
 * logAppError secara langsung sebelum mengembalikan respons >= 500.
 */
export function markErrorResponseLogged<T extends Response>(response: T): T {
  loggedResponses.add(response);
  return response;
}

async function extractErrorMessageFromResponse(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const data = (await response.clone().json()) as {
        error?: unknown;
        message?: unknown;
      };
      if (typeof data?.error === "string" && data.error.trim()) {
        return data.error.trim();
      }
      if (typeof data?.message === "string" && data.message.trim()) {
        return data.message.trim();
      }
    }
  } catch {
    // Abaikan gagal baca body clone; pakai pesan bawaan.
  }
  return `Respons error server HTTP ${response.status}.`;
}

/**
 * Pembungkus terpusat untuk handler API Next.js (App Router):
 * - Respons normal (< 500, termasuk 400/401/403/404) langsung dikembalikan
 *   tanpa pencatatan log apa pun dan tanpa mengubah bentuk respons.
 * - Respons status >= 500 dicatat ke app_error_logs, lalu respons asli
 *   dikembalikan apa adanya tanpa perubahan.
 * - Exception tak terduga (catch) dicatat ke app_error_logs dan mengembalikan
 *   respons 500 standar tanpa pernah membiarkan logAppError menjatuhkan alur.
 */
export function withApiErrorLogging<TArgs extends unknown[]>(
  meta: { source: AppErrorSource; route: string },
  handler: (...args: TArgs) => Promise<Response>
): (...args: TArgs) => Promise<Response> {
  return async (...args: TArgs): Promise<Response> => {
    const firstArg = args[0];
    const request = firstArg instanceof Request ? firstArg : undefined;
    const method = request?.method;

    try {
      const response = await handler(...args);
      if (response.status >= 500 && !loggedResponses.has(response)) {
        const agentCtx = request ? requestAgentContext.get(request) : undefined;
        const message = await extractErrorMessageFromResponse(response);
        await logAppError({
          source: meta.source,
          route: meta.route,
          message,
          detail: buildSafeErrorDetail({
            method,
            route: meta.route,
            statusCode: response.status,
            agentSlug: agentCtx?.agentSlug ?? null,
          }),
          statusCode: response.status,
          agentId: agentCtx?.agentId ?? null,
        });
      }
      return response;
    } catch (error) {
      const agentCtx = request ? requestAgentContext.get(request) : undefined;
      const errMessage = extractSafeErrorMessage(error);
      await logAppError({
        source: meta.source,
        route: meta.route,
        message: errMessage,
        detail: buildSafeErrorDetail({
          method,
          route: meta.route,
          statusCode: 500,
          agentSlug: agentCtx?.agentSlug ?? null,
          error,
        }),
        statusCode: 500,
        agentId: agentCtx?.agentId ?? null,
      });

      return NextResponse.json(
        { error: "Terjadi kesalahan internal server." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  };
}

/**
 * Mengambil N baris catatan error terbaru melalui klien sesi Owner (RLS
 * public.is_owner() mengizinkan Owner membaca dan menolak selain Owner).
 */
export async function fetchRecentAppErrorLogs(
  supabase: SupabaseClient,
  limit = 20
): Promise<{ logs: AppErrorLogRow[]; error: string | null }> {
  const { data, error } = await supabase
    .from("app_error_logs")
    .select(
      "id, created_at, source, route, message, detail, status_code, agent_id, user_id"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return { logs: [], error: error.message };
  }

  return {
    logs: (data ?? []) as AppErrorLogRow[],
    error: null,
  };
}

export function formatErrorTimestampWita(iso: string): string {
  try {
    const formatted = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
    return `${formatted} WITA`;
  } catch {
    return iso;
  }
}
