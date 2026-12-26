import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchApprovalsWithAudit,
  VALID_APPROVAL_CATEGORIES,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/approvals/[id]
 * Menyunting dan mengajukan ulang pengajuan yang berstatus Revisi ('revision_requested').
 * Hanya operator pemilik agent pengaju yang diperbolehkan.
 * Pengajuan yang sudah Disetujui/Ditolak terkunci (409).
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id: approvalId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "operator" || !profile.agent_id) {
    return NextResponse.json(
      { error: "Hanya operator pengaju yang dapat menyunting pengajuan revisi." },
      { status: 403 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("approvals")
    .select("id, agent_id, status, category")
    .eq("id", approvalId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Pengajuan tidak ditemukan atau bukan milik agent Anda." },
      { status: 403 }
    );
  }

  if (existing.agent_id !== profile.agent_id) {
    return NextResponse.json(
      { error: "Anda tidak dapat menyunting pengajuan milik agent lain." },
      { status: 403 }
    );
  }

  if (existing.category === "skill_install") {
    return NextResponse.json(
      { error: "Pengajuan pemasangan skill tidak dapat disunting. Ajukan paket baru agar diaudit ulang." },
      { status: 403 }
    );
  }

  if (existing.status === "approved" || existing.status === "rejected") {
    return NextResponse.json(
      { error: "Pengajuan yang sudah diputuskan terkunci dan tidak dapat disunting." },
      { status: 409 }
    );
  }

  if (existing.status !== "revision_requested") {
    return NextResponse.json(
      { error: "Hanya pengajuan berstatus Revisi yang dapat disunting dan diajukan ulang." },
      { status: 400 }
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
    category?: unknown;
    description?: unknown;
    task_id?: unknown;
    note?: unknown;
  };

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  const taskId =
    typeof body.task_id === "string" && body.task_id.trim() !== ""
      ? body.task_id.trim()
      : null;
  const resubmitNote =
    typeof body.note === "string" && body.note.trim() !== ""
      ? body.note.trim()
      : null;

  if (!title) {
    return NextResponse.json(
      { error: "Judul pengajuan wajib diisi." },
      { status: 400 }
    );
  }

  if (!VALID_APPROVAL_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori pengajuan tidak valid." },
      { status: 400 }
    );
  }

  if (category === "skill_install") {
    return NextResponse.json(
      { error: "Kategori pemasangan skill tidak dapat diajukan lewat revisi. Ajukan paket baru agar diaudit ulang." },
      { status: 400 }
    );
  }

  if (!description) {
    return NextResponse.json(
      { error: "Uraian pengajuan wajib diisi." },
      { status: 400 }
    );
  }

  let resolvedProjectId: string | null = null;
  if (taskId) {
    const { data: taskRow } = await supabase
      .from("tasks")
      .select("id, project_id")
      .eq("id", taskId)
      .is("archived_at", null)
      .maybeSingle();

    if (!taskRow) {
      return NextResponse.json(
        { error: "Tugas yang ditautkan tidak ditemukan atau tidak dapat diakses." },
        { status: 400 }
      );
    }
    resolvedProjectId = taskRow.project_id;
  }

  const { data: updated, error: updateError } = await supabase
    .from("approvals")
    .update({
      title,
      category: category as ApprovalCategory,
      description,
      task_id: taskId,
      project_id: resolvedProjectId,
      status: "pending",
      decided_by: null,
      decided_at: null,
      decision_note: null,
    })
    .eq("id", approvalId)
    .eq("agent_id", profile.agent_id)
    .eq("status", "revision_requested")
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal mengajukan ulang pengajuan." },
      { status: 500 }
    );
  }

  await supabase.from("approval_audit_logs").insert({
    approval_id: approvalId,
    agent_id: profile.agent_id,
    actor_user_id: user.id,
    action: "resubmitted",
    note: resubmitNote,
  });

  const { approvals, pendingCount } = await fetchApprovalsWithAudit(
    supabase,
    false
  );
  const refreshed = approvals.find((a) => a.id === approvalId) ?? null;

  return NextResponse.json({
    approval: refreshed,
    approvals,
    pendingCount,
  });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/approvals/[id]" },
  handlePATCH
);
