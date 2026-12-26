import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchTeamPresence,
  recordOwnHeartbeat,
} from "@/lib/workspace/presence";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/presence
 * Mengembalikan daftar kehadiran keempat agent (dihitung saat dibaca dari last_seen)
 * di bawah RLS pengguna aktif.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { agents, error } = await fetchTeamPresence(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat indikator kehadiran tim." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { agents, checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * POST /api/presence
 * Mengirim detak jantung ringan untuk memperbarui last_seen pengguna aktif sendiri.
 * Percobaan menulis kehadiran milik pengguna/agent lain ditolak (HTTP 403).
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  try {
    const raw = (await request.json().catch(() => ({}))) as {
      user_id?: unknown;
      agent_id?: unknown;
    };
    if (
      raw &&
      typeof raw.user_id === "string" &&
      raw.user_id.trim() !== "" &&
      raw.user_id.trim() !== user.id
    ) {
      return NextResponse.json(
        { error: "Anda hanya dapat memperbarui kehadiran akun Anda sendiri." },
        { status: 403 }
      );
    }
    if (
      raw &&
      typeof raw.agent_id === "string" &&
      raw.agent_id.trim() !== "" &&
      raw.agent_id.trim() !== (profile.agent_id ?? "")
    ) {
      return NextResponse.json(
        { error: "Anda tidak dapat mengubah kehadiran agent milik pengguna lain." },
        { status: 403 }
      );
    }
  } catch {
    // Body opsional
  }

  const { presence, error: hbError } = await recordOwnHeartbeat(
    supabase,
    user.id,
    profile.agent_id
  );

  if (hbError || !presence) {
    return NextResponse.json(
      { error: "Gagal memperbarui kehadiran." },
      { status: 500 }
    );
  }

  const { agents } = await fetchTeamPresence(supabase);

  return NextResponse.json(
    { ok: true, presence, agents },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/presence" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/presence" },
  handlePOST
);
