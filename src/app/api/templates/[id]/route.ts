import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { parseTaskPriorityInput } from "@/lib/workspace/tasks";
import {
  validateDueTime,
  validateOutputChannelSlug,
} from "@/lib/workspace/routine-schedule";
import {
  normalizeTemplateRow,
  TEMPLATE_SELECT,
  validateTemplateDate,
  type RecurrenceType,
  type RoutineKind,
} from "@/lib/workspace/templates";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/templates/[id]
 * Menyunting atau mengaktifkan/menonaktifkan template tugas berulang.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("recurring_task_templates")
    .select(
      "id, project_id, agent_id, agent_ids, assignee_scope, recurrence_type, day_of_week, day_of_month, routine_kind, output_channel_slug"
    )
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Template tidak ditemukan atau akses ditolak." },
      { status: 404 }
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

  const { projects } = await fetchVisibleProjects(supabase);
  const targetProjectId =
    typeof body.project_id === "string" && body.project_id.trim()
      ? body.project_id.trim()
      : existing.project_id;
  const project = projects.find((p) => p.id === targetProjectId) ?? null;
  if (!project) {
    return NextResponse.json(
      { error: "Anda tidak memiliki akses ke proyek tersebut." },
      { status: 403 }
    );
  }

  const updates: Record<string, unknown> = {
    updated_by: user.id,
  };

  if (body.project_id !== undefined) {
    updates.project_id = project.id;
  }

  if (body.title !== undefined) {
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
    updates.title = title;
  }

  if (body.description !== undefined) {
    updates.description =
      typeof body.description === "string" && body.description.trim().length > 0
        ? body.description.trim().slice(0, 2000)
        : null;
  }

  if (
    body.agent_id !== undefined ||
    body.agent_ids !== undefined ||
    body.assignee_scope !== undefined ||
    body.project_id !== undefined
  ) {
    const scope =
      body.assignee_scope !== undefined
        ? body.assignee_scope === "all"
          ? "all"
          : "specific"
        : existing.assignee_scope === "all"
          ? "all"
          : "specific";
    const rawIds = Array.isArray(body.agent_ids)
      ? body.agent_ids.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
      : typeof body.agent_id === "string" && body.agent_id.trim()
        ? [body.agent_id.trim()]
        : (existing.agent_ids ?? [existing.agent_id]);
    const agentIds: string[] = [...new Set(rawIds as string[])];
    if (scope === "specific" && agentIds.length === 0) {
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
    updates.assignee_scope = scope;
    updates.agent_ids = scope === "all" ? [] : agentIds;
    updates.agent_id = agentIds[0] ?? project.member_agent_ids[0] ?? existing.agent_id;
  }

  if (body.due_time !== undefined) {
    const { value: dueTime, error: dueTimeError } = validateDueTime(body.due_time);
    if (dueTimeError) {
      return NextResponse.json({ error: dueTimeError }, { status: 400 });
    }
    updates.due_time = dueTime;
  }

  if (body.priority !== undefined) {
    const { value: priority, error: priorityError } = parseTaskPriorityInput(
      body.priority
    );
    if (priorityError) {
      return NextResponse.json({ error: priorityError }, { status: 400 });
    }
    updates.priority = priority;
  }

  if (
    body.recurrence_type !== undefined ||
    body.day_of_week !== undefined ||
    body.day_of_month !== undefined
  ) {
    const recurrenceType =
      typeof body.recurrence_type === "string"
        ? body.recurrence_type.trim()
        : existing.recurrence_type;
    if (recurrenceType !== "daily" && recurrenceType !== "weekly" && recurrenceType !== "monthly") {
      return NextResponse.json(
        { error: "Pola pengulangan harus Harian, Mingguan, atau Bulanan." },
        { status: 400 }
      );
    }
    updates.recurrence_type = recurrenceType as RecurrenceType;
    if (recurrenceType === "weekly") {
      const dow =
        body.day_of_week !== undefined
          ? Number(body.day_of_week)
          : existing.day_of_week;
      if (!Number.isInteger(dow) || dow < 1 || dow > 7) {
        return NextResponse.json(
          { error: "Hari pengulangan mingguan harus antara 1 sampai 7." },
          { status: 400 }
        );
      }
      updates.day_of_week = dow;
      updates.day_of_month = null;
    } else if (recurrenceType === "daily") {
      updates.day_of_week = null;
      updates.day_of_month = null;
    } else {
      const dom =
        body.day_of_month !== undefined
          ? Number(body.day_of_month)
          : existing.day_of_month;
      if (!Number.isInteger(dom) || dom < 1 || dom > 28) {
        return NextResponse.json(
          { error: "Tanggal pengulangan bulanan harus antara 1 sampai 28." },
          { status: 400 }
        );
      }
      updates.day_of_month = dom;
      updates.day_of_week = null;
    }
  }

  if (body.next_due_date !== undefined) {
    const { value: nextDueDate, error: dateError } = validateTemplateDate(
      body.next_due_date
    );
    if (dateError || !nextDueDate) {
      return NextResponse.json(
        { error: dateError ?? "Tanggal jatuh tempo berikutnya tidak valid." },
        { status: 400 }
      );
    }
    updates.next_due_date = nextDueDate;
  }

  if (body.is_active !== undefined) {
    updates.is_active = Boolean(body.is_active);
  }

  let nextRoutineKind: RoutineKind =
    existing.routine_kind === "pesan" ? "pesan" : "tugas";
  if (body.routine_kind !== undefined) {
    const rawKind =
      typeof body.routine_kind === "string" ? body.routine_kind.trim() : "";
    if (rawKind !== "pesan" && rawKind !== "tugas") {
      return NextResponse.json(
        { error: "Jenis rutinitas harus Pesan atau Tugas." },
        { status: 400 }
      );
    }
    nextRoutineKind = rawKind;
    updates.routine_kind = nextRoutineKind;
  }

  let nextOutputChannelSlug: string | null =
    typeof existing.output_channel_slug === "string"
      ? existing.output_channel_slug
      : null;
  if (body.output_channel_slug !== undefined) {
    const { value: parsedSlug, error: channelSlugError } =
      validateOutputChannelSlug(body.output_channel_slug);
    if (channelSlugError) {
      return NextResponse.json({ error: channelSlugError }, { status: 400 });
    }
    if (parsedSlug) {
      const { data: targetChannel } = await supabase
        .from("channels")
        .select("slug")
        .eq("slug", parsedSlug)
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
    nextOutputChannelSlug = parsedSlug;
    updates.output_channel_slug = parsedSlug;
  }

  if (
    (body.routine_kind !== undefined || body.output_channel_slug !== undefined) &&
    nextRoutineKind === "pesan" &&
    !nextOutputChannelSlug
  ) {
    return NextResponse.json(
      { error: "Kanal tujuan wajib dipilih untuk rutinitas jenis Pesan." },
      { status: 400 }
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from("recurring_task_templates")
    .update(updates)
    .eq("id", id)
    .select(TEMPLATE_SELECT)
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal memperbarui template tugas." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    template: normalizeTemplateRow(
      updated as unknown as Parameters<typeof normalizeTemplateRow>[0]
    ),
  });
}

/**
 * DELETE /api/templates/[id]
 * Menghapus template tugas berulang (tugas yang sudah dibuat tetap tersimpan).
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing } = await supabase
    .from("recurring_task_templates")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: "Template tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { error: deleteError } = await supabase
    .from("recurring_task_templates")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus template tugas." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true, id });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/templates/[id]" },
  handlePATCH
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/templates/[id]" },
  handleDELETE
);
