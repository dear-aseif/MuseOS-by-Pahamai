import { NextResponse } from "next/server";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";

export const dynamic = "force-dynamic";

// Kill switch manual pilot satpam, hanya Owner. Berlaku seketika,
// tanpa deploy ulang logika inti.
export async function POST(request: Request) {
  const { profile } = await getCurrentProfile();
  if (!profile || profile.role !== "owner") {
    return NextResponse.json({ error: "hanya Owner" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    enabled?: unknown;
  } | null;
  if (!body || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "enabled wajib boolean" }, { status: 400 });
  }
  const admin = await createServerAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "server belum siap" }, { status: 500 });
  }
  const { error } = await admin
    .from("satpam_pilot_state")
    .update({ enabled: body.enabled, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) {
    return NextResponse.json({ error: "gagal mengubah kill switch" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, enabled: body.enabled });
}
