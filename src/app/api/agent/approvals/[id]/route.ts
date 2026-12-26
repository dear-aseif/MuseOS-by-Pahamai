import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { fetchApprovalByIdAdmin } from "@/lib/workspace/approvals";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/agent/approvals/[id]
 * Mengembalikan detail satu pengajuan persetujuan beserta status terbaru, catatan Owner,
 * dan jejak auditnya HANYA apabila pengajuan tersebut milik agent pemilik token.
 * Pengajuan milik agent lain ditolak dengan 403.
 * Memerlukan salah satu scope: approvals:write atau inbox:read.
 */
async function handleGET(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, [
    "approvals:write",
    "inbox:read",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Pengajuan persetujuan tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const { approval, error } = await fetchApprovalByIdAdmin(ctx.admin, id);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat detail pengajuan persetujuan." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!approval) {
    return NextResponse.json(
      { error: "Pengajuan persetujuan tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (approval.agent_id !== ctx.agent.id) {
    return NextResponse.json(
      { error: "Pengajuan persetujuan ini bukan milik agent Anda." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { approval },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/approvals/[id]" },
  handleGET
);
