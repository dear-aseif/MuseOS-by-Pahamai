import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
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

/**
 * GET /api/context?category=<cat>
 * Mengambil seluruh entri Konteks Bersama (dapat dibaca oleh Owner dan semua Operator).
 */
async function handleGET(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const category = url.searchParams.get("category");

  const { entries, error } = await fetchSharedContexts(supabase, category);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar Konteks Bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json({ entries });
}

/**
 * POST /api/context
 * Membuat entri Konteks Bersama baru (Owner maupun Operator dapat membuat entri).
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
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
      { status: 400 }
    );
  }

  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul konteks maksimal 200 karakter." },
      { status: 400 }
    );
  }

  if (!VALID_CONTEXT_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori konteks tidak valid." },
      { status: 400 }
    );
  }

  if (!content) {
    return NextResponse.json(
      { error: "Isi konteks wajib diisi." },
      { status: 400 }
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
      { status: 400 }
    );
  }

  const { value: externalUrl, error: urlError } = validateOptionalUrl(
    body.external_url
  );
  if (urlError) {
    return NextResponse.json({ error: urlError }, { status: 400 });
  }

  const { data: inserted, error: insertError } = await supabase
    .from("shared_contexts")
    .insert({
      title,
      category: category as SharedContextCategory,
      content,
      external_url: externalUrl,
      created_by: user.id,
      created_by_agent_id: profile.agent_id,
      updated_by: user.id,
    })
    .select(CONTEXT_SELECT)
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan entri Konteks Bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      entry: normalizeContextRow(
        inserted as unknown as Parameters<typeof normalizeContextRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/context" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/context" },
  handlePOST
);
