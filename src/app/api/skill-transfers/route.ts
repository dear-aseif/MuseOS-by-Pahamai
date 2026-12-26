import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { fetchSkillTransfers } from "@/lib/workspace/skill-transfers";

export const dynamic = "force-dynamic";

/**
 * GET /api/skill-transfers
 * Mengambil daftar transfer skill antar agent di bawah RLS sesi pengguna aktif:
 * - Owner melihat seluruh transfer.
 * - Operator hanya melihat transfer yang menyangkut agent miliknya.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { transfers, error } = await fetchSkillTransfers(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar transfer skill." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    transfers,
    isOwner: profile.role === "owner",
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/skill-transfers" },
  handleGET
);
