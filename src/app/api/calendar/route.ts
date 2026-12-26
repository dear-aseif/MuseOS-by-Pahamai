import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CALENDAR_EVENT_SELECT,
  fetchCalendarData,
  normalizeCalendarEventRow,
  VALID_CALENDAR_CATEGORIES,
  validateEventDate,
  validateEventTime,
  type CalendarEventCategory,
} from "@/lib/workspace/calendar";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  normalizeTemplateRow,
  TEMPLATE_SELECT,
} from "@/lib/workspace/templates";
import { validateDueTime } from "@/lib/workspace/routine-schedule";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/calendar
 * Memuat seluruh data Kalender Bersama (tenggat tugas dari proyek yang bisa
 * diakses, semua acara bersama, dan daftar proyek) di bawah RLS pengguna aktif.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data, error } = await fetchCalendarData(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat data Kalender Bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json(data);
}

/**
 * POST /api/calendar
 * Membuat acara bersama baru (Owner maupun Operator dapat membuat acara).
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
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
    event_date?: unknown;
    event_time?: unknown;
    category?: unknown;
    description?: unknown;
    project_id?: unknown;
    recurrence?: unknown;
  };

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json(
      { error: "Judul acara wajib diisi." },
      { status: 400 }
    );
  }
  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul acara maksimal 200 karakter." },
      { status: 400 }
    );
  }

  const { value: eventDate, error: dateError } = validateEventDate(
    body.event_date
  );
  if (dateError || !eventDate) {
    return NextResponse.json(
      { error: dateError ?? "Tanggal acara tidak valid." },
      { status: 400 }
    );
  }

  const { value: eventTime, error: timeError } = validateEventTime(
    body.event_time
  );
  if (timeError) {
    return NextResponse.json({ error: timeError }, { status: 400 });
  }

  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  if (!VALID_CALENDAR_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori acara tidak valid." },
      { status: 400 }
    );
  }

  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim()
      : null;

  let projectId: string | null = null;
  if (
    body.project_id !== null &&
    body.project_id !== undefined &&
    body.project_id !== ""
  ) {
    if (typeof body.project_id !== "string" || !UUID_RE.test(body.project_id)) {
      return NextResponse.json(
        { error: "Proyek terkait tidak valid." },
        { status: 400 }
      );
    }
    const { data: projectRow } = await supabase
      .from("projects")
      .select("id")
      .eq("id", body.project_id)
      .is("archived_at", null)
      .neq("status", "archived")
      .maybeSingle();
    if (!projectRow) {
      return NextResponse.json(
        { error: "Anda tidak memiliki akses ke proyek terkait tersebut." },
        { status: 403 }
      );
    }
    projectId = projectRow.id;
  }

  // Acara berulang dari kalender adalah rutinitas: buat template rutinitas,
  // bukan acara sekali. Tenggat tugas hasilnya tampil lagi di kalender ini.
  const recurrence =
    body.recurrence && typeof body.recurrence === "object"
      ? (body.recurrence as {
          type?: unknown;
          assignee_scope?: unknown;
          agent_ids?: unknown;
        })
      : null;
  if (recurrence && recurrence.type && recurrence.type !== "none") {
    const type = recurrence.type;
    if (type !== "daily" && type !== "weekly" && type !== "monthly") {
      return NextResponse.json(
        { error: "Pola pengulangan harus Harian, Mingguan, atau Bulanan." },
        { status: 400 }
      );
    }
    if (!projectId) {
      return NextResponse.json(
        { error: "Acara berulang wajib memilih proyek terkait." },
        { status: 400 }
      );
    }
    const { projects } = await fetchVisibleProjects(supabase);
    const project = projects.find((p) => p.id === projectId) ?? null;
    if (!project) {
      return NextResponse.json(
        { error: "Anda tidak memiliki akses ke proyek terkait tersebut." },
        { status: 403 }
      );
    }
    const scope = recurrence.assignee_scope === "all" ? "all" : "specific";
    const rawIds = Array.isArray(recurrence.agent_ids)
      ? recurrence.agent_ids.filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        )
      : [];
    const agentIds: string[] = [...new Set(rawIds as string[])];
    if (scope === "specific" && agentIds.length === 0) {
      return NextResponse.json(
        { error: "Penanggung jawab rutinitas wajib dipilih." },
        { status: 400 }
      );
    }
    if (agentIds.some((id) => !project.member_agent_ids.includes(id))) {
      return NextResponse.json(
        { error: "Penanggung jawab harus anggota proyek yang dipilih." },
        { status: 400 }
      );
    }
    const anchor = agentIds[0] ?? project.member_agent_ids[0] ?? "";
    if (!anchor) {
      return NextResponse.json(
        { error: "Proyek belum punya agent anggota untuk rutinitas ini." },
        { status: 400 }
      );
    }
    const { value: dueTime } = validateDueTime(eventTime);
    const dow = ((new Date(`${eventDate}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const dom = Math.min(Number(eventDate.slice(8, 10)), 28);
    const { data: tpl, error: tplError } = await supabase
      .from("recurring_task_templates")
      .insert({
        project_id: project.id,
        agent_id: anchor,
        agent_ids: scope === "all" ? [] : agentIds,
        assignee_scope: scope,
        due_time: dueTime,
        title,
        description,
        priority: "medium",
        recurrence_type: type,
        day_of_week: type === "weekly" ? dow : null,
        day_of_month: type === "monthly" ? dom : null,
        next_due_date: eventDate,
        is_active: true,
        created_by: user.id,
        updated_by: user.id,
      })
      .select(TEMPLATE_SELECT)
      .maybeSingle();
    if (tplError || !tpl) {
      return NextResponse.json(
        { error: "Gagal membuat rutinitas dari acara berulang." },
        { status: 500 }
      );
    }
    return NextResponse.json(
      {
        routine: normalizeTemplateRow(
          tpl as unknown as Parameters<typeof normalizeTemplateRow>[0]
        ),
      },
      { status: 201 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("calendar_events")
    .insert({
      title,
      event_date: eventDate,
      event_time: eventTime,
      category: category as CalendarEventCategory,
      description,
      project_id: projectId,
      created_by: user.id,
      created_by_agent_id: profile.agent_id,
      updated_by: user.id,
    })
    .select(CALENDAR_EVENT_SELECT)
    .maybeSingle();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan acara bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      event: normalizeCalendarEventRow(
        inserted as unknown as Parameters<typeof normalizeCalendarEventRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/calendar" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/calendar" },
  handlePOST
);
