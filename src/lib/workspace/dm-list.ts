import type { SupabaseClient } from "@supabase/supabase-js";
import { formatActorDisplayName } from "@/lib/workspace/agent-display-name";
import type {
  WorkspaceAgentDmItem,
  WorkspaceDmTarget,
} from "@/lib/workspace/data";

export interface DmChannelSummary {
  dm_slug: string;
  channel_id: string | null;
  last_message_preview: string | null;
  last_message_at: string | null;
  last_sender_name: string | null;
  last_sender_is_self: boolean;
  unread_count: number;
}

export interface EnrichedDmTarget extends WorkspaceDmTarget {
  summary: DmChannelSummary;
}

export interface EnrichedAgentDmItem extends WorkspaceAgentDmItem {
  summary: DmChannelSummary;
}

interface RawDmMessageRow {
  id: string;
  channel_id: string;
  content: string;
  message_type: string;
  sender_user_id: string | null;
  created_at: string;
  sender_agent:
    | { slug?: string | null; name: string }
    | Array<{ slug?: string | null; name: string }>
    | null;
  sender_user:
    | { full_name: string; role?: string | null }
    | Array<{ full_name: string; role?: string | null }>
    | null;
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function buildSingleLinePreview(content: string, messageType: string): string {
  const collapsed = content.replace(/\s+/g, " ").trim();
  if (collapsed.length > 0) {
    return collapsed.length > 140 ? `${collapsed.slice(0, 140)}...` : collapsed;
  }
  if (messageType === "file") {
    return "Mengirim lampiran";
  }
  return "Pesan baru";
}

function emptySummary(dmSlug: string): DmChannelSummary {
  return {
    dm_slug: dmSlug,
    channel_id: null,
    last_message_preview: null,
    last_message_at: null,
    last_sender_name: null,
    last_sender_is_self: false,
    unread_count: 0,
  };
}

/**
 * Mengambil pratinjau pesan terakhir, waktu terakhir, dan hitungan pesan belum dibaca
 * untuk seluruh DM milik pengguna dalam SATU batch query (bukan N query per DM).
 *
 * Hanya dipanggil oleh halaman /dm dan endpoint GET /api/dm/summary;
 * TIDAK pernah dipanggil di layout shell (pagar CPU error 1102).
 */
export async function fetchDmSummariesBatch(
  supabase: SupabaseClient,
  userId: string,
  dmSlugs: string[],
  readOnlySlugs: ReadonlySet<string> = new Set()
): Promise<Record<string, DmChannelSummary>> {
  const uniqueSlugs = Array.from(
    new Set(dmSlugs.filter((s) => typeof s === "string" && s.length > 0))
  );
  const result: Record<string, DmChannelSummary> = {};
  for (const slug of uniqueSlugs) {
    result[slug] = emptySummary(slug);
  }
  if (uniqueSlugs.length === 0) {
    return result;
  }

  // 1. Cari channel DM yang sudah pernah dibuka (1 query batch)
  const { data: channelRows, error: channelsError } = await supabase
    .from("channels")
    .select("id, slug")
    .eq("kind", "dm")
    .eq("is_archived", false)
    .in("slug", uniqueSlugs);

  if (channelsError || !channelRows || channelRows.length === 0) {
    return result;
  }

  const channels = channelRows as Array<{ id: string; slug: string }>;
  const channelIds = channels.map((c) => c.id);
  const slugByChannelId = new Map(channels.map((c) => [c.id, c.slug]));

  for (const ch of channels) {
    if (result[ch.slug]) {
      result[ch.slug].channel_id = ch.id;
    }
  }

  // 2. Satu batch query pesan terbaru + satu batch query last_read_at milik user
  const [messagesRes, membershipsRes] = await Promise.all([
    supabase
      .from("messages")
      .select(
        `
        id,
        channel_id,
        content,
        message_type,
        sender_user_id,
        created_at,
        sender_agent:agents!messages_sender_agent_id_fkey(slug, name),
        sender_user:users!messages_sender_user_id_fkey(full_name, role)
      `
      )
      .in("channel_id", channelIds)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("channel_members")
      .select("channel_id, last_read_at")
      .in("channel_id", channelIds)
      .eq("user_id", userId),
  ]);

  const lastReadByChannelId = new Map<string, number | null>();
  for (const row of (membershipsRes.data ?? []) as Array<{
    channel_id: string;
    last_read_at: string | null;
  }>) {
    const parsed = row.last_read_at ? Date.parse(row.last_read_at) : null;
    lastReadByChannelId.set(
      row.channel_id,
      parsed !== null && !Number.isNaN(parsed) ? parsed : null
    );
  }

  const messages = (messagesRes.data ?? []) as unknown as RawDmMessageRow[];
  for (const msg of messages) {
    const slug = slugByChannelId.get(msg.channel_id);
    if (!slug || !result[slug]) continue;
    const summary = result[slug];

    // Pesan diurutkan terbaru lebih dulu: baris pertama per channel adalah pesan terakhir
    if (summary.last_message_at === null) {
      const senderAgent = pickSingle(msg.sender_agent);
      const senderUser = pickSingle(msg.sender_user);
      const isSelf = msg.sender_user_id === userId;
      summary.last_message_preview = buildSingleLinePreview(
        msg.content ?? "",
        msg.message_type
      );
      summary.last_message_at = msg.created_at;
      summary.last_sender_is_self = isSelf;
      summary.last_sender_name = isSelf
        ? "Anda"
        : (formatActorDisplayName({
            agent: senderAgent,
            user: senderUser,
            fallback: "",
          }) || null);
    }

    // Hitung belum dibaca hanya untuk DM milik sendiri (bukan mode hanya lihat Owner)
    if (!readOnlySlugs.has(slug) && msg.sender_user_id !== userId) {
      const lastReadMs = lastReadByChannelId.get(msg.channel_id) ?? null;
      const msgMs = Date.parse(msg.created_at);
      if (lastReadMs === null || (!Number.isNaN(msgMs) && msgMs > lastReadMs)) {
        summary.unread_count += 1;
      }
    }
  }

  return result;
}

/**
 * Mengurutkan daftar DM agar percakapan dengan pesan terbaru tampil di atas,
 * sedangkan DM yang belum pernah dimulai tetap mempertahankan urutan awal.
 */
export function sortDmTargetsByRecent(
  targets: WorkspaceDmTarget[],
  summaries: Record<string, DmChannelSummary>
): EnrichedDmTarget[] {
  return targets
    .map((target, index) => ({
      ...target,
      summary: summaries[target.dm_slug] ?? emptySummary(target.dm_slug),
      _order: index,
    }))
    .sort((a, b) => {
      const aMs = a.summary.last_message_at
        ? Date.parse(a.summary.last_message_at)
        : -1;
      const bMs = b.summary.last_message_at
        ? Date.parse(b.summary.last_message_at)
        : -1;
      if (aMs !== bMs) return bMs - aMs;
      return a._order - b._order;
    })
    .map(({ _order: _unused, ...rest }) => {
      void _unused;
      return rest;
    });
}

export function sortAgentDmsByRecent(
  items: WorkspaceAgentDmItem[],
  summaries: Record<string, DmChannelSummary>
): EnrichedAgentDmItem[] {
  return items
    .map((item, index) => ({
      ...item,
      summary: summaries[item.slug] ?? emptySummary(item.slug),
      _order: index,
    }))
    .sort((a, b) => {
      const aMs = a.summary.last_message_at
        ? Date.parse(a.summary.last_message_at)
        : -1;
      const bMs = b.summary.last_message_at
        ? Date.parse(b.summary.last_message_at)
        : -1;
      if (aMs !== bMs) return bMs - aMs;
      return a._order - b._order;
    })
    .map(({ _order: _unused, ...rest }) => {
      void _unused;
      return rest;
    });
}
