import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannelBySlug,
} from "@/lib/agent-api/auth";
import {
  buildMessageAttachmentStoragePath,
  validateChatAttachmentFileWithMagic,
} from "@/lib/workspace/message-attachments";
import { uploadStagedMessageAttachment } from "@/lib/workspace/message-attachments-server";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * POST /api/agent/uploads
 * Mengunggah satu berkas lampiran chat atas nama agent pemilik token
 * (multipart/form-data: file + channel_slug).
 * Memerlukan scope: messages:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "messages:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan multipart form-data tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawSlug = formData.get("channel_slug");
  const channelSlug = typeof rawSlug === "string" ? rawSlug.trim() : "";
  if (!channelSlug) {
    return NextResponse.json(
      { error: "Parameter channel_slug wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const targetChannel = await resolveAgentAccessibleChannelBySlug(
    ctx,
    channelSlug
  );
  if (!targetChannel) {
    return NextResponse.json(
      { error: "Channel tidak ditemukan atau tidak dapat diakses agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (targetChannel.owner_only_write) {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengirim lampiran di kanal ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const file = formData.get("file");
  const validated = await validateChatAttachmentFileWithMagic(file);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const attachmentId = crypto.randomUUID();
  const storagePath = buildMessageAttachmentStoragePath(
    targetChannel.id,
    attachmentId,
    validated.value.safeName
  );
  const fileBytes = await (file as File).arrayBuffer();

  const uploaded = await uploadStagedMessageAttachment(ctx.admin, {
    attachmentId,
    channelId: targetChannel.id,
    storagePath,
    fileName: validated.value.originalName,
    mimeType: validated.value.mimeType,
    sizeBytes: validated.value.sizeBytes,
    fileBytes,
    uploadedByUserId: null,
    uploadedByAgentId: ctx.agent.id,
  });

  if (!uploaded.ok) {
    return NextResponse.json(
      { error: uploaded.error },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      id: uploaded.attachment.id,
      channel_id: uploaded.attachment.channel_id,
      channel_slug: targetChannel.slug,
      file_name: uploaded.attachment.file_name,
      mime_type: uploaded.attachment.mime_type,
      size_bytes: uploaded.attachment.size_bytes,
      created_at: uploaded.attachment.created_at,
      attachment: uploaded.attachment,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/uploads" },
  handlePOST
);
