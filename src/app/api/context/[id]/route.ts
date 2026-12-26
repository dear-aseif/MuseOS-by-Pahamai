import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CONTEXT_SELECT,
  normalizeContextRow,
  VALID_CONTEXT_CATEGORIES,
  validateOptionalUrl,
  type SharedContextCategory,
} from "@/lib/workspace/shared-context";
import { scanForSecrets, secretGuardError } from "@/lib/workspace/secret-guard";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/context/[id]
 * Menyunting entri Konteks Bersama.
 * Owner dapat menyunting entri apa pun; Operator hanya dapat menyunting entrinya sendiri.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("shared_contexts")
    .select("id, created_by")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Entri Konteks Bersama tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.created_by !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menyunting entri konteks yang Anda buat sendiri." },
      { status: 403 }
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

  const { value: externalUrl, error: urlError } = validateOptionalUrl(
    body.external_url
  );
  if (urlError) {
    return NextResponse.json({ error: urlError }, { status: 400 });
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

  const { data: updated, error: updateError } = await supabase
    .from("shared_contexts")
    .update({
      title,
      category: category as SharedContextCategory,
      content,
      external_url: externalUrl,
      updated_by: user.id,
    })
    .eq("id", id)
    .select(CONTEXT_SELECT)
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal memperbarui entri Konteks Bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    entry: normalizeContextRow(
      updated as unknown as Parameters<typeof normalizeContextRow>[0]
    ),
  });
}

/**
 * DELETE /api/context/[id]
 * Menghapus entri Konteks Bersama.
 * Owner dapat menghapus entri apa pun; Operator hanya dapat menghapus entrinya sendiri.
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("shared_contexts")
    .select("id, created_by")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Entri Konteks Bersama tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.created_by !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menghapus entri konteks yang Anda buat sendiri." },
      { status: 403 }
    );
  }

  const { error: deleteError } = await supabase
    .from("shared_contexts")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus entri Konteks Bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deletedId: id });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/context/[id]" },
  handlePATCH
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/context/[id]" },
  handleDELETE
);
