import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  extractClientIp,
  hashLandingIp,
  isJsonContentType,
  isOriginAllowed,
  LANDING_SIGNUP_GLOBAL_DAY_MAX,
  LANDING_SIGNUP_GLOBAL_DAY_WINDOW_MS,
  LANDING_SIGNUP_GLOBAL_HOUR_MAX,
  LANDING_SIGNUP_GLOBAL_HOUR_WINDOW_MS,
  LANDING_SIGNUP_MAX_BODY_BYTES,
  LANDING_SIGNUP_RATE_LIMIT_MAX,
  LANDING_SIGNUP_RATE_LIMIT_WINDOW_MS,
  readRequestBodyLimited,
  validateLandingSignupPayload,
} from "@/lib/landing/signups";
import {
  extractTurnstileToken,
  verifyTurnstileToken,
} from "@/lib/landing/turnstile";
import {
  buildSafeErrorDetail,
  extractSafeErrorMessage,
  logAppError,
} from "@/lib/server/error-log";
import { getSupabaseServerEnv } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const ROUTE_PATH = "/api/landing-signups";

/**
 * POST /api/landing-signups
 * Endpoint publik penangkap nama dari halaman depan MuseOS.
 * - Tanpa GET (daftar pendaftar tidak pernah terbaca dari route publik).
 * - Anti spam: honeypot `website`, batas laju 5 kiriman / 10 menit per ip_hash,
 *   batas global 100/jam dan 500/hari, body maks 8 KB, wajib JSON, Origin se-host.
 * - ip_hash memakai HMAC ber-pepper bila secret LANDING_IP_PEPPER dipasang.
 * - Penyimpanan memakai service_role; kegagalan dicatat via logAppError tanpa isi formulir.
 */
