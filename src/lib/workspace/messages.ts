import type { SupabaseClient } from "@supabase/supabase-js";
import {
  stripPlatformFromSelect,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import {
  fetchWorkspaceAvatarMaps,
  type WorkspaceAvatarMaps,
} from "@/lib/workspace/avatars-server";
import type { ChatMessageAttachment } from "@/lib/workspace/message-attachments";
import type { UserRole } from "@/types/database";
import { normalizeReplyTo, truncateQuote } from "@/lib/workspace/message-reply";

export { truncateQuote } from "@/lib/workspace/message-reply";
export type { ChatMessageReplyTo, RawReplyRow } from "@/lib/workspace/message-reply";
import type { ChatMessageReplyTo, RawReplyRow } from "@/lib/workspace/message-reply";

export interface ChatMessageSenderUser {
  id: string;
  full_name: string;
  role: UserRole;
  avatar_url?: string | null;
}

export interface ChatMessageSenderAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  division: string;
  brand_color: string;
  avatar_url?: string | null;
}

export interface ChatMessage {
  id: string;
  channel_id: string;
  sender_user_id: string | null;
  sender_agent_id: string | null;
  parent_message_id: string | null;
  reply_to: ChatMessageReplyTo | null;
  quote_context: string | null;
  content: string;
  message_type: string;
  created_at: string;
  sender_user: ChatMessageSenderUser | null;
  sender_agent: ChatMessageSenderAgent | null;
  attachments: ChatMessageAttachment[];
}

interface RawAttachmentRow {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at?: string;
}

interface RawMessageRow {
  id: string;
  channel_id: string;
  sender_user_id: string | null;
  sender_agent_id: string | null;
  parent_message_id?: string | null;
  reply_to?: RawReplyRow | RawReplyRow[] | null;
  metadata?: { quote_context?: unknown } | null;
  content: string;
  message_type: string;
  created_at: string;
  sender_user: ChatMessageSenderUser | ChatMessageSenderUser[] | null;
  sender_agent: ChatMessageSenderAgent | ChatMessageSenderAgent[] | null;
  attachments?: RawAttachmentRow[] | null;
}

export const MESSAGE_SELECT = `
  id,
  channel_id,
  sender_user_id,
  sender_agent_id,
  parent_message_id,
  metadata,
  content,
  message_type,
  created_at,
  sender_user:users!messages_sender_user_id_fkey(id, full_name, role, avatar_url),
  sender_agent:agents!messages_sender_agent_id_fkey(id, slug, name, platform, division, brand_color),
  attachments:message_attachments(id, file_name, mime_type, size_bytes, created_at)
`;

const MESSAGE_SELECT_LEGACY = stripPlatformFromSelect(MESSAGE_SELECT);

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeAttachments(
  rows: RawAttachmentRow[] | null | undefined
): ChatMessageAttachment[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  return [...rows]
    .sort((a, b) => {
      const timeA = a.created_at ? Date.parse(a.created_at) : 0;
      const timeB = b.created_at ? Date.parse(b.created_at) : 0;
      if (timeA !== timeB) return timeA - timeB;
      return a.id.localeCompare(b.id);
    })
    .map((item) => ({
      id: item.id,
      file_name: item.file_name,
      mime_type: item.mime_type,
      size_bytes: Number(item.size_bytes ?? 0),
    }));
}

export function normalizeMessageRow(row: RawMessageRow): ChatMessage {
  const quoteContext =
    row.metadata && typeof row.metadata.quote_context === "string"
      ? truncateQuote(row.metadata.quote_context, 300)
      : null;
  return {
    id: row.id,
    channel_id: row.channel_id,
    sender_user_id: row.sender_user_id,
    sender_agent_id: row.sender_agent_id,
    parent_message_id: row.parent_message_id ?? null,
    reply_to: normalizeReplyTo(row.reply_to),
    quote_context: quoteContext,
    content: row.content,
    message_type: row.message_type,
    created_at: row.created_at,
    sender_user: pickSingle(row.sender_user),
    sender_agent: pickSingle(row.sender_agent),
    attachments: normalizeAttachments(row.attachments),
  };
}

async function attachSenderAvatars(
  supabase: SupabaseClient,
  messages: ChatMessage[],
  preloadedAvatarMaps?: WorkspaceAvatarMaps
): Promise<ChatMessage[]> {
  if (messages.length === 0) return messages;
  const avatarMaps =
    preloadedAvatarMaps ?? (await fetchWorkspaceAvatarMaps(supabase));
  return messages.map((msg) => ({
    ...msg,
    sender_user: msg.sender_user
      ? {
          ...msg.sender_user,
          avatar_url:
            msg.sender_user.avatar_url ??
            avatarMaps.byUserId[msg.sender_user.id] ??
            null,
        }
      : null,
    sender_agent: msg.sender_agent
      ? {
          ...msg.sender_agent,
          avatar_url: avatarMaps.byAgentId[msg.sender_agent.id] ?? null,
        }
      : null,
  }));
}

