import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannelById,
} from "@/lib/agent-api/auth";
import {
  buildContentDispositionHeader,
  MESSAGE_ATTACHMENTS_BUCKET,
  UUID_PATTERN,
} from "@/lib/workspace/message-attachments";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/agent/attachments/[id]
 * Mengunduh isi berkas (binary) untuk lampiran pada pesan di kanal yang
 * terjangkau oleh agent pemilik token.
 * Memerlukan scope: messages:write.
 */
async function handleGET(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, "messages:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { data: row, error: fetchError } = await ctx.admin
    .from("message_attachments")
    .select(
      `
      id,
      message_id,
      storage_path,
      file_name,
      mime_type,
      size_bytes,
      message:messages!message_attachments_message_id_fkey(id, channel_id, deleted_at)
    `
    )
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !row) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const rawMsg = Array.isArray(row.message) ? row.message[0] : row.message;
  if (!rawMsg || rawMsg.deleted_at !== null || !rawMsg.channel_id) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const accessibleChannel = await resolveAgentAccessibleChannelById(
    ctx,
    rawMsg.channel_id
  );
  if (!accessibleChannel) {
    return NextResponse.json(
      { error: "Lampiran berada di luar jangkauan akses agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const { data: blob, error: downloadError } = await ctx.admin.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .download(row.storage_path);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Gagal mengunduh file lampiran." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const arrayBuffer = await blob.arrayBuffer();
  const mimeType = row.mime_type || "application/octet-stream";

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": buildContentDispositionHeader(row.file_name, false),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/attachments/[id]" },
  handleGET
);
