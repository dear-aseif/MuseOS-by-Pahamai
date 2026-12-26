import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { fetchAgentInboxItems } from "@/lib/workspace/inbox";
import {
  normalizeSkillTransferRow,
  SKILL_TRANSFER_SELECT,
  type RawSkillTransferRow,
} from "@/lib/workspace/skill-transfers";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/agent/inbox
 * Mengembalikan daftar item Inbox (tugas dan serah terima) serta transfer skill
 * aktif HANYA milik agent token ini.
 * Memerlukan scope: inbox:read.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "inbox:read");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const [{ items, unreadCount, error }, skillTransferQuery] = await Promise.all([
    fetchAgentInboxItems(ctx.admin, ctx.agent.id),
    ctx.admin
      .from("skill_transfers")
      .select(SKILL_TRANSFER_SELECT)
      .or(`from_agent_id.eq.${ctx.agent.id},to_agent_id.eq.${ctx.agent.id}`)
      .in("status", [
        "offered",
        "accepted",
        "audit_passed",
        "awaiting_approval",
        "approved",
        "install_failed",
      ])
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat item Inbox agent." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const skillTransfers = (
    (skillTransferQuery.data ?? []) as unknown as RawSkillTransferRow[]
  ).map(normalizeSkillTransferRow);

  return NextResponse.json(
    {
      agent: ctx.agent,
      unreadCount,
      items,
      skill_transfers: skillTransfers,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/inbox" },
  handleGET
);
