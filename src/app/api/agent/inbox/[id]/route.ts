import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  fetchUnreadInboxCount,
  VALID_INBOX_STATUSES,
  type InboxItemStatus,
} from "@/lib/workspace/inbox";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/agent/inbox/[id]
 * Mengubah status item Inbox (unread | read | in_progress | done) milik agent token ini saja.
 * Memerlukan scope: inbox:read.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, "inbox:read");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const nextStatus =
    typeof (rawBody as { status?: unknown })?.status === "string"
      ? (rawBody as { status: string }).status.trim()
      : "";

  if (!VALID_INBOX_STATUSES.has(nextStatus)) {
    return NextResponse.json(
      { error: "Status item Inbox tidak valid (unread, read, in_progress, done)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const typedStatus = nextStatus as InboxItemStatus;
  const nowIso = new Date().toISOString();

  const updatePayload: {
    status: InboxItemStatus;
    read_at?: string | null;
    completed_at?: string | null;
  } = {
    status: typedStatus,
  };

  if (typedStatus === "unread") {
    updatePayload.read_at = null;
    updatePayload.completed_at = null;
  } else if (typedStatus === "done") {
    updatePayload.read_at = nowIso;
    updatePayload.completed_at = nowIso;
  } else {
    updatePayload.read_at = nowIso;
    updatePayload.completed_at = null;
  }

  // Isolasi ketat: hanya boleh menyentuh item dengan agent_id = ctx.agent.id
  const { data: updated, error: updateError } = await ctx.admin
    .from("agent_inbox_items")
    .update(updatePayload)
    .eq("id", id)
    .eq("agent_id", ctx.agent.id)
    .select("id, agent_id, status, read_at, completed_at, updated_at")
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: "Gagal memperbarui status item Inbox." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Item Inbox tidak ditemukan atau bukan milik agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const unreadCount = await fetchUnreadInboxCount(ctx.admin, ctx.agent.id);

  return NextResponse.json(
    { item: updated, unreadCount },
    { headers: NO_STORE_HEADERS }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/inbox/[id]" },
  handlePATCH
);
