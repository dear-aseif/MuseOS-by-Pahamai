import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  buildMessageAttachmentStoragePath,
  validateChatAttachmentFileWithMagic,
} from "@/lib/workspace/message-attachments";
import {
  createSupabaseAdminClient,
  uploadStagedMessageAttachment,
} from "@/lib/workspace/message-attachments-server";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

/**
 * POST /api/channels/[slug]/attachments
 * Mengunggah satu berkas lampiran chat sementara (maks. 10 MB) untuk kanal yang
 * dapat diakses pengguna, menyimpan ke bucket privat 'message-attachments' lewat
 * server, dan mengembalikan ID sementara untuk ditempel pada pesan berikutnya.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { slug } = await context.params;
  const primaryChannelRes = await supabase
    .from("channels")
    .select("id, kind, owner_only_write")
    .eq("slug", slug)
    .eq("is_archived", false)
    .maybeSingle();

  const channel = primaryChannelRes.error
    ? (
        await supabase
          .from("channels")
          .select("id, kind")
          .eq("slug", slug)
          .eq("is_archived", false)
          .maybeSingle()
      ).data
    : primaryChannelRes.data;

  if (!channel) {
    return NextResponse.json(
      { error: "Channel tidak ditemukan atau akses ditolak." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const isOwnerOnlyWrite =
    "owner_only_write" in channel && Boolean(channel.owner_only_write);
  if (isOwnerOnlyWrite && profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengirim lampiran di kanal ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (channel.kind === "dm") {
    const { data: membership } = await supabase
      .from("channel_members")
      .select("id")
      .eq("channel_id", channel.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership) {
      if (profile.role === "owner") {
        return NextResponse.json(
          {
            error:
              "Percakapan ini hanya dapat dilihat. Anda bukan anggota DM ini.",
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Percakapan tidak ditemukan atau akses ditolak." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Format unggahan file tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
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

  const admin = await createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Konfigurasi penyimpanan server belum lengkap." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const attachmentId = crypto.randomUUID();
  const storagePath = buildMessageAttachmentStoragePath(
    channel.id,
    attachmentId,
    validated.value.safeName
  );
  const fileBytes = await (file as File).arrayBuffer();

  const uploaded = await uploadStagedMessageAttachment(admin, {
    attachmentId,
    channelId: channel.id,
    storagePath,
    fileName: validated.value.originalName,
    mimeType: validated.value.mimeType,
    sizeBytes: validated.value.sizeBytes,
    fileBytes,
    uploadedByUserId: user.id,
    uploadedByAgentId: profile.role === "operator" ? profile.agent_id : null,
  });

  if (!uploaded.ok) {
    return NextResponse.json(
      { error: uploaded.error },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { attachment: uploaded.attachment },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/channels/[slug]/attachments" },
  handlePOST
);
