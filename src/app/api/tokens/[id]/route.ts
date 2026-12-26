import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  AGENT_TOKEN_PUBLIC_SELECT,
  AGENT_TOKEN_PUBLIC_SELECT_LEGACY,
  normalizeTokenRow,
} from "@/lib/agent-api/tokens";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * DELETE /api/tokens/[id]
 * Mencabut token API agent (menandai is_active = false dan mengisi revoked_at).
 * KHUSUS Owner di bawah RLS Owner.
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mencabut token API agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const { data: existing } = await supabase
    .from("agent_api_tokens")
    .select("id, is_active, revoked_at")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: "Token tidak ditemukan." },
      { status: 404, headers: NO_STORE }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updateError } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("agent_api_tokens")
        .update({
          is_active: false,
          revoked_at: existing.revoked_at ?? nowIso,
        })
        .eq("id", id)
        .select(AGENT_TOKEN_PUBLIC_SELECT)
        .maybeSingle(),
    () =>
      supabase
        .from("agent_api_tokens")
        .update({
          is_active: false,
          revoked_at: existing.revoked_at ?? nowIso,
        })
        .eq("id", id)
        .select(AGENT_TOKEN_PUBLIC_SELECT_LEGACY)
        .maybeSingle()
  );

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal mencabut token API agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      token: normalizeTokenRow(
        updated as unknown as Parameters<typeof normalizeTokenRow>[0]
      ),
    },
    { headers: NO_STORE }
  );
}

export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/tokens/[id]" },
  handleDELETE
);
