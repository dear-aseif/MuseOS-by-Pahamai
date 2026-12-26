import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { getVapidConfig, sendPushToOwners } from "@/lib/server/push";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * POST /api/push/test
 * Khusus Owner: mengirim notifikasi push tes ke seluruh langganan Owner.
 */
async function handlePOST() {
  const { user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengirim notifikasi push tes." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const vapidConfig = await getVapidConfig();
  if (!vapidConfig) {
    return NextResponse.json(
      {
        error:
          "Kunci VAPID server belum dikonfigurasi. Pasang NEXT_PUBLIC_VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY terlebih dahulu.",
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const result = await sendPushToOwners({
    title: "Tes notifikasi MuseOS",
    body: "Notifikasi push persetujuan aktif di perangkat ini.",
    url: "/status",
  });

  return NextResponse.json(
    {
      sent: result.sent,
      total: result.total,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/push/test" },
  handlePOST
);
