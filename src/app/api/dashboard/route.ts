import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchOwnerDashboardData } from "@/lib/workspace/dashboard";
import { withApiErrorLogging } from "@/lib/server/error-log";

/**
 * GET /api/dashboard
 * Ringkasan operasional khusus Owner (polling 5 detik).
 * Operator ditolak dengan 403 tanpa menerima data dashboard apa pun.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Halaman Dashboard hanya tersedia untuk Owner." },
      { status: 403 }
    );
  }

  const data = await fetchOwnerDashboardData(supabase);
  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/dashboard" },
  handleGET
);
