import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { AGENT_API_SCOPES, type AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  buildContentDispositionHeader,
  UUID_PATTERN,
} from "@/lib/workspace/message-attachments";
import { SKILL_PACKAGES_BUCKET } from "@/lib/workspace/skill-zip";

export const dynamic = "force-dynamic";

const ALL_ACTIVE_AGENT_SCOPES: AgentApiScope[] = AGENT_API_SCOPES.map(
  (s) => s.value
);

const RECIPIENT_DOWNLOADABLE_STATUSES = new Set([
  "accepted",
  "audit_passed",
  "awaiting_approval",
  "approved",
  "install_failed",
  "installed",
]);

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/agent/skill-transfers/[id]/package
 * Mengunduh berkas ZIP paket skill dari storage privat.
 * - Hanya pengirim atau penerima yang boleh mengunduh; pihak ketiga ditolak 403.
 * - Penerima hanya boleh mengunduh setelah menerima tawaran (tidak pada status offered/declined/audit_failed/rejected).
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

  const { data: row, error: fetchError } = await ctx.admin
    .from("skill_transfers")
    .select("id, from_agent_id, to_agent_id, file_name, storage_path, status")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !row) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const isSender = row.from_agent_id === ctx.agent.id;
  const isRecipient = row.to_agent_id === ctx.agent.id;

  if (!isSender && !isRecipient) {
    return NextResponse.json(
      { error: "Paket skill ini berada di luar jangkauan akses agent Anda." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (isRecipient && !RECIPIENT_DOWNLOADABLE_STATUSES.has(row.status)) {
    return NextResponse.json(
      {
        error:
          "Paket hanya dapat diunduh oleh penerima setelah tawaran diterima dan selama transfer masih aktif.",
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const { data: blob, error: downloadError } = await ctx.admin.storage
    .from(SKILL_PACKAGES_BUCKET)
    .download(row.storage_path);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Gagal mengunduh berkas paket skill." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const arrayBuffer = await blob.arrayBuffer();

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": buildContentDispositionHeader(row.file_name, false),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]/package" },
  handleGET
);
