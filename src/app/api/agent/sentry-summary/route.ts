import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  buildSentryBriefingSummary,
  isSentryAlertCritical,
  normalizeSentryLevel,
  type SentryBriefingAlert,
  type SentryCriticalCategory,
} from "@/lib/server/sentry-webhook";

export const dynamic = "force-dynamic";

const OCCURRENCE_SCAN_CAP = 5000;

interface SentryAlertRow {
  id: string;
  title: string;
  level: string;
  critical_category: string | null;
  status: string;
  occurrence_count: number | string;
  last_seen_at: string;
  sentry_url: string | null;
}

/**
 * GET /api/agent/sentry-summary?hours=24
 * Ringkasan alert Sentry untuk Briefing Pagi 06.00 WITA di kanal umum.
 * Koordinator briefing (Elsa) memanggil endpoint ini sebelum menyusun
 * briefing, lalu menempel `summary_text` apa adanya ke pesan briefing.
 * Memerlukan scope inbox:read. Jendela bawaan 24 jam, maksimum 168 jam.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "inbox:read");
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const hoursParam = new URL(request.url).searchParams.get("hours");
  const parsedHours = hoursParam ? Number.parseInt(hoursParam, 10) : 24;
  const windowHours = Number.isFinite(parsedHours)
    ? Math.min(168, Math.max(1, parsedHours))
    : 24;

  const now = new Date();
  const since = new Date(now.getTime() - windowHours * 60 * 60 * 1000);
  const sinceIso = since.toISOString();
  const tenMinutesAgoMs = now.getTime() - 10 * 60 * 1000;

  const { data: alertRows, error: alertError } = await ctx.admin
    .from("sentry_alerts")
    .select(
      "id, title, level, critical_category, status, occurrence_count, last_seen_at, sentry_url"
    )
    .gte("last_seen_at", sinceIso)
    .order("last_seen_at", { ascending: false })
    .limit(50);

  if (alertError) {
    return NextResponse.json(
      {
        error:
          "Tabel sentry_alerts belum tersedia. Jalankan migrasi 20261219000300_sentry_alerts dulu.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const { data: occurrenceRows, error: occurrenceError } = await ctx.admin
    .from("sentry_alert_occurrences")
    .select("alert_id, occurred_at")
    .gte("occurred_at", sinceIso)
    .order("occurred_at", { ascending: false })
    .limit(OCCURRENCE_SCAN_CAP);

  if (occurrenceError) {
    return NextResponse.json(
      {
        error:
          "Tabel sentry_alert_occurrences belum tersedia. Jalankan migrasi 20261219000300_sentry_alerts dulu.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const occurrences = (occurrenceRows ?? []) as Array<{
    alert_id: string;
    occurred_at: string;
  }>;
  const windowCountByAlert = new Map<string, number>();
  const recentCountByAlert = new Map<string, number>();
  for (const occurrence of occurrences) {
    windowCountByAlert.set(
      occurrence.alert_id,
      (windowCountByAlert.get(occurrence.alert_id) ?? 0) + 1
    );
    if (new Date(occurrence.occurred_at).getTime() >= tenMinutesAgoMs) {
      recentCountByAlert.set(
        occurrence.alert_id,
        (recentCountByAlert.get(occurrence.alert_id) ?? 0) + 1
      );
    }
  }

  const alerts: SentryBriefingAlert[] = (
    (alertRows ?? []) as SentryAlertRow[]
  ).map((row) => {
    const criticalCategory = (row.critical_category ??
      null) as SentryCriticalCategory | null;
    return {
      title: row.title,
      level: row.level,
      criticalCategory,
      status: row.status,
      occurrenceCount: Number(row.occurrence_count),
      windowOccurrenceCount: windowCountByAlert.get(row.id) ?? 0,
      isCritical: isSentryAlertCritical(normalizeSentryLevel(row.level), {
        criticalCategory,
        recentCount10Min: recentCountByAlert.get(row.id) ?? 0,
      }),
      lastSeenAt: row.last_seen_at,
      sentryUrl: row.sentry_url,
    };
  });

  const totalOccurrences = occurrences.length;
  const summaryText = buildSentryBriefingSummary({
    windowHours,
    totalOccurrences,
    alerts,
  });

  return NextResponse.json(
    {
      window_hours: windowHours,
      since: sinceIso,
      generated_at: now.toISOString(),
      total_alerts: alerts.length,
      total_occurrences: totalOccurrences,
      occurrences_truncated: occurrences.length >= OCCURRENCE_SCAN_CAP,
      critical_open: alerts.filter(
        (alert) => alert.isCritical && alert.status !== "resolved"
      ).length,
      summary_text: summaryText,
      alerts: alerts.map((alert) => ({
        title: alert.title,
        level: alert.level,
        critical_category: alert.criticalCategory,
        status: alert.status,
        occurrence_count: alert.occurrenceCount,
        window_occurrence_count: alert.windowOccurrenceCount,
        is_critical: alert.isCritical,
        last_seen_at: alert.lastSeenAt,
        sentry_url: alert.sentryUrl,
      })),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/sentry-summary" },
  handleGET
);
