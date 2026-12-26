import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { notifyOwnersNewApproval } from "@/lib/server/push";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";
import {
  buildSkillApprovalDescription,
  buildSkillApprovalPayload,
  fetchSkillTransferByIdAdmin,
} from "@/lib/workspace/skill-transfers-server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/agent/skill-transfers/[id]/approval
 * Agent penerima mengajukan persetujuan Owner (kategori 'skill_install') sesudah
 * audit pra-install lolos dengan rekomendasi pasang (atau pengajuan ulang baru
 * sesudah pemasangan sebelumnya berstatus 'install_failed').
 * Memerlukan scope: approvals:write.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, "approvals:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  let body: { title?: unknown; note?: unknown } = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "Format permintaan JSON tidak valid." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      body = parsed as { title?: unknown; note?: unknown };
    } catch {
      return NextResponse.json(
        { error: "Format permintaan JSON tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const existing = await fetchSkillTransferByIdAdmin(ctx.admin, id);
  if (!existing) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.to_agent_id !== ctx.agent.id) {
    return NextResponse.json(
      {
        error:
          "Hanya agent penerima yang dapat mengajukan persetujuan pemasangan skill ini.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (
    existing.status !== "audit_passed" &&
    existing.status !== "install_failed"
  ) {
    const isTerminalOrFailed =
      existing.status === "declined" ||
      existing.status === "audit_failed" ||
      existing.status === "rejected" ||
      existing.status === "installed";

    return NextResponse.json(
      {
        code: isTerminalOrFailed ? "TRANSFER_CLOSED" : "AUDIT_REQUIRED",
        error: isTerminalOrFailed
          ? "Transfer skill ini sudah berakhir dan tidak dapat diajukan persetujuan. Buat tawaran baru bila diperlukan."
          : "Persetujuan Owner hanya dapat diajukan setelah audit pra-install lolos dengan rekomendasi pasang.",
      },
      { status: isTerminalOrFailed ? 409 : 403, headers: NO_STORE_HEADERS }
    );
  }

  if (
    !existing.audit_passed ||
    existing.audit_has_binary ||
    existing.audit_recommendation !== "install" ||
    !existing.audit_report
  ) {
    return NextResponse.json(
      {
        code: "AUDIT_REQUIRED",
        error:
          "Syarat audit pra-install tanpa biner dengan rekomendasi pasang tidak terpenuhi.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const versionSuffix = existing.skill_version ? ` v${existing.skill_version}` : "";
  const defaultTitle =
    existing.status === "install_failed"
      ? `Pasang ulang skill: ${existing.skill_name}${versionSuffix}`
      : `Pasang skill: ${existing.skill_name}${versionSuffix}`;

  const customTitle =
    typeof body.title === "string" && body.title.trim().length > 0
      ? body.title.trim()
      : defaultTitle;

  if (customTitle.length > 200) {
    return NextResponse.json(
      { error: "Judul pengajuan maksimal 200 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let extraNote: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") {
      return NextResponse.json(
        { error: "Field note harus berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmed = body.note.trim();
    if (trimmed.length > 1000) {
      return NextResponse.json(
        { error: "Catatan pengajuan maksimal 1000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    extraNote = trimmed.length > 0 ? trimmed : null;
  }

  const description = buildSkillApprovalDescription({
    skillName: existing.skill_name,
    skillVersion: existing.skill_version,
    fromAgentName: existing.from_agent?.name ?? "Pengirim",
    toAgentName: existing.to_agent?.name ?? ctx.agent.name,
    fileName: existing.file_name,
    report: existing.audit_report,
    extraNote,
  });

  const payload = buildSkillApprovalPayload(existing, existing.audit_report);

  const { data: insertedApproval, error: approvalError } = await ctx.admin
    .from("approvals")
    .insert({
      agent_id: ctx.agent.id,
      project_id: null,
      task_id: null,
      requested_by: ctx.operatorUserId,
      title: customTitle,
      category: "skill_install",
      description,
      payload,
      status: "pending",
    })
    .select(
      "id, agent_id, title, category, description, payload, status, created_at"
    )
    .maybeSingle();

  if (approvalError || !insertedApproval) {
    return NextResponse.json(
      { error: "Gagal membuat pengajuan persetujuan pemasangan skill." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const { data: linked, error: linkError } = await ctx.admin
    .from("skill_transfers")
    .update({
      status: "awaiting_approval",
      approval_id: insertedApproval.id,
      install_error: null,
    })
    .eq("id", existing.id)
    .eq("to_agent_id", ctx.agent.id)
    .eq("status", existing.status)
    .select("id")
    .maybeSingle();

  if (linkError || !linked) {
    // Batalkan pengajuan yang belum sempat tertaut bila terjadi balapan status
    await ctx.admin.from("approvals").delete().eq("id", insertedApproval.id);
    return NextResponse.json(
      { error: "Gagal menautkan pengajuan persetujuan ke transfer skill." },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  await ctx.admin.from("approval_audit_logs").insert({
    approval_id: insertedApproval.id,
    agent_id: ctx.agent.id,
    actor_user_id: ctx.operatorUserId,
    action: "submitted",
    note: `Pengajuan pemasangan skill "${existing.skill_name}" oleh Agent ${ctx.agent.name} melalui API (${ctx.tokenLabel}).`,
  });

  await notifyOwnersNewApproval({
    id: insertedApproval.id,
    title: customTitle,
    category: "skill_install",
  });

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, existing.id);

  return NextResponse.json(
    {
      transfer,
      approval: insertedApproval,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]/approval" },
  handlePOST
);
