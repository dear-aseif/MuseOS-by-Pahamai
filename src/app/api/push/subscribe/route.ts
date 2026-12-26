import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  getVapidPublicKey,
  isInsecureLocalPushEndpointAllowed,
  validatePushEndpoint,
} from "@/lib/server/push";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const MAX_KEY_LENGTH = 512;
const MAX_USER_AGENT_LENGTH = 500;

/**
 * GET /api/push/subscribe
 * Mengembalikan status konfigurasi VAPID publik dan daftar endpoint langganan
 * milik pemakai yang sedang masuk (berjalan dengan klien sesi / RLS aktif).
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const [vapidPublicKey, subRes] = await Promise.all([
    getVapidPublicKey(),
    supabase
      .from("push_subscriptions")
      .select("endpoint")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  if (subRes.error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar langganan notifikasi." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const endpoints = ((subRes.data ?? []) as Array<{ endpoint: string }>).map(
    (row) => row.endpoint
  );

  return NextResponse.json(
    {
      configured: Boolean(vapidPublicKey),
      endpoints,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

/**
 * POST /api/push/subscribe
 * Mendaftarkan atau memperbarui langganan Web Push perangkat pemakai saat ini.
 * Memakai klien sesi pemakai (bukan admin client).
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  // Push hanya untuk Owner aktif; operator tidak boleh mendaftarkan
  // (apalagi mengambil alih) endpoint langganan.
  if (!user || !profile || !profile.is_active || profile.role !== "owner") {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = (rawBody ?? {}) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown } | null;
    user_agent?: unknown;
  };

  const allowInsecureLocal = await isInsecureLocalPushEndpointAllowed();
  const endpointCheck = validatePushEndpoint(body.endpoint, allowInsecureLocal);
  if (!endpointCheck.ok) {
    return NextResponse.json(
      { error: endpointCheck.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const p256dh =
    typeof body.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
  const authKey =
    typeof body.keys?.auth === "string" ? body.keys.auth.trim() : "";

  if (
    !p256dh ||
    !authKey ||
    p256dh.length > MAX_KEY_LENGTH ||
    authKey.length > MAX_KEY_LENGTH
  ) {
    return NextResponse.json(
      { error: "Kunci langganan push (p256dh dan auth) wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const userAgent =
    typeof body.user_agent === "string" && body.user_agent.trim().length > 0
      ? body.user_agent.trim().slice(0, MAX_USER_AGENT_LENGTH)
      : null;

  const { error: upsertError } = await supabase.rpc(
    "upsert_push_subscription",
    {
      p_endpoint: endpointCheck.endpoint,
      p_p256dh: p256dh,
      p_auth: authKey,
      p_user_agent: userAgent,
    }
  );

  if (upsertError) {
    // 42501 dari RPC: endpoint sudah terikat pemakai lain, tidak ditimpa.
    const isConflict = upsertError.code === "42501";
    return NextResponse.json(
      {
        error: isConflict
          ? "Endpoint notifikasi ini sudah terdaftar untuk akun lain."
          : "Gagal menyimpan langganan notifikasi push.",
      },
      { status: isConflict ? 409 : 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, endpoint: endpointCheck.endpoint },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

/**
 * DELETE /api/push/subscribe
 * Menghapus langganan milik pemakai saat ini berdasarkan endpoint.
 * Mengembalikan 200 meskipun endpoint tidak ditemukan.
 */
async function handleDELETE(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = (rawBody ?? {}) as { endpoint?: unknown };
  const endpoint =
    typeof body.endpoint === "string" ? body.endpoint.trim() : "";

  if (!endpoint) {
    return NextResponse.json(
      { error: "Endpoint langganan push wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Gagal menghapus langganan notifikasi push." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/push/subscribe" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/push/subscribe" },
  handlePOST
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/push/subscribe" },
  handleDELETE
);
