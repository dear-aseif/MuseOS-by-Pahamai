import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  markAllNotificationsRead,
  type MarkAllNotificationsScope,
} from "@/lib/workspace/notifications";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const VALID_SCOPES = new Set<string>(["all", "task_completed"]);

/**
 * POST / PATCH /api/notifications/read-all
 * Menandai semua pemberitahuan yang belum dibaca milik pengguna aktif sebagai terbaca
 * dalam satu panggilan batch (hanya milik pengguna sendiri di bawah RLS).
 */
async function handleMarkAllRead(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  let scope: MarkAllNotificationsScope = "all";
  const rawText = await request.text();
  if (rawText.trim() !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "Format permintaan tidak valid." },
        { status: 400 }
      );
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      "scope" in parsed &&
      (parsed as { scope?: unknown }).scope !== undefined
    ) {
      const candidate = (parsed as { scope?: unknown }).scope;
      if (typeof candidate !== "string" || !VALID_SCOPES.has(candidate)) {
        return NextResponse.json(
          { error: "Cakupan pemberitahuan tidak valid." },
          { status: 400 }
        );
      }
      scope = candidate as MarkAllNotificationsScope;
    }
  }

  const { data, error } = await markAllNotificationsRead(supabase, {
    userId: user.id,
    isOwner: profile.role === "owner",
    scope,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: "Gagal menandai semua pemberitahuan sebagai terbaca." },
      { status: 500 }
    );
  }

  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/notifications/read-all" },
  handleMarkAllRead
);

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/notifications/read-all" },
  handleMarkAllRead
);
