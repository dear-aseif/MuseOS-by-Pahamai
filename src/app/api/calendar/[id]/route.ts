import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CALENDAR_EVENT_SELECT,
  normalizeCalendarEventRow,
  VALID_CALENDAR_CATEGORIES,
  validateEventDate,
  validateEventTime,
  type CalendarEventCategory,
} from "@/lib/workspace/calendar";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/calendar/[id]
 * Menyunting acara bersama.
 * Owner dapat menyunting acara siapa pun; Operator hanya acaranya sendiri.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("calendar_events")
    .select("id, created_by")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Acara tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.created_by !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menyunting acara yang Anda buat sendiri." },
      { status: 403 }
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

  const { data: updated, error: updateError } = await supabase
    .from("calendar_events")
    .update({
      title,
      event_date: eventDate,
      event_time: eventTime,
      category: category as CalendarEventCategory,
      description,
      project_id: projectId,
      updated_by: user.id,
    })
    .eq("id", id)
    .select(CALENDAR_EVENT_SELECT)
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal memperbarui acara bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    event: normalizeCalendarEventRow(
      updated as unknown as Parameters<typeof normalizeCalendarEventRow>[0]
    ),
  });
}

/**
 * DELETE /api/calendar/[id]
 * Menghapus acara bersama.
 * Owner dapat menghapus acara siapa pun; Operator hanya acaranya sendiri.
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("calendar_events")
    .select("id, created_by")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Acara tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.created_by !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menghapus acara yang Anda buat sendiri." },
      { status: 403 }
    );
  }

  const { error: deleteError } = await supabase
    .from("calendar_events")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus acara bersama." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true, id });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/calendar/[id]" },
  handlePATCH
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/calendar/[id]" },
  handleDELETE
);
