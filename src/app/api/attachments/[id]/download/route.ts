import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  buildContentDispositionHeader,
  isInlinePreviewImageMime,
  MESSAGE_ATTACHMENTS_BUCKET,
  UUID_PATTERN,
} from "@/lib/workspace/message-attachments";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/attachments/[id]/download
 * Jalur unduh aman untuk lampiran pesan chat.
 * Memeriksa sesi pengguna aktif serta RLS pada public.message_attachments dan
 * storage.objects (berbasis public.can_access_channel).
 * Query ?inline=1 menampilkan pratinjau langsung hanya untuk tipe gambar aman.
 */
async function handleGET(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan atau akses ditolak." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { data: attachmentRow, error: fetchError } = await supabase
    .from("message_attachments")
    .select("id, message_id, storage_path, file_name, mime_type")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !attachmentRow) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan atau akses ditolak." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { data: blob, error: downloadError } = await supabase.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .download(attachmentRow.storage_path);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Gagal mengunduh file lampiran." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const mimeType = attachmentRow.mime_type || "application/octet-stream";
  const wantsInline = request.nextUrl.searchParams.get("inline") === "1";
  const allowInline = wantsInline && isInlinePreviewImageMime(mimeType);
  const arrayBuffer = await blob.arrayBuffer();

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": buildContentDispositionHeader(
        attachmentRow.file_name,
        allowInline
      ),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/attachments/[id]/download" },
  handleGET
);
