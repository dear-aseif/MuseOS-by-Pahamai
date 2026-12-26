import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  getCachedDoorbellChannelIds,
  setCachedDoorbellChannelIds,
} from "@/lib/agent-api/doorbell-cache";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/agent/doorbell?since=<ISO timestamp>
 * Endpoint polling ringan untuk doorbell agent (keputusan Owner 14 Des 2026,
 * cara kedua: polling menggantikan Supabase Realtime supaya pemasangan
 * ulang di VM baru selesai dalam hitungan detik tanpa dependensi).
 * Mengembalikan hanya kejadian baru sejak `since`: pesan kanal yang dapat
 * diakses agent ini (termasuk DM, bukan pesan agent sendiri) dan item
 * inbox milik agent ini. Tanpa isi pesan, hanya id dan penanda waktu,
 * persis bentuk event yang dulu ditulis listener Realtime.
 * Klien menyimpan `next_since` dan mengirimkannya pada polling berikut.
 * Memerlukan scope: inbox:read.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "inbox:read", {
    lightweight: true,
  });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const url = new URL(request.url);
  const serverTime = new Date();
  const rawSince = url.searchParams.get("since")?.trim() || "";
  const parsedSince = rawSince ? new Date(rawSince) : null;
  const floor = new Date(serverTime.getTime() - 24 * 60 * 60 * 1000);
  const since =
    parsedSince && !Number.isNaN(parsedSince.getTime())
      ? new Date(Math.max(parsedSince.getTime(), floor.getTime()))
      : new Date(serverTime.getTime() - 60 * 1000);
  const sinceIso = since.toISOString();

  // Semua query awal jalan paralel: endpoint ini dipanggil tiap beberapa
  // detik, jadi latensi serial adalah musuh utamanya. Aturan akses kanal
  // sama dengan getAgentAccessibleChannels, ditambah kanal DM tempat
  // operator agent ini anggota.
  const cachedIds = getCachedDoorbellChannelIds(ctx.agent.id);
  const cacheFresh = cachedIds !== null;
  const [channelsRes, membershipsRes, inboxRes] = await Promise.all([
    cacheFresh
      ? Promise.resolve({ data: null, error: null })
      : ctx.admin
          .from("channels")
          .select("id, slug, kind, agent_id")
          .eq("is_archived", false)
          .in("kind", ["general", "division", "project", "dm"]),
    cacheFresh || !ctx.operatorUserId
      ? Promise.resolve({ data: [] as { channel_id: string }[], error: null })
      : ctx.admin
          .from("channel_members")
          .select("channel_id")
          .eq("user_id", ctx.operatorUserId),
    ctx.admin
      .from("agent_inbox_items")
      .select("id, source_type, task_id, created_at")
      .eq("agent_id", ctx.agent.id)
      .gt("created_at", sinceIso)
      .order("created_at", { ascending: true })
      .limit(50),
  ]);

  if (inboxRes.error || channelsRes.error) {
    return NextResponse.json(
      { error: "Gagal memuat kejadian doorbell." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const channelIds = new Set<string>(cacheFresh ? cachedIds : []);
  if (!cacheFresh) {
    const memberSet = new Set((membershipsRes.data ?? []).map((m) => m.channel_id));
    for (const row of channelsRes.data ?? []) {
      if (
        (row.kind === "general" &&
          (row.slug === "umum" || row.slug === "pengumuman" || memberSet.has(row.id))) ||
        (row.kind === "division" && (row.agent_id === ctx.agent.id || memberSet.has(row.id))) ||
        ((row.kind === "project" || row.kind === "dm") && memberSet.has(row.id))
      ) {
        channelIds.add(row.id);
      }
    }
    setCachedDoorbellChannelIds(ctx.agent.id, [...channelIds]);
  }

  let messages: { id: string; channel_id: string; created_at: string }[] = [];
  if (channelIds.size > 0) {
    const { data, error } = await ctx.admin
      .from("messages")
      .select("id, channel_id, created_at")
      .in("channel_id", [...channelIds])
      .is("deleted_at", null)
      .gt("created_at", new Date(since.getTime() - 120 * 1000).toISOString())
      .or(`sender_agent_id.is.null,sender_agent_id.neq.${ctx.agent.id}`)
      .order("created_at", { ascending: true })
      .limit(50);
    if (error) {
      return NextResponse.json(
        { error: "Gagal memuat kejadian doorbell." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    messages = data ?? [];
  }

  const events = [
    ...messages.map((m) => ({
      kind: "message" as const,
      id: m.id,
      channel_id: m.channel_id,
      at: m.created_at,
    })),
    ...(inboxRes.data ?? []).map((i) => ({
      kind: "inbox" as const,
      id: i.id,
      source_type: i.source_type,
      task_id: i.task_id,
      at: i.created_at,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  // Bila salah satu daftar mentok di batas 50, kursor hanya maju sampai
  // kejadian terakhir yang terkirim supaya sisanya diambil polling berikut.
  const truncated = messages.length >= 50 || (inboxRes.data ?? []).length >= 50;
  const nextSince =
    truncated && events.length > 0
      ? events[events.length - 1].at
      : serverTime.toISOString();

  return NextResponse.json(
    {
      agent: { id: ctx.agent.id, slug: ctx.agent.slug },
      server_time: serverTime.toISOString(),
      next_since: nextSince,
      events,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/doorbell" },
  handleGET
);
