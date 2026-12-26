import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  DAILY_REPORT_SELECT,
  normalizeDailyReportRow,
} from "@/lib/workspace/reports";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/reports/[id]
 * Body: { read: boolean }
 * Khusus Owner: menandai laporan harian agent sudah dibaca (owner_read_at = now)
 * atau membatalkan tanda dibaca (owner_read_at = null). Hambatan dari laporan
 * yang sudah dibaca tidak lagi dihitung di Butuh Perhatian.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat menandai laporan sudah dibaca." },
      { status: 403 }
    );
  }

  let body: { read?: unknown };
  try {
    body = (await request.json()) as { read?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  if (typeof body.read !== "boolean") {
    return NextResponse.json(
      { error: "Nilai read wajib berupa true atau false." },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("daily_reports")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: "Laporan tidak ditemukan." },
      { status: 404 }
    );
  }

  const { data: saved, error } = await supabase
    .from("daily_reports")
    .update({ owner_read_at: body.read ? new Date().toISOString() : null })
    .eq("id", id)
    .select(DAILY_REPORT_SELECT)
    .single();

  if (error || !saved) {
    return NextResponse.json(
      { error: "Gagal memperbarui status baca laporan." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      report: normalizeDailyReportRow(
        saved as unknown as Parameters<typeof normalizeDailyReportRow>[0]
      ),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/reports/[id]" },
  handlePATCH
);
