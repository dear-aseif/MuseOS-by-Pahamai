import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannelBySlug,
} from "@/lib/agent-api/auth";
import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  VALID_AGENT_ACTIVITY_STATES,
  type AgentActivityState,
} from "@/lib/workspace/channel-activity";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/agent/activity
 * Mencatat status aktivitas agent (reading, working, idle) serta status baca
 * pada sebuah kanal yang dapat diakses oleh agent pemilik token.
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
    channel_slug?: unknown;
    state?: unknown;
    last_read_message_id?: unknown;
    detail?: unknown;
  };

  const channelSlug =
    typeof body.channel_slug === "string" ? body.channel_slug.trim() : "";
  if (!channelSlug) {
    return NextResponse.json(
      { error: "Parameter channel_slug wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawState =
    typeof body.state === "string" ? body.state.trim() : "";
  if (!VALID_AGENT_ACTIVITY_STATES.has(rawState)) {
    return NextResponse.json(
      { error: "Nilai state tidak valid (harus reading, working, atau idle)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const state = rawState as AgentActivityState;

  let normalizedDetail: string | null = null;
  if (body.detail !== undefined && body.detail !== null) {
    if (typeof body.detail !== "string") {
      return NextResponse.json(
        { error: "Parameter detail harus berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedDetail = body.detail.trim();
    if (trimmedDetail.length > MAX_ACTIVITY_DETAIL_LENGTH) {
      return NextResponse.json(
        {
          error: `Parameter detail maksimal ${MAX_ACTIVITY_DETAIL_LENGTH} karakter.`,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    normalizedDetail = trimmedDetail.length > 0 ? trimmedDetail : null;
  }

  let lastReadMessageId: string | null = null;
  const hasLastReadInput =
    body.last_read_message_id !== undefined &&
    body.last_read_message_id !== null;
  if (hasLastReadInput) {
    if (typeof body.last_read_message_id !== "string") {
      return NextResponse.json(
        { error: "Parameter last_read_message_id harus berupa UUID valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedId = body.last_read_message_id.trim();
    if (!UUID_PATTERN.test(trimmedId)) {
      return NextResponse.json(
        { error: "Parameter last_read_message_id harus berupa UUID valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    lastReadMessageId = trimmedId;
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

  if (lastReadMessageId) {
    const { data: msgRow, error: msgError } = await ctx.admin
      .from("messages")
      .select("id, channel_id")
      .eq("id", lastReadMessageId)
      .eq("channel_id", targetChannel.id)
      .is("deleted_at", null)
      .maybeSingle();

    if (msgError || !msgRow) {
      return NextResponse.json(
        {
          error:
            "Pesan pada last_read_message_id tidak ditemukan di channel tersebut.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const nowIso = new Date().toISOString();
  const upsertPayload: Record<string, unknown> = {
    agent_id: ctx.agent.id,
    channel_id: targetChannel.id,
    state,
    state_detail: state === "idle" ? null : normalizedDetail,
    state_updated_at: nowIso,
  };

  if (lastReadMessageId) {
    upsertPayload.last_read_message_id = lastReadMessageId;
    upsertPayload.last_read_at = nowIso;
  }

  const { data: savedRow, error: upsertError } = await ctx.admin
    .from("agent_channel_activity")
    .upsert(upsertPayload, { onConflict: "agent_id,channel_id" })
    .select(
      `
      agent_id,
      channel_id,
      last_read_message_id,
      last_read_at,
      state,
      state_detail,
      state_updated_at,
      created_at
    `
    )
    .maybeSingle();

  if (upsertError || !savedRow) {
    return NextResponse.json(
      { error: "Gagal menyimpan aktivitas agent pada channel." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      activity: savedRow,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/activity" },
  handlePOST
);
