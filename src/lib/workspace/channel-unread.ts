import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Jumlah pesan belum dibaca per kanal untuk pengguna ini, ala Discord.
 * Patokan: channel_members.last_read_at (cadangan joined_at). Kanal yang
 * belum punya baris keanggotaan untuk pengguna ini (mis. Owner yang akses
 * lewat peran) memakai patokan 24 jam terakhir; membuka kanal membuat
 * baris keanggotaannya sehingga badge bersih sesudahnya. Pesan sendiri
 * tidak dihitung. Hasil per slug kanal, termasuk kanal DM.
 */
export async function fetchChannelUnreadCounts(
  supabase: SupabaseClient,
  userId: string
): Promise<Record<string, number>> {
  const [memberRes, channelRes] = await Promise.all([
    supabase
      .from("channel_members")
      .select("channel_id, last_read_at, joined_at")
      .eq("user_id", userId),
    supabase
      .from("channels")
      .select("id, slug")
      .eq("is_archived", false)
      .limit(200),
  ]);

  const channels = (channelRes.data ?? []) as Array<{
    id: string;
    slug: string;
  }>;
  if (channels.length === 0) return {};

  const memberByChannel = new Map(
    ((memberRes.data ?? []) as Array<{
      channel_id: string;
      last_read_at: string | null;
      joined_at: string;
    }>).map((row) => [row.channel_id, row])
  );

  const fallbackSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const sinceByChannel = new Map<string, { slug: string; since: string }>();
  let oldest = "";
  for (const channel of channels) {
    const member = memberByChannel.get(channel.id);
    const since = member?.last_read_at ?? member?.joined_at ?? fallbackSince;
    sinceByChannel.set(channel.id, { slug: channel.slug, since });
    if (!oldest || since < oldest) oldest = since;
  }

  const { data: messageRows } = await supabase
    .from("messages")
    .select("channel_id, created_at, sender_user_id")
    .in("channel_id", [...sinceByChannel.keys()])
    .gt("created_at", oldest)
    .order("created_at", { ascending: false })
    .limit(1000);

  const counts: Record<string, number> = {};
  for (const row of (messageRows ?? []) as Array<{
    channel_id: string;
    created_at: string;
    sender_user_id: string | null;
  }>) {
    if (row.sender_user_id === userId) continue;
    const entry = sinceByChannel.get(row.channel_id);
    if (!entry || row.created_at <= entry.since) continue;
    counts[entry.slug] = (counts[entry.slug] ?? 0) + 1;
  }
  return counts;
}
