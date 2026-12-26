import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { parseTaskPriorityInput } from "@/lib/workspace/tasks";
import {
  validateDueTime,
  validateOutputChannelSlug,
} from "@/lib/workspace/routine-schedule";
import {
  fetchTemplatesAndGeneratedTasks,
  normalizeTemplateRow,
  TEMPLATE_SELECT,
  validateTemplateDate,
  type RecurrenceType,
  type RoutineKind,
} from "@/lib/workspace/templates";
import {
  computeNextSortOrder,
  isMissingColumnError,
} from "@/lib/workspace/sidebar-order";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/templates
 * Memuat daftar template tugas berulang dan contoh tugas hasil template
 * pada proyek yang bisa diakses pengguna (RLS aktif).
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { todayWita, templates, generatedTasks, routineRuns, error } =
    await fetchTemplatesAndGeneratedTasks(supabase);

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar template tugas." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      todayWita,
      renderedAtIso: new Date().toISOString(),
      templates,
      generatedTasks,
      routineRuns,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * POST /api/templates
 * Membuat template tugas berulang baru.
 * Operator hanya bisa membuat template pada proyek yang bisa diaksesnya,
 * dan agent penanggung jawab harus anggota proyek tersebut.
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const body = rawBody as {
    title?: unknown;
    description?: unknown;
    project_id?: unknown;
    agent_id?: unknown;
    agent_ids?: unknown;
    assignee_scope?: unknown;
    due_time?: unknown;
    priority?: unknown;
    recurrence_type?: unknown;
    day_of_week?: unknown;
    day_of_month?: unknown;
    next_due_date?: unknown;
    is_active?: unknown;
    routine_kind?: unknown;
    output_channel_slug?: unknown;
  };

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json(
      { error: "Judul tugas pada template wajib diisi." },
      { status: 400 }
    );
  }
  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul tugas maksimal 200 karakter." },
      { status: 400 }
    );
  }

  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim().slice(0, 2000)
      : null;

  const projectId =
    typeof body.project_id === "string" ? body.project_id.trim() : "";
  if (!projectId) {
    return NextResponse.json(
      { error: "Proyek wajib dipilih." },
      { status: 400 }
    );
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === projectId) ?? null;
  if (!project) {
    return NextResponse.json(
      { error: "Anda tidak memiliki akses ke proyek tersebut." },
      { status: 403 }
    );
  }

  const assigneeScope = body.assignee_scope === "all" ? "all" : "specific";
  const rawAgentIds = Array.isArray(body.agent_ids)
    ? body.agent_ids.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
    : typeof body.agent_id === "string" && body.agent_id.trim()
      ? [body.agent_id.trim()]
      : [];
  const agentIds: string[] = [...new Set(rawAgentIds)];
  if (assigneeScope === "specific" && agentIds.length === 0) {
    return NextResponse.json(
      { error: "Penanggung jawab wajib dipilih." },
      { status: 400 }
    );
  }
  if (
    project.member_agent_ids.length > 0 &&
    agentIds.some((id) => !project.member_agent_ids.includes(id))
  ) {
    return NextResponse.json(
      { error: "Penanggung jawab harus anggota proyek yang dipilih." },
      { status: 400 }
    );
  }
  const agentId = agentIds[0] ?? project.member_agent_ids[0] ?? "";
  if (!agentId) {
    return NextResponse.json(
      { error: "Proyek belum punya agent anggota untuk rutinitas ini." },
      { status: 400 }
    );
  }
  const { value: dueTime, error: dueTimeError } = validateDueTime(body.due_time);
  if (dueTimeError) {
    return NextResponse.json({ error: dueTimeError }, { status: 400 });
  }

  const recurrenceType =
    typeof body.recurrence_type === "string" ? body.recurrence_type.trim() : "";
  if (recurrenceType !== "daily" && recurrenceType !== "weekly" && recurrenceType !== "monthly") {
    return NextResponse.json(
      { error: "Pola pengulangan harus Harian, Mingguan, atau Bulanan." },
      { status: 400 }
    );
  }

  let dayOfWeek: number | null = null;
  let dayOfMonth: number | null = null;

  if (recurrenceType === "weekly") {
    const parsedDow = Number(body.day_of_week);
    if (!Number.isInteger(parsedDow) || parsedDow < 1 || parsedDow > 7) {
      return NextResponse.json(
        { error: "Hari pengulangan mingguan harus antara Senin (1) sampai Minggu (7)." },
        { status: 400 }
      );
    }
    dayOfWeek = parsedDow;
  } else if (recurrenceType === "monthly") {
    const parsedDom = Number(body.day_of_month);
    if (!Number.isInteger(parsedDom) || parsedDom < 1 || parsedDom > 28) {
      return NextResponse.json(
        { error: "Tanggal pengulangan bulanan harus antara 1 sampai 28." },
        { status: 400 }
      );
    }
    dayOfMonth = parsedDom;
  }

  const { value: nextDueDate, error: dateError } = validateTemplateDate(
    body.next_due_date
  );
  if (dateError || !nextDueDate) {
    return NextResponse.json(
      { error: dateError ?? "Tanggal jatuh tempo berikutnya tidak valid." },
      { status: 400 }
    );
  }

  const { value: priority, error: priorityError } = parseTaskPriorityInput(
    body.priority
  );
  if (priorityError) {
    return NextResponse.json({ error: priorityError }, { status: 400 });
  }

  const rawRoutineKind =
    body.routine_kind === undefined || body.routine_kind === null || body.routine_kind === ""
      ? "tugas"
      : typeof body.routine_kind === "string"
        ? body.routine_kind.trim()
        : "";
  if (rawRoutineKind !== "pesan" && rawRoutineKind !== "tugas") {
    return NextResponse.json(
      { error: "Jenis rutinitas harus Pesan atau Tugas." },
      { status: 400 }
    );
  }
  const routineKind = rawRoutineKind as RoutineKind;

  const { value: outputChannelSlug, error: channelSlugError } =
    validateOutputChannelSlug(body.output_channel_slug);
  if (channelSlugError) {
    return NextResponse.json({ error: channelSlugError }, { status: 400 });
  }
  if (routineKind === "pesan" && !outputChannelSlug) {
    return NextResponse.json(
      { error: "Kanal tujuan wajib dipilih untuk rutinitas jenis Pesan." },
      { status: 400 }
    );
  }
  if (outputChannelSlug) {
    const { data: targetChannel } = await supabase
      .from("channels")
      .select("slug")
      .eq("slug", outputChannelSlug)
      .eq("is_archived", false)
      .neq("kind", "dm")
      .maybeSingle();
    if (!targetChannel) {
      return NextResponse.json(
        { error: "Kanal tujuan tidak ditemukan atau tidak dapat diakses." },
        { status: 400 }
      );
    }
  }

  const isActive = body.is_active === undefined ? true : Boolean(body.is_active);

  // Rutinitas baru masuk paling bawah bagian Rutinitas.
  let nextRoutineSortOrder: number | null = null;
  const routineOrderRes = await supabase
    .from("recurring_task_templates")
    .select("sort_order")
    .limit(500);
  if (!routineOrderRes.error && Array.isArray(routineOrderRes.data)) {
    nextRoutineSortOrder = computeNextSortOrder(
      (routineOrderRes.data as Array<{ sort_order?: number | null }>).map(
        (r) => r.sort_order
      )
    );
  }

  const templatePayload: Record<string, unknown> = {
    project_id: project.id,
    agent_id: agentId,
    agent_ids: assigneeScope === "all" ? [] : agentIds,
    assignee_scope: assigneeScope,
    due_time: dueTime,
    title,
    description,
    priority,
    recurrence_type: recurrenceType as RecurrenceType,
    day_of_week: dayOfWeek,
    day_of_month: dayOfMonth,
    next_due_date: nextDueDate,
    is_active: isActive,
    routine_kind: routineKind,
    output_channel_slug: outputChannelSlug,
    created_by: user.id,
    updated_by: user.id,
  };
  if (nextRoutineSortOrder !== null) {
    templatePayload.sort_order = nextRoutineSortOrder;
  }

  let { data: inserted, error: insertError } = await supabase
    .from("recurring_task_templates")
    .insert(templatePayload)
    .select(TEMPLATE_SELECT)
    .maybeSingle();

  if (
    insertError &&
    "sort_order" in templatePayload &&
    isMissingColumnError(insertError, "sort_order")
  ) {
    delete templatePayload.sort_order;
    const fallbackRes = await supabase
      .from("recurring_task_templates")
      .insert(templatePayload)
      .select(TEMPLATE_SELECT)
      .maybeSingle();
    inserted = fallbackRes.data;
    insertError = fallbackRes.error;
  }

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan template tugas berulang." },
      { status: 403 }
    );
  }

  return NextResponse.json(
    {
      template: normalizeTemplateRow(
        inserted as unknown as Parameters<typeof normalizeTemplateRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/templates" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/templates" },
  handlePOST
);
