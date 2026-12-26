import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  generateTemplateOccurrence,
  normalizeTemplateRow,
  TEMPLATE_SELECT,
  validateTemplateDate,
} from "@/lib/workspace/templates";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/templates/[id]/run
 * Menjalankan template secara idempoten untuk tanggal jatuh tempo berikutnya
 * (atau occurrence_date opsional). Tidak pernah membuat tugas ganda pada
 * periode yang sama.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: row, error: fetchError } = await supabase
    .from("recurring_task_templates")
    .select(TEMPLATE_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !row) {
    return NextResponse.json(
      { error: "Template tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const template = normalizeTemplateRow(
    row as unknown as Parameters<typeof normalizeTemplateRow>[0]
  );

  let targetDate = template.next_due_date;
  try {
    const raw = (await request.json().catch(() => ({}))) as {
      occurrence_date?: unknown;
    };
    if (raw && raw.occurrence_date !== undefined && raw.occurrence_date !== null && raw.occurrence_date !== "") {
      const { value, error: dateError } = validateTemplateDate(
        raw.occurrence_date
      );
      if (dateError || !value) {
        return NextResponse.json(
          { error: dateError ?? "Tanggal periode tidak valid." },
          { status: 400 }
        );
      }
      targetDate = value;
    }
  } catch {
    // Body opsional
  }

  const result = await generateTemplateOccurrence(
    supabase,
    template,
    targetDate,
    user.id
  );

  if (result.error) {
    return NextResponse.json(
      { error: "Gagal menjalankan template tugas." },
      { status: 500 }
    );
  }

  const { data: refreshedRow } = await supabase
    .from("recurring_task_templates")
    .select(TEMPLATE_SELECT)
    .eq("id", id)
    .maybeSingle();

  const updatedTemplate = refreshedRow
    ? normalizeTemplateRow(
        refreshedRow as unknown as Parameters<typeof normalizeTemplateRow>[0]
      )
    : { ...template, next_due_date: result.nextDueDate };

  return NextResponse.json({
    created: result.created,
    created_count: result.createdCount,
    duplicate: result.duplicate,
    task: result.task,
    tasks: result.tasks,
    run: result.run,
    template: updatedTemplate,
  });
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/templates/[id]/run" },
  handlePOST
);
