import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  DAILY_REPORT_SELECT,
  getTodayWitaDate,
  isValidIsoDate,
  normalizeDailyReportRow,
} from "@/lib/workspace/reports";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * POST /api/agent/reports
 * Mengirim atau memperbarui laporan harian untuk tanggal hari ini (WITA / Asia/Makassar)
 * atas nama agent pemilik token. Satu baris per hari per agent; kirim ulang memperbarui baris yang sama.
 * Memerlukan scope: reports:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "reports:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as {
    report_date?: unknown;
    completed_today?: unknown;
    in_progress?: unknown;
    blockers_text?: unknown;
    plan_tomorrow?: unknown;
  };

  const todayWita = getTodayWitaDate();
  const requestedDate =
    typeof body.report_date === "string" && body.report_date.trim() !== ""
      ? body.report_date.trim()
      : todayWita;

  if (!isValidIsoDate(requestedDate)) {
    return NextResponse.json(
      { error: "Format tanggal laporan tidak valid (YYYY-MM-DD)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (requestedDate !== todayWita) {
    return NextResponse.json(
      {
        error:
          "Laporan harian hanya dapat dikirim atau diperbarui untuk tanggal hari ini (WITA).",
      },
      { status: 403, headers: NO_STORE_HEADERS }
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

  if (!completedToday && !inProgress && !blockersText && !planTomorrow) {
    return NextResponse.json(
      { error: "Minimal satu bagian laporan harian wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const summary =
    completedToday || inProgress || planTomorrow || blockersText;
  const nowIso = new Date().toISOString();

  const { data: saved, error: upsertError } = await ctx.admin
    .from("daily_reports")
    .upsert(
      {
        agent_id: ctx.agent.id,
        author_user_id: ctx.operatorUserId,
        report_date: todayWita,
        summary,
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
    .maybeSingle();

  if (upsertError || !saved) {
    return NextResponse.json(
      { error: "Gagal menyimpan laporan harian agent." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      date: todayWita,
      report: normalizeDailyReportRow(
        saved as unknown as Parameters<typeof normalizeDailyReportRow>[0]
      ),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/reports" },
  handlePOST
);

/** GET /api/agent/reports?date=YYYY-MM-DD&limit= laporan milik agent sendiri. Scope reports:write. */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "reports:write");
  if (!auth.ok) return auth.response;
  const { ctx } = auth;
  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  if (date && !isValidIsoDate(date)) return NextResponse.json({ error: "Format tanggal tidak valid (YYYY-MM-DD)." }, { status: 400, headers: NO_STORE_HEADERS });
  const limitRaw = Number(url.searchParams.get("limit") ?? 30);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 30;
  let query = ctx.admin.from("daily_reports").select(DAILY_REPORT_SELECT).eq("agent_id", ctx.agent.id).order("report_date", { ascending: false }).limit(limit);
  if (date) query = query.eq("report_date", date);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Gagal membaca laporan." }, { status: 500, headers: NO_STORE_HEADERS });
  const reports = (data ?? []).map((row) => normalizeDailyReportRow(row as unknown as Parameters<typeof normalizeDailyReportRow>[0]));
  return NextResponse.json({ agent: ctx.agent, reports }, { headers: NO_STORE_HEADERS });
}
export const GET = withApiErrorLogging({ source: "agent_api", route: "/api/agent/reports" }, handleGET);
