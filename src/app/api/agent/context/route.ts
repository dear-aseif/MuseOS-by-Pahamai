import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  CONTEXT_SELECT,
  fetchSharedContexts,
  normalizeContextRow,
  VALID_CONTEXT_CATEGORIES,
  validateOptionalUrl,
  type SharedContextCategory,
} from "@/lib/workspace/shared-context";
import { scanForSecrets, secretGuardError } from "@/lib/workspace/secret-guard";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/agent/context?category=<cat>
 * Mengembalikan seluruh entri Konteks Bersama, sama seperti yang dibaca
 * Owner dan Operator di web (semua anggota workspace dapat membaca semua entri).
 * Memerlukan salah satu scope: inbox:read atau tasks:write.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "inbox:read",
    "tasks:write",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const url = new URL(request.url);
  const category = url.searchParams.get("category");

  const { entries, error } = await fetchSharedContexts(ctx.admin, category);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar Konteks Bersama." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ entries }, { headers: NO_STORE_HEADERS });
}

/**
 * POST /api/agent/context
 * Membuat entri Konteks Bersama baru atas nama agent pemilik token.
 * Memerlukan scope: tasks:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as {
    title?: unknown;
    category?: unknown;
    content?: unknown;
    external_url?: unknown;
  };

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";

  if (!title) {
    return NextResponse.json(
      { error: "Judul konteks wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul konteks maksimal 200 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!VALID_CONTEXT_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori konteks tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!content) {
    return NextResponse.json(
      { error: "Isi konteks wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const secretKind = scanForSecrets([
    title,
    content,
    typeof body.external_url === "string" ? body.external_url : null,
  ]);
  if (secretKind) {
    return NextResponse.json(
      { error: secretGuardError(secretKind), code: "SECRET_GUARD" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { value: externalUrl, error: urlError } = validateOptionalUrl(
    body.external_url
  );
  if (urlError) {
    return NextResponse.json(
      { error: urlError },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: inserted, error: insertError } = await ctx.admin
    .from("shared_contexts")
    .insert({
      title,
      category: category as SharedContextCategory,
      content,
      external_url: externalUrl,
      created_by: ctx.operatorUserId,
      created_by_agent_id: ctx.agent.id,
      updated_by: ctx.operatorUserId,
    })
    .select(CONTEXT_SELECT)
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan entri Konteks Bersama." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      entry: normalizeContextRow(
        inserted as unknown as Parameters<typeof normalizeContextRow>[0]
      ),
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/context" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/context" },
  handlePOST
);
