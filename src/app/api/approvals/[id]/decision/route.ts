import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchApprovalsWithAudit } from "@/lib/workspace/approvals";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const VALID_DECISIONS = new Set(["approved", "rejected", "revision_requested"]);

/**
 * POST /api/approvals/[id]/decision
 * Keputusan khusus Owner: Setujui ('approved'), Tolak ('rejected'), atau Minta Revisi ('revision_requested').
 * Pengajuan yang sudah Disetujui atau Ditolak terkunci permanen (409).
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { id: approvalId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat memutuskan pengajuan persetujuan." },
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

  const body = rawBody as { decision?: unknown; note?: unknown };
  const decision =
    typeof body.decision === "string" ? body.decision.trim() : "";
  const note =
    typeof body.note === "string" && body.note.trim() !== ""
      ? body.note.trim()
      : null;

  if (!VALID_DECISIONS.has(decision)) {
    return NextResponse.json(
      { error: "Jenis keputusan tidak valid." },
      { status: 400 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("approvals")
    .select("id, agent_id, status, category")
    .eq("id", approvalId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Pengajuan persetujuan tidak ditemukan." },
      { status: 404 }
    );
  }

  if (existing.status === "approved" || existing.status === "rejected") {
    return NextResponse.json(
      { error: "Pengajuan ini sudah diputuskan dan terkunci permanen." },
      { status: 409 }
    );
  }

  if (existing.category === "skill_install" && decision === "revision_requested") {
    return NextResponse.json(
      { error: "Pengajuan pemasangan skill hanya dapat disetujui atau ditolak, tidak dapat diminta revisi. Ajukan paket baru agar diaudit ulang." },
      { status: 400 }
    );
  }

  if (existing.status !== "pending") {
    return NextResponse.json(
      { error: "Keputusan hanya dapat diberikan pada pengajuan berstatus Menunggu." },
      { status: 400 }
    );
  }

  const decidedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("approvals")
    .update({
      status: decision,
      decided_by: user.id,
      decided_at: decidedAt,
      decision_note: note,
    })
    .eq("id", approvalId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (!updated && !updateError) {
    // R-04: baris tidak berubah karena statusnya sudah bukan pending,
    // artinya keputusan lain menang balapan. Itu konflik, bukan error server.
    return NextResponse.json(
      { error: "Pengajuan ini sudah diputuskan dan terkunci permanen." },
      { status: 409 }
    );
  }

  if (updateError) {
    return NextResponse.json(
      { error: "Gagal menyimpan keputusan persetujuan." },
      { status: 500 }
    );
  }

  await supabase.from("approval_audit_logs").insert({
    approval_id: approvalId,
    agent_id: existing.agent_id,
    actor_user_id: user.id,
    action: decision,
    note,
  });

  const { approvals, pendingCount } = await fetchApprovalsWithAudit(
    supabase,
    true
  );
  const refreshed = approvals.find((a) => a.id === approvalId) ?? null;

  return NextResponse.json({
    approval: refreshed,
    approvals,
    pendingCount,
  });
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/approvals/[id]/decision" },
  handlePOST
);
