import { after, NextRequest, NextResponse } from "next/server";
import { labelEventShadow } from "@/lib/server/satpam";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchChannelAgentActivity,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import { parseAttachmentIdsInput } from "@/lib/workspace/message-attachments";
import {
  claimAndAttachPendingAttachments,
  createSupabaseAdminClient,
  verifyPendingAttachments,
} from "@/lib/workspace/message-attachments-server";
import {
  fetchChannelMessages,
  insertChannelMessage,
} from "@/lib/workspace/messages";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const MAX_MESSAGE_LENGTH = 4000;

interface RouteContext {
  params: Promise<{ slug: string }>;
}

async function handleGET(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { slug } = await context.params;
  const { data: channel } = await supabase
    .from("channels")
    .select("id, kind")
    .eq("slug", slug)
    .eq("is_archived", false)
    .maybeSingle();

  if (!channel) {
    return NextResponse.json(
      { error: "Channel tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  let isReadOnlyDmViewer = false;
  if (channel.kind === "dm") {
    const { data: membership } = await supabase
      .from("channel_members")
      .select("id")
      .eq("channel_id", channel.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership) {
      if (profile.role === "owner") {
        isReadOnlyDmViewer = true;
      } else {
        return NextResponse.json(
          { error: "Percakapan tidak ditemukan atau akses ditolak." },
          { status: 404 }
        );
      }
    }
  }

  const after = request.nextUrl.searchParams.get("after");
  const [{ messages, error }, { activities }] = await Promise.all([
    fetchChannelMessages(supabase, channel.id, {
      after,
      limit: 50,
    }),
    isReadOnlyDmViewer
      ? Promise.resolve({ activities: [] as ChannelAgentActivity[] })
      : fetchChannelAgentActivity(supabase, channel.id),
  ]);

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat pesan channel." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { messages, activities },
    {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    }
  );
}

async function handlePOST(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  let body: { content?: unknown; attachment_ids?: unknown; reply_to_message_id?: unknown; quote_context?: unknown };
  try {
    body = (await request.json()) as {
      content?: unknown;
      attachment_ids?: unknown;
      reply_to_message_id?: unknown;
      quote_context?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  if (body.content !== undefined && typeof body.content !== "string") {
    return NextResponse.json(
      { error: "Isi pesan wajib berupa teks." },
      { status: 400 }
    );
  }

  const parsedAttachments = parseAttachmentIdsInput(body.attachment_ids);
  if (!parsedAttachments.ok) {
    return NextResponse.json(
      { error: parsedAttachments.error },
      { status: 400 }
    );
  }
  const attachmentIds = parsedAttachments.ids;

  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (content.length === 0 && attachmentIds.length === 0) {
    return NextResponse.json(
      { error: "Pesan tidak boleh kosong." },
      { status: 400 }
    );
  }

  if (content.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      {
        error: `Pesan terlalu panjang. Maksimal ${MAX_MESSAGE_LENGTH} karakter.`,
      },
      { status: 400 }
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
      { status: 404 }
    );
  }

  const isOwnerOnlyWrite =
    "owner_only_write" in channel && Boolean(channel.owner_only_write);
  if (isOwnerOnlyWrite && profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengirim pesan di kanal ini." },
      { status: 403 }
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
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: "Percakapan tidak ditemukan atau akses ditolak." },
        { status: 404 }
      );
    }
  }

  let adminClient: Awaited<ReturnType<typeof createSupabaseAdminClient>> = null;
  if (attachmentIds.length > 0) {
    adminClient = await createSupabaseAdminClient();
    if (!adminClient) {
      return NextResponse.json(
        { error: "Konfigurasi server belum lengkap." },
        { status: 503 }
      );
    }

    const verified = await verifyPendingAttachments(adminClient, {
      attachmentIds,
      channelId: channel.id,
      owner: { kind: "user", userId: user.id },
    });
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: 400 });
    }
  }

  const replyToMessageId =
    typeof body.reply_to_message_id === "string" && body.reply_to_message_id.trim()
      ? body.reply_to_message_id.trim()
      : null;
  if (replyToMessageId) {
    const { data: parent } = await supabase
      .from("messages")
      .select("id")
      .eq("id", replyToMessageId)
      .eq("channel_id", channel.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (!parent) {
      return NextResponse.json(
        { error: "Pesan yang dibalas tidak ada di kanal ini." },
        { status: 400 }
      );
    }
  }
  const quoteContext =
    typeof body.quote_context === "string" && body.quote_context.trim()
      ? body.quote_context.trim().slice(0, 2000)
      : null;

  const senderAgentId = profile.role === "operator" ? profile.agent_id : null;

  const { message, error } = await insertChannelMessage(supabase, {
    channelId: channel.id,
    senderUserId: user.id,
    senderAgentId,
    content,
    messageType:
      content.length === 0 && attachmentIds.length > 0 ? "file" : "text",
    replyToMessageId,
    quoteContext,
  });

  if (error || !message) {
    return NextResponse.json(
      { error: "Tidak dapat mengirim pesan ke channel ini." },
      { status: 403 }
    );
  }

  let finalMessage = message;
  if (attachmentIds.length > 0 && adminClient) {
    const claimed = await claimAndAttachPendingAttachments(adminClient, {
      attachmentIds,
      channelId: channel.id,
      messageId: message.id,
      owner: { kind: "user", userId: user.id },
    });

    if (!claimed.ok) {
      await adminClient.from("messages").delete().eq("id", message.id);
      return NextResponse.json(
        { error: claimed.error },
        { status: claimed.status }
      );
    }

    finalMessage = {
      ...message,
      attachments: claimed.attachments,
    };
  }

  // S-02: isi DM tidak dikirim ke Workers AI dan tidak dicatat di
  // satpam_labels. Pelabelan shadow hanya untuk kanal non-DM.
  if (channel.kind !== "dm") {
    after(() =>
      labelEventShadow({
        eventType: "pesan_web",
        eventId: finalMessage.id,
        channelSlug: slug,
        senderLabel: profile.role === "owner" ? "owner" : profile.agent?.slug ?? "operator",
        content: content || "(lampiran)",
      })
    );
  }

  return NextResponse.json(
    { message: finalMessage },
    {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/channels/[slug]/messages" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/channels/[slug]/messages" },
  handlePOST
);