/** Secret runtime dari env proses atau binding Cloudflare; tidak pernah dicatat. */
async function readRuntimeSecret(name: string): Promise<string | null> {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  try {
    const context = await getCloudflareContext({ async: true });
    const value = (context.env as unknown as Record<string, unknown>)[name];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  // S-01: tolak cross-site form/text-plain dan Origin beda host sebelum baca body.
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 415, headers: NO_STORE }
    );
  }
  if (!isOriginAllowed(request)) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 403, headers: NO_STORE }
    );
  }

  let rawBody: unknown;
  try {
    const limited = await readRequestBodyLimited(
      request,
      LANDING_SIGNUP_MAX_BODY_BYTES
    );
    if (!limited.ok) {
      return NextResponse.json(
        { error: "Format permintaan tidak valid." },
        { status: 413, headers: NO_STORE }
      );
    }
    rawBody = JSON.parse(limited.text) as unknown;
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE }
    );
  }

  // Honeypot anti spam: bila terisi, balas 201 tanpa menyimpan ke database.
  if (
    rawBody &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody) &&
    typeof (rawBody as Record<string, unknown>).website === "string" &&
    ((rawBody as Record<string, unknown>).website as string).trim().length > 0
  ) {
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE });
  }

  const validation = validateLandingSignupPayload(rawBody);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error: validation.error,
        fieldErrors: validation.fieldErrors,
      },
      { status: 400, headers: NO_STORE }
    );
  }

  // Turnstile: wajib lolos bila secret terpasang, gagal tertutup.
  // Bila secret belum terpasang, perlindungan lama tetap berlaku dan
  // keadaan belum aktif ini dilaporkan jujur, bukan diklaim tertutup.
  const turnstile = await verifyTurnstileToken({
    secret: await readRuntimeSecret("TURNSTILE_SECRET_KEY"),
    token: extractTurnstileToken(rawBody),
    remoteIp: extractClientIp(request),
  });
  if (!turnstile.ok) {
    return NextResponse.json(
      {
        error:
          "Verifikasi keamanan belum lolos. Muat ulang halaman lalu coba lagi.",
      },
      { status: 403, headers: NO_STORE }
    );
  }

  try {
    const env = await getSupabaseServerEnv();
    if (!env.url || !env.serviceRoleKey) {
      await logAppError({
        source: "other",
        route: ROUTE_PATH,
        message: "Konfigurasi service role Supabase belum tersedia untuk pendaftaran halaman depan.",
        detail: buildSafeErrorDetail({
          method: "POST",
          route: ROUTE_PATH,
          statusCode: 500,
        }),
        statusCode: 500,
      });
      return NextResponse.json(
        { error: "Pendaftaran belum dapat diproses saat ini. Coba lagi sebentar lagi." },
        { status: 500, headers: NO_STORE }
      );
    }

    const admin = createClient(env.url, env.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const ipHash = await hashLandingIp(
      extractClientIp(request),
      await readRuntimeSecret("LANDING_IP_PEPPER")
    );
    const now = Date.now();
    const windowStartIso = new Date(
      now - LANDING_SIGNUP_RATE_LIMIT_WINDOW_MS
    ).toISOString();
    const hourStartIso = new Date(
      now - LANDING_SIGNUP_GLOBAL_HOUR_WINDOW_MS
    ).toISOString();
    const dayStartIso = new Date(
      now - LANDING_SIGNUP_GLOBAL_DAY_WINDOW_MS
    ).toISOString();

    // S-01: batas per IP + batas global semua pendaftar (anti banjir spam
    // dari banyak IP). Hitung dan insert masih dua langkah; batas global
    // menahan banjir kasar meski balapan kecil tetap mungkin.
    const [perIp, globalHour, globalDay] = await Promise.all([
      admin
        .from("landing_signups")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("created_at", windowStartIso),
      admin
        .from("landing_signups")
        .select("id", { count: "exact", head: true })
        .gte("created_at", hourStartIso),
      admin
        .from("landing_signups")
        .select("id", { count: "exact", head: true })
        .gte("created_at", dayStartIso),
    ]);
    const count = perIp.count;
    const countError = perIp.error ?? globalHour.error ?? globalDay.error;

    if (countError) {
      await logAppError({
        source: "other",
        route: ROUTE_PATH,
        message: `Gagal memeriksa batas laju pendaftaran: ${extractSafeErrorMessage(countError)}`,
        detail: buildSafeErrorDetail({
          method: "POST",
          route: ROUTE_PATH,
          statusCode: 500,
          error: countError,
        }),
        statusCode: 500,
      });
      return NextResponse.json(
        { error: "Pendaftaran belum dapat diproses saat ini. Coba lagi sebentar lagi." },
        { status: 500, headers: NO_STORE }
      );
    }

    if (
      (count ?? 0) >= LANDING_SIGNUP_RATE_LIMIT_MAX ||
      (globalHour.count ?? 0) >= LANDING_SIGNUP_GLOBAL_HOUR_MAX ||
      (globalDay.count ?? 0) >= LANDING_SIGNUP_GLOBAL_DAY_MAX
    ) {
      return NextResponse.json(
        {
          error:
            "Terlalu banyak kiriman dalam waktu singkat. Coba lagi beberapa menit lagi.",
        },
        { status: 429, headers: NO_STORE }
      );
    }

    const { error: insertError } = await admin.from("landing_signups").insert({
      name: validation.data.name,
      whatsapp: validation.data.whatsapp,
      agent_count: validation.data.agent_count,
      main_problem: validation.data.main_problem,
      interest: validation.data.interest,
      ip_hash: ipHash,
    });

    if (insertError) {
      // Catat kegagalan tanpa pernah membocorkan isi formulir maupun IP mentah.
      await logAppError({
        source: "other",
        route: ROUTE_PATH,
        message: `Gagal menyimpan pendaftaran halaman depan: ${extractSafeErrorMessage(insertError)}`,
        detail: buildSafeErrorDetail({
          method: "POST",
          route: ROUTE_PATH,
          statusCode: 500,
          error: insertError,
        }),
        statusCode: 500,
      });
      return NextResponse.json(
        { error: "Pendaftaran belum dapat disimpan saat ini. Coba lagi sebentar lagi." },
        { status: 500, headers: NO_STORE }
      );
    }

    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE });
  } catch (err) {
    await logAppError({
      source: "other",
      route: ROUTE_PATH,
      message: `Pengecualian tak terduga saat menyimpan pendaftaran: ${extractSafeErrorMessage(err)}`,
      detail: buildSafeErrorDetail({
        method: "POST",
        route: ROUTE_PATH,
        statusCode: 500,
        error: err,
      }),
      statusCode: 500,
    });
    return NextResponse.json(
      { error: "Pendaftaran belum dapat disimpan saat ini. Coba lagi sebentar lagi." },
      { status: 500, headers: NO_STORE }
    );
  }
}
