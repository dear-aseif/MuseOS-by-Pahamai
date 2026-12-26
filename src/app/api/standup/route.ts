import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { fetchStandupRoomData } from "@/lib/standup";

export const dynamic = "force-dynamic";

async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Ruangan standup hanya dapat dibuka oleh Owner." },
      { status: 403 }
    );
  }

  const data = await fetchStandupRoomData(supabase);
  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/standup" },
  handleGET
);
