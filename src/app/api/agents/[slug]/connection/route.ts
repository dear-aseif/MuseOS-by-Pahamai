import { NextResponse } from "next/server";
import { isAgentTokenExpired } from "@/lib/agent-api/tokens";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

/**
 * GET /api/agents/[slug]/connection
 * Endpoint polling ringan khusus Owner untuk mengecek apakah agent baru
 * sudah mengirim panggilan API pertamanya (berdasarkan last_used_at token aktif).
 * Hanya menjalankan dua query berindeks tanpa menyentuh query layout shell.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat memeriksa status koneksi agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const normalizedSlug = decodeURIComponent(slug).trim();
  if (!normalizedSlug) {
    return NextResponse.json(
      { error: "Slug agent tidak valid." },
      { status: 400, headers: NO_STORE }
    );
  }

  const { data: agentRow, error: agentError } = await supabase
    .from("agents")
    .select("id, slug")
    .eq("slug", normalizedSlug)
    .eq("is_active", true)
    .maybeSingle();

  if (agentError) {
    return NextResponse.json(
      { error: "Gagal memeriksa data agent." },
      { status: 500, headers: NO_STORE }
    );
  }
  if (!agentRow) {
    return NextResponse.json(
      { error: "Agent tidak ditemukan." },
      { status: 404, headers: NO_STORE }
    );
  }

  const { data: tokenRows, error: tokenError } = await supabase
    .from("agent_api_tokens")
    .select("id, last_used_at, expires_at")
    .eq("agent_id", agentRow.id)
    .eq("is_active", true)
    .is("revoked_at", null)
    .not("last_used_at", "is", null)
    .order("last_used_at", { ascending: false })
    .limit(5);

  if (tokenError) {
    return NextResponse.json(
      { error: "Gagal memeriksa status token agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const now = new Date();
  const activeUsedToken = (
    (tokenRows ?? []) as Array<{
      id: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>
  ).find(
    (row) => Boolean(row.last_used_at) && !isAgentTokenExpired(row.expires_at, now)
  );

  return NextResponse.json(
    {
      slug: agentRow.slug,
      connected: Boolean(activeUsedToken),
      last_used_at: activeUsedToken?.last_used_at ?? null,
    },
    { headers: NO_STORE }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/agents/[slug]/connection" },
  handleGET
);
