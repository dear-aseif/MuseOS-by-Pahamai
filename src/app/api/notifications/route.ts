import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchBellBadgeSummary,
  fetchNotificationsData,
} from "@/lib/workspace/notifications";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { fetchChannelUnreadCounts } from "@/lib/workspace/channel-unread";

export const dynamic = "force-dynamic";

/**
 * GET /api/notifications
 * - Mode ringkas (?summary=1): hanya mengembalikan badgeCount, unreadCount,
 *   pendingApprovalsCount, dan ringkasan perhatian untuk polling shell.
 * - Mode penuh (default): memuat notifikasi urgen tersimpan, daftar tugas
 *   Urgen Lewat Tenggat, dan persetujuan menunggu di bawah RLS pengguna aktif.
 */
async function handleGET(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (request.nextUrl.searchParams.get("summary") === "1") {
    const [summary, channelUnread] = await Promise.all([
      fetchBellBadgeSummary(supabase, {
        isOwner: profile.role === "owner",
        userId: profile.id,
      }),
      fetchChannelUnreadCounts(supabase, profile.id),
    ]);
    return NextResponse.json({ ...summary, channelUnread }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const { data, error } = await fetchNotificationsData(supabase, profile);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar notifikasi urgen." },
      { status: 500 }
    );
  }

  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/notifications" },
  handleGET
);
