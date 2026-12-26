import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchUnreadInboxCount,
  VALID_INBOX_STATUSES,
  type InboxItemStatus,
} from "@/lib/workspace/inbox";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ itemId: string }>;
}

/**
 * PATCH /api/inbox/[itemId]
 * Memperbarui status item Inbox (unread / read / in_progress / done).
 * Hanya operator pemilik agent tersebut yang dapat mengubah status item.
 * Owner bersifat hanya melihat (ditolak dengan 403).
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { itemId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role === "owner") {
    return NextResponse.json(
      {
        error:
          "Owner hanya dapat melihat Inbox agent dan tidak dapat mengubah status item.",
      },
      { status: 403 }
    );
  }

  if (!profile.agent_id) {
    return NextResponse.json(
      { error: "Akun operator belum terikat ke agent." },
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

  const nextStatus =
    typeof (rawBody as { status?: unknown })?.status === "string"
      ? (rawBody as { status: string }).status.trim()
      : "";

  if (!VALID_INBOX_STATUSES.has(nextStatus)) {
    return NextResponse.json(
      { error: "Status item Inbox tidak valid." },
      { status: 400 }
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

  const { data: updated, error: updateError } = await supabase
    .from("agent_inbox_items")
    .update(updatePayload)
    .eq("id", itemId)
    .eq("agent_id", profile.agent_id)
    .select("id, status, read_at, completed_at, updated_at")
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: "Gagal memperbarui status item Inbox." },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Item Inbox tidak ditemukan atau bukan milik agent Anda." },
      { status: 403 }
    );
  }

  const unreadCount = await fetchUnreadInboxCount(supabase, profile.agent_id);

  return NextResponse.json({
    item: updated,
    unreadCount,
  });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/inbox/[itemId]" },
  handlePATCH
);
