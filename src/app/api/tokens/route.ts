import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  AGENT_TOKEN_PUBLIC_SELECT,
  AGENT_TOKEN_PUBLIC_SELECT_LEGACY,
  fetchOwnerAgentTokens,
  generateAgentTokenSecret,
  normalizeExpiresInDaysInput,
  normalizeScopesInput,
  normalizeTokenRow,
} from "@/lib/agent-api/tokens";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/tokens
 * Daftar seluruh token API agent (KHUSUS Owner, di bawah RLS Owner).
 * Tidak pernah mengembalikan token asli maupun token_hash.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat melihat atau mengelola token API agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const { tokens, error } = await fetchOwnerAgentTokens(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar token API agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json({ tokens }, { headers: NO_STORE });
}

/**
 * POST /api/tokens
 * Membuat token API baru untuk satu agent (KHUSUS Owner, di bawah RLS Owner).
 * Hanya hash SHA-256 yang disimpan; token asli dikembalikan SATU KALI di respons ini.
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuat token API agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE }
    );
  }

  const body = rawBody as {
    agent_id?: unknown;
    label?: unknown;
    scopes?: unknown;
    expires_in_days?: unknown;
  };

  const agentId = typeof body.agent_id === "string" ? body.agent_id.trim() : "";
  if (!agentId) {
    return NextResponse.json(
      { error: "Agent pemilik token wajib dipilih." },
      { status: 400, headers: NO_STORE }
    );
  }

  const label = typeof body.label === "string" ? body.label.trim() : "";
  if (!label) {
    return NextResponse.json(
      { error: "Label token wajib diisi." },
      { status: 400, headers: NO_STORE }
    );
  }
  if (label.length > 120) {
    return NextResponse.json(
      { error: "Label token maksimal 120 karakter." },
      { status: 400, headers: NO_STORE }
    );
  }

  const { scopes, error: scopeError } = normalizeScopesInput(body.scopes);
  if (scopeError) {
    return NextResponse.json(
      { error: scopeError },
      { status: 400, headers: NO_STORE }
    );
  }

  const { expiresInDays, error: expiryError } = normalizeExpiresInDaysInput(
    body.expires_in_days
  );
  if (expiryError) {
    return NextResponse.json(
      { error: expiryError },
      { status: 400, headers: NO_STORE }
    );
  }

  const expiresAt = new Date(
    Date.now() + expiresInDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: agentRow } = await supabase
    .from("agents")
    .select("id")
    .eq("id", agentId)
    .eq("is_active", true)
    .maybeSingle();

  if (!agentRow) {
    return NextResponse.json(
      { error: "Agent yang dipilih tidak ditemukan." },
      { status: 404, headers: NO_STORE }
    );
  }

  const { rawToken, tokenPrefix, tokenHash } = await generateAgentTokenSecret();

  const { data: inserted, error: insertError } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("agent_api_tokens")
        .insert({
          agent_id: agentRow.id,
          label,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
          scopes,
          is_active: true,
          created_by: user.id,
          expires_at: expiresAt,
        })
        .select(AGENT_TOKEN_PUBLIC_SELECT)
        .maybeSingle(),
    () =>
      supabase
        .from("agent_api_tokens")
        .insert({
          agent_id: agentRow.id,
          label,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
          scopes,
          is_active: true,
          created_by: user.id,
          expires_at: expiresAt,
        })
        .select(AGENT_TOKEN_PUBLIC_SELECT_LEGACY)
        .maybeSingle()
  );

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal membuat token API agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      token: normalizeTokenRow(
        inserted as unknown as Parameters<typeof normalizeTokenRow>[0]
      ),
      raw_token: rawToken,
    },
    { status: 201, headers: NO_STORE }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/tokens" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/tokens" },
  handlePOST
);
