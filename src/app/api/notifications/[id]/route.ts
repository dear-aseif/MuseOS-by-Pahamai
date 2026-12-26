import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchBellBadgeCount,
  fetchUnreadUrgentNotificationCount,
} from "@/lib/workspace/notifications";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/notifications/[id]
 * Menandai satu notifikasi urgen milik pengguna aktif sebagai sudah dibaca.
 * Notifikasi milik pengguna lain tidak terlihat dan tidak dapat diubah (RLS).
 */
async function handlePATCH(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: existing } = await supabase
    .from("urgent_notifications")
    .select("id, is_read")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: "Notifikasi tidak ditemukan." },
      { status: 404 }
    );
  }

  const readAt = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("urgent_notifications")
    .update({ is_read: true, read_at: readAt })
    .eq("id", id)
    .select("id, is_read, read_at")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal memperbarui status baca notifikasi." },
      { status: 500 }
    );
  }

  const unreadCount = await fetchUnreadUrgentNotificationCount(supabase);
  const badgeCount = await fetchBellBadgeCount(supabase, {
    isOwner: profile.role === "owner",
    userId: profile.id,
    preloadedUnreadNotifications: unreadCount,
  });

  return NextResponse.json({
    notification: updated,
    unreadCount,
    badgeCount,
  });
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/notifications/[id]" },
  handlePATCH
);
