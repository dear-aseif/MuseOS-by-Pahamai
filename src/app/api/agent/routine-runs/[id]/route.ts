import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannelById,
  resolveAgentAccessibleChannelBySlug,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  advanceOccurrenceDate,
  normalizeRecurrenceType,
  validateOutputChannelSlug,
  type RoutineRunStatus,
} from "@/lib/workspace/routine-schedule";
import {
  normalizeRoutineRunRow,
  ROUTINE_RUN_SELECT,
} from "@/lib/workspace/templates";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function witaDateFromIso(iso: string): string {
  const ms = Date.parse(iso);
  const witaMs = ms + 8 * 60 * 60 * 1000;
  return new Date(witaMs).toISOString().slice(0, 10);
}

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/agent/routine-runs/[id]
 * Memperbarui satu baris routine_runs berdasarkan ID (mis. menandai terkirim
 * beserta message_id atau menandai gagal).
 * Memerlukan scope: messages:write atau tasks:write.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, [
    "messages:write",
    "tasks:write",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "ID riwayat rutinitas tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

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
    status?: unknown;
    message_id?: unknown;
    channel_slug?: unknown;
  };

  const { data: existingRun, error: fetchError } = await ctx.admin
    .from("routine_runs")
    .select(ROUTINE_RUN_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existingRun) {
    return NextResponse.json(
      { error: "Riwayat hasil rutinitas tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { data: templateRow } = await ctx.admin
    .from("recurring_task_templates")
    .select(
      "id, project_id, recurrence_type, day_of_month, next_due_date, output_channel_slug"
    )
    .eq("id", existingRun.template_id as string)
    .maybeSingle();

  if (!templateRow) {
    return NextResponse.json(
      { error: "Rutinitas induk tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const accessibleProjectIds = await getAgentAccessibleProjectIds(ctx);
  if (!accessibleProjectIds.has(templateRow.project_id as string)) {
    return NextResponse.json(
      { error: "Agent ini tidak memiliki akses ke rutinitas tersebut." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const rawStatus =
    body.status === undefined || body.status === null || body.status === ""
      ? "terkirim"
      : typeof body.status === "string"
        ? body.status.trim()
        : "";
  if (
    rawStatus !== "terkirim" &&
    rawStatus !== "gagal" &&
    rawStatus !== "menunggu"
  ) {
    return NextResponse.json(
      { error: "status harus terkirim, gagal, atau menunggu." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const status = rawStatus as RoutineRunStatus;

  const messageId =
    body.message_id !== undefined
      ? typeof body.message_id === "string" && body.message_id.trim()
        ? body.message_id.trim()
        : null
      : ((existingRun.message_id as string | null) ?? null);

  if (status === "terkirim" && !messageId) {
    return NextResponse.json(
      { error: "message_id wajib diisi saat menandai status terkirim." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (messageId && !UUID_RE.test(messageId)) {
    return NextResponse.json(
      { error: "message_id tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { value: requestedChannelSlug, error: slugError } =
    validateOutputChannelSlug(body.channel_slug);
  if (slugError) {
    return NextResponse.json(
      { error: slugError },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let resolvedChannelSlug: string | null =
    requestedChannelSlug ??
    (typeof existingRun.channel_slug === "string"
      ? existingRun.channel_slug
      : null) ??
    (typeof templateRow.output_channel_slug === "string"
      ? templateRow.output_channel_slug
      : null);

  if (messageId) {
    const { data: messageRow } = await ctx.admin
      .from("messages")
      .select("id, channel_id, deleted_at")
      .eq("id", messageId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!messageRow) {
      return NextResponse.json(
        { error: "Pesan dengan message_id tersebut tidak ditemukan." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const msgChannel = await resolveAgentAccessibleChannelById(
      ctx,
      messageRow.channel_id as string
    );
    if (!msgChannel || msgChannel.kind === "dm") {
      return NextResponse.json(
        { error: "Kanal pesan tersebut tidak dapat diakses agent ini." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (requestedChannelSlug && requestedChannelSlug !== msgChannel.slug) {
      return NextResponse.json(
        { error: "channel_slug tidak sesuai dengan kanal pesan message_id." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    resolvedChannelSlug = msgChannel.slug;
  } else if (requestedChannelSlug) {
    const channel = await resolveAgentAccessibleChannelBySlug(
      ctx,
      requestedChannelSlug
    );
    if (!channel || channel.kind === "dm") {
      return NextResponse.json(
        { error: "Kanal tujuan tidak ditemukan atau tidak dapat diakses." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    resolvedChannelSlug = channel.slug;
  }

  const { data: updatedRow, error: updateError } = await ctx.admin
    .from("routine_runs")
    .update({
      status,
      message_id: messageId,
      channel_slug: resolvedChannelSlug,
    })
    .eq("id", id)
    .select(ROUTINE_RUN_SELECT)
    .maybeSingle();

  if (updateError || !updatedRow) {
    return NextResponse.json(
      { error: "Gagal memperbarui riwayat hasil rutinitas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (status === "terkirim" && typeof existingRun.scheduled_for === "string") {
    const occurrenceYmd = witaDateFromIso(existingRun.scheduled_for);
    const currentNextDue = templateRow.next_due_date as string;
    if (occurrenceYmd >= currentNextDue) {
      const nextDueDate = advanceOccurrenceDate(
        occurrenceYmd,
        normalizeRecurrenceType(templateRow.recurrence_type),
        (templateRow.day_of_month as number | null) ?? null
      );
      await ctx.admin
        .from("recurring_task_templates")
        .update({ next_due_date: nextDueDate })
        .eq("id", templateRow.id as string);
    }
  }

  const run = normalizeRoutineRunRow(
    updatedRow as Parameters<typeof normalizeRoutineRunRow>[0]
  );

  return NextResponse.json({ run }, { headers: NO_STORE_HEADERS });
}

export const PATCH = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/routine-runs/[id]" },
  handlePATCH
);
