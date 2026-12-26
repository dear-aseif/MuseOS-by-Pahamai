import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import type { AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";
import {
  fetchSkillTransferByIdAdmin,
  notifyAgentDivisionChannel,
} from "@/lib/workspace/skill-transfers-server";

export const dynamic = "force-dynamic";

const SKILL_TRANSFER_WRITE_SCOPES: AgentApiScope[] = [
  "tasks:write",
  "approvals:write",
  "messages:write",
];

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/agent/skill-transfers/[id]/respond
 * Penerima menerima ('accept') atau menolak ('decline') tawaran transfer skill.
 * - Hanya agent penerima (to_agent_id) yang boleh menanggapi; pihak lain ditolak 403.
 * - Hanya berlaku pada status 'offered'; status lain (termasuk status akhir) ditolak 409.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(
    request,
    SKILL_TRANSFER_WRITE_SCOPES
  );
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as { action?: unknown; note?: unknown };
  const rawAction =
    typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

  if (rawAction !== "accept" && rawAction !== "decline") {
    return NextResponse.json(
      { error: "Nilai action harus 'accept' atau 'decline'." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let note: string | null = null;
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
        { error: "Catatan tanggapan maksimal 1000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    note = trimmed.length > 0 ? trimmed : null;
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
          "Hanya agent penerima yang dapat menerima atau menolak tawaran transfer skill ini.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.status !== "offered") {
    return NextResponse.json(
      {
        error:
          "Tawaran ini tidak lagi berstatus ditawarkan dan tidak dapat ditanggapi ulang.",
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const nextStatus = rawAction === "accept" ? "accepted" : "declined";
  const respondedAt = new Date().toISOString();

  const { data: updated, error: updateError } = await ctx.admin
    .from("skill_transfers")
    .update({
      status: nextStatus,
      responded_at: respondedAt,
      response_note: note,
    })
    .eq("id", existing.id)
    .eq("to_agent_id", ctx.agent.id)
    .eq("status", "offered")
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal memperbarui tanggapan tawaran transfer skill." },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, existing.id);

  await notifyAgentDivisionChannel(ctx.admin, {
    targetAgentId: existing.from_agent_id,
    senderAgentId: ctx.agent.id,
    senderUserId: ctx.operatorUserId,
    content:
      nextStatus === "accepted"
        ? `${ctx.agent.name} menerima tawaran skill "${existing.skill_name}" dan memulai gerbang audit pra-install.`
        : `${ctx.agent.name} menolak tawaran skill "${existing.skill_name}" tanpa audit.${note ? ` Catatan: ${note}` : ""}`,
    metadata: {
      kind:
        nextStatus === "accepted"
          ? "skill_transfer_accepted"
          : "skill_transfer_declined",
      skill_transfer_id: existing.id,
    },
  });

  return NextResponse.json({ transfer }, { status: 200, headers: NO_STORE_HEADERS });
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]/respond" },
  handlePOST
);
