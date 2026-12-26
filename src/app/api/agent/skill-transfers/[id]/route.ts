import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { AGENT_API_SCOPES, type AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";
import { fetchSkillTransferByIdAdmin } from "@/lib/workspace/skill-transfers-server";

export const dynamic = "force-dynamic";

const ALL_ACTIVE_AGENT_SCOPES: AgentApiScope[] = AGENT_API_SCOPES.map(
  (s) => s.value
);

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/agent/skill-transfers/[id]
 * Membaca detail satu transfer skill bila menyangkut agent pemilik token.
 */
async function handleGET(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, ALL_ACTIVE_AGENT_SCOPES);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, id);
  if (!transfer) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (
    transfer.from_agent_id !== ctx.agent.id &&
    transfer.to_agent_id !== ctx.agent.id
  ) {
    return NextResponse.json(
      { error: "Transfer skill ini bukan milik atau tujuan agent Anda." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ transfer }, { status: 200, headers: NO_STORE_HEADERS });
}

/**
 * PATCH/PUT langsung ke /api/agent/skill-transfers/[id] selalu ditolak:
 * status transfer tidak pernah bisa diubah langsung atau dihidupkan kembali lewat API.
 */
async function handleDirectMutationBlocked() {
  return NextResponse.json(
    {
      error:
        "Status transfer skill tidak dapat diubah langsung. Gunakan alur resmi (respond, audit, approval, install).",
    },
    { status: 405, headers: { ...NO_STORE_HEADERS, Allow: "GET" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]" },
  handleGET
);
export const PATCH = handleDirectMutationBlocked;
export const PUT = handleDirectMutationBlocked;
