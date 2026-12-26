import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleChannels,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannel,
} from "@/lib/agent-api/auth";
import { fetchChannelMessages } from "@/lib/workspace/messages";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/agent/channels
 * Mengembalikan daftar channel non-DM yang dapat diakses agent ini beserta pesan terbaru.
 * Opsional: ?channel_id=<uuid> atau ?slug=<slug> untuk fokus satu channel (termasuk DM
 * yang melibatkan agent ini; 403 jika di luar akses), serta ?limit=<1..50>.
 * Memerlukan scope: inbox:read atau messages:write.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "inbox:read",
    "messages:write",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  const url = new URL(request.url);
  const channelIdParam = url.searchParams.get("channel_id")?.trim() || null;
  const slugParam = url.searchParams.get("slug")?.trim() || null;
  const rawLimit = Number(url.searchParams.get("limit") ?? "10");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50)
    : 10;

  if (channelIdParam || slugParam) {
    const matched = await resolveAgentAccessibleChannel(ctx, {
      channelId: channelIdParam || undefined,
      channelSlug: slugParam || undefined,
    });

    if (!matched) {
      return NextResponse.json(
        { error: "Channel tidak ditemukan atau tidak dapat diakses agent ini." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { messages, error } = await fetchChannelMessages(
      ctx.admin,
      matched.id,
      { limit }
    );
    if (error) {
      return NextResponse.json(
        { error: "Gagal memuat pesan channel." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        agent: ctx.agent,
        channel: matched,
        messages,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  const accessibleChannels = await getAgentAccessibleChannels(ctx);

  const channelsWithMessages = await Promise.all(
    accessibleChannels.map(async (channel) => {
      const { messages } = await fetchChannelMessages(ctx.admin, channel.id, {
        limit,
      });
      return {
        ...channel,
        recent_messages: messages,
      };
    })
  );

  return NextResponse.json(
    {
      agent: ctx.agent,
      channels: channelsWithMessages,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/channels" },
  handleGET
);
