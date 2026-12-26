import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  DAILY_REPORT_SELECT,
  fetchDailyReportsByDate,
  fetchOperatorReportHistory,
  getTodayWitaDate,
  isValidIsoDate,
  normalizeDailyReportRow,
} from "@/lib/workspace/reports";
import { withApiErrorLogging } from "@/lib/server/error-log";

/**
 * GET /api/reports?date=YYYY-MM-DD
 * Mengambil laporan harian sesuai peran di bawah RLS:
 * - Owner: semua laporan agent pada tanggal yang dipilih.
 * - Operator: hanya laporan milik agent-nya sendiri (beserta riwayat).
 */
async function handleGET(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const todayWita = getTodayWitaDate();
  const requestedDate = url.searchParams.get("date");
  const selectedDate = isValidIsoDate(requestedDate)
    ? requestedDate!
    : todayWita;

  if (profile.role === "owner") {
    const { reports, error } = await fetchDailyReportsByDate(
      supabase,
      selectedDate
    );
    if (error) {
      return NextResponse.json(
        { error: "Gagal memuat laporan harian." },
        { status: 500 }
      );
    }
    return NextResponse.json({
      date: selectedDate,
      todayWita,
      reports,
    });
  }

  if (!profile.agent_id) {
    return NextResponse.json(
      { error: "Akun operator belum terikat ke agent." },
      { status: 403 }
    );
  }

  const { reports, error } = await fetchOperatorReportHistory(
    supabase,
    profile.agent_id
  );
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat riwayat laporan harian." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    date: selectedDate,
    todayWita,
    reports,
  });
}

/**
 * POST /api/reports
 * Membuat atau memperbarui laporan harian untuk tanggal hari ini (WITA / Asia/Makassar).
 * - Hanya Operator untuk agent miliknya sendiri (Owner bersifat hanya baca -> 403).
 * - Mengirim ulang di hari yang sama memperbarui baris yang sama (upsert unique agent_id + report_date).
 * - Tanggal selain hari ini WITA ditolak (403, laporan hari sebelumnya terkunci).
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  if (profile.role !== "operator" || !profile.agent_id) {
    return NextResponse.json(
      {
        error:
          "Laporan harian hanya dapat diisi oleh operator untuk agent miliknya sendiri.",
      },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const body = rawBody as {
    agent_id?: unknown;
    report_date?: unknown;
    completed_today?: unknown;
    in_progress?: unknown;
    blockers_text?: unknown;
    plan_tomorrow?: unknown;
  };

  if (
    typeof body.agent_id === "string" &&
    body.agent_id.trim() !== "" &&
    body.agent_id.trim() !== profile.agent_id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengisi laporan atas nama agent lain." },
      { status: 403 }
    );
  }

  const todayWita = getTodayWitaDate();
  const requestedDate =
    typeof body.report_date === "string" && body.report_date.trim() !== ""
      ? body.report_date.trim()
      : todayWita;

  if (!isValidIsoDate(requestedDate)) {
    return NextResponse.json(
      { error: "Format tanggal laporan tidak valid." },
      { status: 400 }
    );
  }

  if (requestedDate !== todayWita) {
    return NextResponse.json(
      {
        error:
          "Laporan hari sebelumnya terkunci dan tidak dapat disunting. Anda hanya dapat mengisi laporan untuk hari ini (WITA).",
      },
      { status: 403 }
    );
  }

  const completedToday =
    typeof body.completed_today === "string" ? body.completed_today.trim() : "";
  const inProgress =
    typeof body.in_progress === "string" ? body.in_progress.trim() : "";
  const blockersText =
    typeof body.blockers_text === "string" ? body.blockers_text.trim() : "";
  const planTomorrow =
    typeof body.plan_tomorrow === "string" ? body.plan_tomorrow.trim() : "";

  if (!completedToday) {
    return NextResponse.json(
      { error: "Kolom Selesai Hari Ini wajib diisi." },
      { status: 400 }
    );
  }

  if (!inProgress) {
    return NextResponse.json(
      { error: "Kolom Sedang Berjalan wajib diisi." },
      { status: 400 }
    );
  }

  if (!planTomorrow) {
    return NextResponse.json(
      { error: "Kolom Rencana Besok wajib diisi." },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: saved, error: upsertError } = await supabase
    .from("daily_reports")
    .upsert(
      {
        agent_id: profile.agent_id,
        author_user_id: user.id,
        report_date: todayWita,
        summary: completedToday,
        completed_today: completedToday,
        in_progress: inProgress,
        blockers_text: blockersText,
        plan_tomorrow: planTomorrow,
        status: "submitted",
        submitted_at: nowIso,
        // Laporan yang dikirim ulang dianggap baru, sehingga tanda dibaca Owner direset.
        owner_read_at: null,
      },
      { onConflict: "agent_id,report_date" }
    )
    .select(DAILY_REPORT_SELECT)
    .single();

  if (upsertError || !saved) {
    return NextResponse.json(
      { error: "Gagal menyimpan laporan harian." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    report: normalizeDailyReportRow(
      saved as unknown as Parameters<typeof normalizeDailyReportRow>[0]
    ),
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/reports" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/reports" },
  handlePOST
);
