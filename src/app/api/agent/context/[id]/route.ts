import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  CONTEXT_SELECT,
  normalizeContextRow,
  VALID_CONTEXT_CATEGORIES,
  validateOptionalUrl,
  type SharedContextCategory,
} from "@/lib/workspace/shared-context";
import { scanForSecrets, secretGuardError } from "@/lib/workspace/secret-guard";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RouteContext {
  params: Promise<{ id: string }>;
}

function notFoundResponse() {
  return NextResponse.json(
    { error: "Entri Konteks Bersama tidak ditemukan." },
    { status: 404, headers: NO_STORE_HEADERS }
  );
}

/**
 * GET /api/agent/context/[id]
 * Mengembalikan satu entri Konteks Bersama berdasarkan ID.
 * Memerlukan salah satu scope: inbox:read atau tasks:write.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await authenticateAgentRequest(_request, [
    "inbox:read",
    "tasks:write",
  ]);
  if (!auth.ok) return auth.response;

  if (!UUID_PATTERN.test(id)) {
    return notFoundResponse();
  }

  const { data: row, error } = await auth.ctx.admin
    .from("shared_contexts")
    .select(CONTEXT_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error || !row) {
    return notFoundResponse();
  }

  return NextResponse.json(
    {
      entry: normalizeContextRow(
        row as unknown as Parameters<typeof normalizeContextRow>[0]
      ),
    },
    { headers: NO_STORE_HEADERS }
  );
}

/**
 * PATCH /api/agent/context/[id]
 * Menyunting entri Konteks Bersama (sebagian field saja boleh dikirim:
 * title, category, content, external_url).
 *
 * Agent dengan scope tasks:write dapat menyunting entri buatan agent/
 * operator, tetapi TIDAK entri buatan Owner (S-12): token agent yang
 * berkompromi tidak boleh diam-diam menimpa SOP/instruksi Owner yang
 * dibaca seluruh agent lain. Entri buatan Owner hanya diubah Owner lewat
 * jalur web. Penghapusan tidak dibuka lewat API agent.
 * Memerlukan scope: tasks:write.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  if (!UUID_PATTERN.test(id)) {
    return notFoundResponse();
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

  const body = rawBody as {
    title?: unknown;
    category?: unknown;
    content?: unknown;
    external_url?: unknown;
  };

  const updates: {
    title?: string;
    category?: SharedContextCategory;
    content?: string;
    external_url?: string | null;
    updated_by: string | null;
  } = { updated_by: ctx.operatorUserId };

  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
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
    updates.title = title;
  }

  if (body.category !== undefined) {
    const category =
      typeof body.category === "string" ? body.category.trim() : "";
    if (!VALID_CONTEXT_CATEGORIES.has(category)) {
      return NextResponse.json(
        { error: "Kategori konteks tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.category = category as SharedContextCategory;
  }

  if (body.content !== undefined) {
    const content =
      typeof body.content === "string" ? body.content.trim() : "";
    if (!content) {
      return NextResponse.json(
        { error: "Isi konteks wajib diisi." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.content = content;
  }

  if (body.external_url !== undefined) {
    const { value: externalUrl, error: urlError } = validateOptionalUrl(
      body.external_url
    );
    if (urlError) {
      return NextResponse.json(
        { error: urlError },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.external_url = externalUrl;
  }

  if (
    updates.title === undefined &&
    updates.category === undefined &&
    updates.content === undefined &&
    updates.external_url === undefined
  ) {
    return NextResponse.json(
      {
        error:
          "Minimal satu field wajib dikirim (title, category, content, atau external_url).",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const secretKind = scanForSecrets([
    updates.title,
    updates.content,
    updates.external_url,
  ]);
  if (secretKind) {
    return NextResponse.json(
      { error: secretGuardError(secretKind), code: "SECRET_GUARD" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // S-12: periksa pembuat entri sebelum menulis. Route ini memakai
  // ctx.admin (melewati RLS), jadi kunci entri buatan Owner harus ditegakkan
  // di sini: bila created_by menunjuk user berperan owner, agent ditolak.
  const { data: existing, error: existingError } = await ctx.admin
    .from("shared_contexts")
    .select("id, created_by")
    .eq("id", id)
    .maybeSingle();

  if (existingError) {
    return NextResponse.json(
      { error: "Gagal memeriksa entri Konteks Bersama." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!existing) {
    return notFoundResponse();
  }

  if (existing.created_by) {
    const { data: creator, error: creatorError } = await ctx.admin
      .from("users")
      .select("id, role")
      .eq("id", existing.created_by)
      .maybeSingle();
    if (creatorError) {
      // Gagal memeriksa peran pembuat = gagal tertutup, jangan menulis.
      return NextResponse.json(
        { error: "Gagal memeriksa pembuat entri Konteks Bersama." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    if (creator?.role === "owner") {
      return NextResponse.json(
        {
          code: "OWNER_CONTEXT_LOCKED",
          error:
            "Entri Konteks Bersama buatan Owner tidak dapat diubah lewat API agent. Minta Owner mengubahnya lewat web.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
  }

  // Syarat created_by yang sama dengan yang baru diperiksa, agar tulisan
  // tidak mendarat bila pembuat entri berubah di antara cek dan update.
  let updateQuery = ctx.admin
    .from("shared_contexts")
    .update(updates)
    .eq("id", id);
  updateQuery = existing.created_by
    ? updateQuery.eq("created_by", existing.created_by)
    : updateQuery.is("created_by", null);

  const { data: updated, error: updateError } = await updateQuery
    .select(CONTEXT_SELECT)
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: "Gagal memperbarui entri Konteks Bersama." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!updated) {
    return notFoundResponse();
  }

  return NextResponse.json(
    {
      entry: normalizeContextRow(
        updated as unknown as Parameters<typeof normalizeContextRow>[0]
      ),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/context/[id]" },
  handleGET
);
export const PATCH = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/context/[id]" },
  handlePATCH
);
