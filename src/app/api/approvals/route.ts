import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchApprovalsWithAudit,
  VALID_APPROVAL_CATEGORIES,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { notifyOwnersNewApproval } from "@/lib/server/push";

/**
 * GET /api/approvals
 * Mengambil daftar pengajuan persetujuan beserta jejak audit di bawah RLS.
 * - Owner: semua pengajuan dari semua agent (Menunggu di paling atas) + pendingCount.
 * - Operator: hanya pengajuan milik agent-nya sendiri.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const isOwner = profile.role === "owner";
  const { approvals, pendingCount, error } = await fetchApprovalsWithAudit(
    supabase,
    isOwner
  );

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar persetujuan." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    approvals,
    pendingCount,
    isOwner,
  });
}

/**
 * POST /api/approvals
 * Membuat pengajuan persetujuan baru atas nama agent milik operator, berstatus Menunggu ('pending'),
 * dan mencatat jejak audit awal ('submitted').
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "operator" || !profile.agent_id) {
    return NextResponse.json(
      {
        error:
          "Pengajuan persetujuan hanya dapat dibuat oleh operator atas nama agent-nya.",
      },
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
    category?: unknown;
    description?: unknown;
    task_id?: unknown;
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

  if (!title) {
    return NextResponse.json(
      { error: "Judul pengajuan wajib diisi." },
      { status: 400 }
    );
  }

  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul pengajuan maksimal 200 karakter." },
      { status: 400 }
    );
  }

  if (!VALID_APPROVAL_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori pengajuan tidak valid." },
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

  const { data: inserted, error: insertError } = await supabase
    .from("approvals")
    .insert({
      agent_id: profile.agent_id,
      project_id: resolvedProjectId,
      task_id: taskId,
      requested_by: user.id,
      title,
      category: category as ApprovalCategory,
      description,
      status: "pending",
      decided_by: null,
      decided_at: null,
      decision_note: null,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan pengajuan persetujuan." },
      { status: 500 }
    );
  }

  await supabase.from("approval_audit_logs").insert({
    approval_id: inserted.id,
    agent_id: profile.agent_id,
    actor_user_id: user.id,
    action: "submitted",
    note: null,
  });

  await notifyOwnersNewApproval({
    id: inserted.id,
    title,
    category: category as ApprovalCategory,
  });

  const { approvals, pendingCount } = await fetchApprovalsWithAudit(
    supabase,
    false
  );
  const created = approvals.find((a) => a.id === inserted.id) ?? null;

  return NextResponse.json(
    {
      approval: created,
      approvals,
      pendingCount,
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/approvals" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/approvals" },
  handlePOST
);
