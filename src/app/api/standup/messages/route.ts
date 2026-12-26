import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  buildStandupStopMessage,
  buildStandupTurnMessage,
  isValidStandupTurnId,
  STANDUP_CHANNEL_SLUG,
  STANDUP_MAX_MESSAGE_LENGTH,
} from "@/lib/standup-floor";
import {
  fetchChannelMessages,
  insertChannelMessage,
} from "@/lib/workspace/messages";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

async function getOwnerContext() {
  const context = await getCurrentProfile();
  if (!context.user || !context.profile?.is_active) {
    return {
      response: NextResponse.json(
        { error: "Sesi berakhir. Silakan masuk kembali." },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }
  if (context.profile.role !== "owner") {
    return {
      response: NextResponse.json(
        { error: "Hanya Owner yang dapat mengatur lantai bicara." },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }
  return { context };
}

async function getStandupChannel(supabase: Awaited<
  ReturnType<typeof getCurrentProfile>
>["supabase"]) {
  const { data, error } = await supabase
    .from("channels")
    .select("id")
    .eq("slug", STANDUP_CHANNEL_SLUG)
    .eq("kind", "general")
    .eq("is_archived", false)
    .maybeSingle();
  return { channel: data, error };
}

async function handleGET(request: Request) {
  const owner = await getOwnerContext();
  if (owner.response) return owner.response;
  const { supabase } = owner.context;
  const { channel, error: channelError } = await getStandupChannel(supabase);
  if (channelError) {
    return NextResponse.json(
      { error: "Gagal memeriksa kanal standup." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!channel) {
    return NextResponse.json(
      { error: "Kanal umum untuk standup tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const after = new URL(request.url).searchParams.get("after");
  const result = await fetchChannelMessages(supabase, channel.id, {
    after,
    limit: 50,
  });
  if (result.error) {
    return NextResponse.json(
      { error: "Gagal memuat jawaban standup." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(
    { messages: result.messages },
    { headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: Request) {
  const owner = await getOwnerContext();
  if (owner.response) return owner.response;
  const { supabase, user } = owner.context;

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
    action?: unknown;
    turn_id?: unknown;
    agent_id?: unknown;
    agent_name?: unknown;
    question?: unknown;
  };

  if (body.action !== "start" && body.action !== "stop") {
    return NextResponse.json(
      { error: "Aksi lantai bicara tidak dikenal." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (
    typeof body.turn_id !== "string" ||
    !isValidStandupTurnId(body.turn_id)
  ) {
    return NextResponse.json(
      { error: "ID giliran tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let content: string;
  if (body.action === "stop") {
    content = buildStandupStopMessage(body.turn_id);
  } else {
    if (
      typeof body.agent_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        body.agent_id
      ) ||
      typeof body.agent_name !== "string" ||
      !body.agent_name.trim() ||
      body.agent_name.length > 80
    ) {
      return NextResponse.json(
        { error: "Agent tujuan tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (
      typeof body.question !== "string" ||
      !body.question.trim() ||
      body.question.trim().length > STANDUP_MAX_MESSAGE_LENGTH - 500
    ) {
      return NextResponse.json(
        { error: "Pertanyaan wajib diisi dan tidak terlalu panjang." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: agent } = await supabase
      .from("agents")
      .select("id, name")
      .eq("id", body.agent_id)
      .eq("is_active", true)
      .maybeSingle();
    if (!agent || agent.name !== body.agent_name.trim()) {
      return NextResponse.json(
        { error: "Agent tujuan tidak ditemukan atau tidak aktif." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    content = buildStandupTurnMessage({
      turnId: body.turn_id,
      agentName: agent.name,
      question: body.question,
    });
  }

  const { channel, error: channelError } = await getStandupChannel(supabase);
  if (channelError) {
    return NextResponse.json(
      { error: "Gagal memeriksa kanal standup." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!channel) {
    return NextResponse.json(
      { error: "Kanal umum untuk standup tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  const { message, error } = await insertChannelMessage(supabase, {
    channelId: channel.id,
    senderUserId: user.id,
    senderAgentId: null,
    content,
  });
  if (error || !message) {
    return NextResponse.json(
      { error: "Pesan lantai bicara tidak dapat dikirim." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(
    { message },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/standup/messages" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/standup/messages" },
  handlePOST
);
