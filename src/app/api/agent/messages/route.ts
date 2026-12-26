import { after, NextResponse } from "next/server";
import { labelEventShadow } from "@/lib/server/satpam";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannel,
} from "@/lib/agent-api/auth";
import { parseAttachmentIdsInput } from "@/lib/workspace/message-attachments";
import {
  claimAndAttachPendingAttachments,
  verifyPendingAttachments,
} from "@/lib/workspace/message-attachments-server";
import { MESSAGE_SELECT, normalizeMessageRow } from "@/lib/workspace/messages";
import { normalizeReplyTo } from "@/lib/workspace/message-reply";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * POST /api/agent/messages
 * Mengirim pesan (teks dan/atau lampiran file) ke channel yang dapat diakses
 * agent ini atas nama agent tersebut.
 * Memerlukan scope: messages:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "messages:write");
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

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as {
    channel_id?: unknown;
    channel_slug?: unknown;
    content?: unknown;
    attachment_ids?: unknown;
    reply_to_message_id?: unknown;
  };

  const channelId =
    typeof body.channel_id === "string" ? body.channel_id.trim() : "";
  const channelSlug =
    typeof body.channel_slug === "string" ? body.channel_slug.trim() : "";

  if (!channelId && !channelSlug) {
    return NextResponse.json(
      { error: "Tujuan channel (channel_id atau channel_slug) wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (body.content !== undefined && typeof body.content !== "string") {
    return NextResponse.json(
      { error: "Isi pesan wajib berupa teks." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsedAttachments = parseAttachmentIdsInput(body.attachment_ids);
  if (!parsedAttachments.ok) {
    return NextResponse.json(
      { error: parsedAttachments.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const attachmentIds = parsedAttachments.ids;

  const content = typeof body.content === "string" ? body.content.trim() : "";

  if (!content && attachmentIds.length === 0) {
    return NextResponse.json(
      { error: "Isi pesan tidak boleh kosong." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (content.length > 4000) {
    return NextResponse.json(
      { error: "Isi pesan maksimal 4000 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const targetChannel = await resolveAgentAccessibleChannel(ctx, {
    channelId: channelId || undefined,
    channelSlug: channelSlug || undefined,
  });

  if (!targetChannel) {
    return NextResponse.json(
      { error: "Channel tidak ditemukan atau tidak dapat diakses agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (targetChannel.owner_only_write) {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat menulis di kanal ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const replyToMessageId =
    typeof body.reply_to_message_id === "string" && body.reply_to_message_id.trim()
      ? body.reply_to_message_id.trim()
      : null;
  if (body.reply_to_message_id !== undefined && body.reply_to_message_id !== null && !replyToMessageId) {
    return NextResponse.json(
      { error: "reply_to_message_id wajib berupa id pesan." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (replyToMessageId) {
    const { data: parent } = await ctx.admin
      .from("messages")
      .select("id")
      .eq("id", replyToMessageId)
      .eq("channel_id", targetChannel.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (!parent) {
      return NextResponse.json(
        { error: "Pesan yang dibalas tidak ada di kanal ini." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (attachmentIds.length > 0) {
    const verified = await verifyPendingAttachments(ctx.admin, {
      attachmentIds,
      channelId: targetChannel.id,
      owner: { kind: "agent", agentId: ctx.agent.id },
    });

    if (!verified.ok) {
      return NextResponse.json(
        { error: verified.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const { data: inserted, error: insertError } = await ctx.admin
    .from("messages")
    .insert({
      channel_id: targetChannel.id,
      sender_user_id: null,
      sender_agent_id: ctx.agent.id,
      content,
      message_type:
        content.length === 0 && attachmentIds.length > 0 ? "file" : "text",
      parent_message_id: replyToMessageId,
    })
    .select(MESSAGE_SELECT)
    .maybeSingle();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal mengirim pesan ke channel." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  let normalizedMessage = normalizeMessageRow(
    inserted as unknown as Parameters<typeof normalizeMessageRow>[0]
  );

  if (replyToMessageId) {
    const { data: parentRow } = await ctx.admin
      .from("messages")
      .select(
        "id, content, sender_user:users!messages_sender_user_id_fkey(full_name, role), sender_agent:agents!messages_sender_agent_id_fkey(slug, name)"
      )
      .eq("id", replyToMessageId)
      .maybeSingle();
    if (parentRow) {
      normalizedMessage = {
        ...normalizedMessage,
        reply_to: normalizeReplyTo(
          parentRow as unknown as Parameters<typeof normalizeReplyTo>[0]
        ),
      };
    }
  }

  if (attachmentIds.length > 0) {
    const claimed = await claimAndAttachPendingAttachments(ctx.admin, {
      attachmentIds,
      channelId: targetChannel.id,
      messageId: normalizedMessage.id,
      owner: { kind: "agent", agentId: ctx.agent.id },
    });

    if (!claimed.ok) {
      await ctx.admin.from("messages").delete().eq("id", normalizedMessage.id);
      return NextResponse.json(
        { error: claimed.error },
        { status: claimed.status, headers: NO_STORE_HEADERS }
      );
    }

    normalizedMessage = {
      ...normalizedMessage,
      attachments: claimed.attachments,
    };
  }

  // Efek otomatis Task 24: setelah agent berhasil mengirim pesan, set state ke
  // idle dan tandai pesan baru sebagai dibaca. Kegagalan di sini tidak
  // menggagalkan pengiriman pesan.
  try {
    const nowIso = new Date().toISOString();
    await ctx.admin.from("agent_channel_activity").upsert(
      {
        agent_id: ctx.agent.id,
        channel_id: targetChannel.id,
        state: "idle",
        state_detail: null,
        last_read_message_id: normalizedMessage.id,
        last_read_at: nowIso,
        state_updated_at: nowIso,
      },
      { onConflict: "agent_id,channel_id" }
    );
  } catch {
    // Abaikan error pembaruan aktivitas agar respons pengiriman pesan tetap 201.
  }

  // S-02: isi DM tidak dikirim ke Workers AI dan tidak dicatat di
  // satpam_labels. Pelabelan shadow hanya untuk kanal non-DM.
  if (targetChannel.kind !== "dm") {
    after(() =>
      labelEventShadow({
        eventType: "pesan_agent",
        eventId: normalizedMessage.id,
        channelSlug: targetChannel.slug,
        senderLabel: ctx.agent.slug,
        content: content || "(lampiran)",
      })
    );
  }

  return NextResponse.json(
    {
      channel: targetChannel,
      message: normalizedMessage,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/messages" },
  handlePOST
);
