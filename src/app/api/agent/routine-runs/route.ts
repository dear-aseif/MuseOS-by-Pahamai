import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
  resolveAgentAccessibleChannelById,
  resolveAgentAccessibleChannelBySlug,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { getTodayWitaDate } from "@/lib/workspace/reports";
import {
  advanceOccurrenceDate,
  dueAtForOccurrence,
  normalizeRecurrenceType,
  normalizeRoutineKind,
  validateOutputChannelSlug,
  type RoutineRunStatus,
} from "@/lib/workspace/routine-schedule";
import {
  normalizeRoutineRunRow,
  ROUTINE_RUN_SELECT,
  validateTemplateDate,
} from "@/lib/workspace/templates";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function witaDateFromIso(iso: string): string {
  const ms = Date.parse(iso);
  const witaMs = ms + 8 * 60 * 60 * 1000;
  return new Date(witaMs).toISOString().slice(0, 10);
}

/**
 * GET /api/agent/routine-runs
 * Memuat daftar riwayat rutinitas (routine_runs) dan ringkasan rutinitas
 * pada proyek yang dapat diakses agent ini.
 * Memerlukan salah satu scope: inbox:read, messages:write, atau tasks:write.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "inbox:read",
    "messages:write",
    "tasks:write",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const url = new URL(request.url);
  const templateIdFilter = url.searchParams.get("template_id")?.trim() ?? "";
  const statusFilter = url.searchParams.get("status")?.trim() ?? "";
  const rawLimit = Number(url.searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
    : 30;

  if (templateIdFilter && !UUID_RE.test(templateIdFilter)) {
    return NextResponse.json(
      { error: "template_id tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (
    statusFilter &&
    statusFilter !== "menunggu" &&
    statusFilter !== "terkirim" &&
    statusFilter !== "gagal"
  ) {
    return NextResponse.json(
      { error: "status harus menunggu, terkirim, atau gagal." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const accessibleProjectIds = await getAgentAccessibleProjectIds(ctx);
  if (accessibleProjectIds.size === 0) {
    return NextResponse.json(
      { runs: [], templates: [] },
      { headers: NO_STORE_HEADERS }
    );
  }

  let tplQuery = ctx.admin
    .from("recurring_task_templates")
    .select(
      "id, project_id, title, routine_kind, output_channel_slug, due_time, next_due_date, is_active"
    )
    .in("project_id", [...accessibleProjectIds])
    .order("next_due_date", { ascending: true })
    .limit(100);

  if (templateIdFilter) {
    tplQuery = tplQuery.eq("id", templateIdFilter);
  }

  const { data: tplRows, error: tplError } = await tplQuery;
  if (tplError) {
    return NextResponse.json(
      { error: "Gagal memuat daftar rutinitas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const templates = (tplRows ?? []).map((t) => ({
    id: t.id as string,
    project_id: t.project_id as string,
    title: t.title as string,
    routine_kind: normalizeRoutineKind(t.routine_kind),
    output_channel_slug: (t.output_channel_slug as string | null) ?? null,
    due_time:
      typeof t.due_time === "string" ? t.due_time.slice(0, 5) : null,
    next_due_date: t.next_due_date as string,
    is_active: Boolean(t.is_active),
  }));

  if (templates.length === 0) {
    return NextResponse.json(
      { runs: [], templates: [] },
      { headers: NO_STORE_HEADERS }
    );
  }

  const templateMap = new Map(templates.map((t) => [t.id, t]));
  let runsQuery = ctx.admin
    .from("routine_runs")
    .select(ROUTINE_RUN_SELECT)
    .in(
      "template_id",
      templates.map((t) => t.id)
    )
    .order("scheduled_for", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (statusFilter) {
    runsQuery = runsQuery.eq("status", statusFilter);
  }

  const { data: runRows, error: runError } = await runsQuery;
  if (runError) {
    return NextResponse.json(
      { error: "Gagal memuat riwayat hasil rutinitas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const runs = ((runRows ?? []) as unknown as Parameters<
    typeof normalizeRoutineRunRow
  >[0][]).map((row) => {
    const normalized = normalizeRoutineRunRow(row);
    const tpl = templateMap.get(normalized.template_id);
    return {
      ...normalized,
      template_title: tpl?.title ?? null,
      routine_kind: tpl?.routine_kind ?? "tugas",
      output_channel_slug: tpl?.output_channel_slug ?? null,
    };
  });

  return NextResponse.json(
    { runs, templates },
    { headers: NO_STORE_HEADERS }
  );
}

/**
 * POST /api/agent/routine-runs
 * Menandai hasil kirim rutinitas (terkirim dengan message_id, atau gagal).
 * Bila baris routine_runs untuk jadwal tersebut belum ada (mis. agent berjalan
 * sebelum halaman Rutinitas dibuka), baris dibuat otomatis secara idempoten.
 * Memerlukan scope: messages:write atau tasks:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "messages:write",
    "tasks:write",
  ]);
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
    template_id?: unknown;
    status?: unknown;
    message_id?: unknown;
    channel_slug?: unknown;
    occurrence_date?: unknown;
    scheduled_for?: unknown;
  };

  const templateId =
    typeof body.template_id === "string" ? body.template_id.trim() : "";
  if (!templateId || !UUID_RE.test(templateId)) {
    return NextResponse.json(
      { error: "template_id wajib diisi dengan UUID yang valid." },
      { status: 400, headers: NO_STORE_HEADERS }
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

  const { data: templateRow, error: tplError } = await ctx.admin
    .from("recurring_task_templates")
    .select(
      "id, project_id, title, due_time, recurrence_type, day_of_month, next_due_date, output_channel_slug, routine_kind"
    )
    .eq("id", templateId)
    .maybeSingle();

  if (tplError || !templateRow) {
    return NextResponse.json(
      { error: "Rutinitas tidak ditemukan." },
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

  const messageId =
    typeof body.message_id === "string" && body.message_id.trim()
      ? body.message_id.trim()
      : null;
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

  const dueTime =
    typeof templateRow.due_time === "string"
      ? templateRow.due_time.slice(0, 5)
      : null;

  let scheduledFor: string | null = null;
  let existingPendingRunId: string | null = null;

  if (
    body.scheduled_for !== undefined &&
    body.scheduled_for !== null &&
    body.scheduled_for !== ""
  ) {
    if (typeof body.scheduled_for !== "string") {
      return NextResponse.json(
        { error: "scheduled_for harus berupa tanggal ISO 8601 yang valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const parsedMs = Date.parse(body.scheduled_for.trim());
    if (Number.isNaN(parsedMs)) {
      return NextResponse.json(
        { error: "scheduled_for harus berupa tanggal ISO 8601 yang valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    scheduledFor = new Date(parsedMs).toISOString();
  } else if (
    body.occurrence_date !== undefined &&
    body.occurrence_date !== null &&
    body.occurrence_date !== ""
  ) {
    const { value: parsedDate, error: dateError } = validateTemplateDate(
      body.occurrence_date
    );
    if (dateError || !parsedDate) {
      return NextResponse.json(
        { error: dateError ?? "occurrence_date tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    scheduledFor = dueAtForOccurrence(parsedDate, dueTime);
  } else {
    const { data: latestPending } = await ctx.admin
      .from("routine_runs")
      .select("id, scheduled_for")
      .eq("template_id", templateId)
      .eq("status", "menunggu")
      .order("scheduled_for", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestPending) {
      existingPendingRunId = latestPending.id as string;
      scheduledFor = latestPending.scheduled_for as string;
    } else {
      scheduledFor = dueAtForOccurrence(getTodayWitaDate(), dueTime);
    }
  }

  let savedRow: unknown = null;
  let saveError: { message?: string } | null = null;

  if (existingPendingRunId) {
    const res = await ctx.admin
      .from("routine_runs")
      .update({
        status,
        message_id: messageId,
        channel_slug: resolvedChannelSlug,
      })
      .eq("id", existingPendingRunId)
      .select(ROUTINE_RUN_SELECT)
      .maybeSingle();
    savedRow = res.data;
    saveError = res.error;
  } else {
    const res = await ctx.admin
      .from("routine_runs")
      .upsert(
        {
          template_id: templateId,
          scheduled_for: scheduledFor,
          status,
          message_id: messageId,
          channel_slug: resolvedChannelSlug,
        },
        { onConflict: "template_id,scheduled_for" }
      )
      .select(ROUTINE_RUN_SELECT)
      .maybeSingle();
    savedRow = res.data;
    saveError = res.error;
  }

  if (saveError || !savedRow) {
    return NextResponse.json(
      { error: "Gagal menyimpan status riwayat hasil rutinitas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  // Bila agent melaporkan terkirim sebelum jadwal dimajukan, majukan next_due_date
  // agar halaman Rutinitas tidak membuat ulang baris menunggu untuk periode ini.
  if (status === "terkirim" && scheduledFor) {
    const occurrenceYmd = witaDateFromIso(scheduledFor);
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
        .eq("id", templateId);
    }
  }

  const run = normalizeRoutineRunRow(
    savedRow as Parameters<typeof normalizeRoutineRunRow>[0]
  );

  return NextResponse.json(
    { run },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/routine-runs" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/routine-runs" },
  handlePOST
);