/**
 * Mengisi ringkasan reply_to dari pesan induk dalam satu query tambahan,
 * hanya bila ada pesan balasan di daftar. Embed self-join PostgREST ambigu
 * karena messages punya beberapa FK, jadi jalur dua langkah ini yang aman.
 */
async function enrichReplyTo(
  supabase: SupabaseClient,
  messages: ChatMessage[]
): Promise<ChatMessage[]> {
  const parentIds = [
    ...new Set(
      messages
        .map((m) => m.parent_message_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (parentIds.length === 0) return messages;
  const { data } = await supabase
    .from("messages")
    .select(
      "id, content, sender_user:users!messages_sender_user_id_fkey(full_name, role), sender_agent:agents!messages_sender_agent_id_fkey(slug, name)"
    )
    .in("id", parentIds);
  const byId = new Map(
    ((data ?? []) as unknown as RawReplyRow[]).map((row) => [
      row.id,
      normalizeReplyTo(row),
    ])
  );
  return messages.map((m) =>
    m.parent_message_id
      ? { ...m, reply_to: byId.get(m.parent_message_id) ?? null }
      : m
  );
}

/**
 * Mengambil maksimal 50 pesan terakhir pada sebuah channel (di bawah RLS pengguna aktif),
 * dikembalikan dalam urutan kronologis lama ke baru (atas ke bawah).
 */
export async function fetchChannelMessages(
  supabase: SupabaseClient,
  channelId: string,
  options?: {
    after?: string | null;
    limit?: number;
    avatarMaps?: WorkspaceAvatarMaps;
  }
): Promise<{ messages: ChatMessage[]; error: string | null }> {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
  const after = options?.after?.trim() || null;

  if (after) {
    const { data, error } = await supabase
      .from("messages")
      .select(MESSAGE_SELECT)
      .eq("channel_id", channelId)
      .is("deleted_at", null)
      .gt("created_at", after)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);

    if (error) {
      return { messages: [], error: error.message };
    }

    const rows = ((data ?? []) as unknown as RawMessageRow[]).map(normalizeMessageRow);
    return {
      messages: await enrichReplyTo(
        supabase,
        await attachSenderAvatars(supabase, rows, options?.avatarMaps)
      ),
      error: null,
    };
  }

  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("messages")
        .select(MESSAGE_SELECT)
        .eq("channel_id", channelId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit),
    () =>
      supabase
        .from("messages")
        .select(MESSAGE_SELECT_LEGACY)
        .eq("channel_id", channelId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit)
  );

  if (error) {
    return { messages: [], error: error.message };
  }

  const rows = ((data ?? []) as unknown as RawMessageRow[])
    .map(normalizeMessageRow)
    .reverse();

  return {
    messages: await enrichReplyTo(
      supabase,
      await attachSenderAvatars(supabase, rows, options?.avatarMaps)
    ),
    error: null,
  };
}

/**
 * Menyimpan pesan baru pada sebuah channel di bawah RLS pengguna aktif.
 */
export async function insertChannelMessage(
  supabase: SupabaseClient,
  params: {
    channelId: string;
    senderUserId: string;
    senderAgentId: string | null;
    content: string;
    messageType?: "text" | "file";
    replyToMessageId?: string | null;
    quoteContext?: string | null;
  }
): Promise<{ message: ChatMessage | null; error: string | null }> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("messages")
        .insert({
          channel_id: params.channelId,
          sender_user_id: params.senderUserId,
          sender_agent_id: params.senderAgentId,
          content: params.content,
          message_type: params.messageType ?? "text",
          parent_message_id: params.replyToMessageId ?? null,
          metadata: params.quoteContext
            ? { quote_context: params.quoteContext.slice(0, 2000) }
            : {},
        })
        .select(MESSAGE_SELECT)
        .single(),
    () =>
      supabase
        .from("messages")
        .insert({
          channel_id: params.channelId,
          sender_user_id: params.senderUserId,
          sender_agent_id: params.senderAgentId,
          content: params.content,
          message_type: params.messageType ?? "text",
          parent_message_id: params.replyToMessageId ?? null,
          metadata: params.quoteContext
            ? { quote_context: params.quoteContext.slice(0, 2000) }
            : {},
        })
        .select(MESSAGE_SELECT_LEGACY)
        .single()
  );

  if (error || !data) {
    return {
      message: null,
      error: error?.message ?? "Gagal menyimpan pesan.",
    };
  }

  const [withAvatars] = await attachSenderAvatars(supabase, [
    normalizeMessageRow(data as unknown as RawMessageRow),
  ]);
  const [enriched] = withAvatars
    ? await enrichReplyTo(supabase, [withAvatars])
    : [withAvatars];

  return {
    message: enriched ?? null,
    error: null,
  };
}
