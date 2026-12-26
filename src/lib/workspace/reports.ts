import type { SupabaseClient } from "@supabase/supabase-js";
import {
  stripPlatformFromSelect,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export interface DailyReportAuthor {
  id: string;
  full_name: string;
  role: string;
}

export interface DailyReportItem {
  id: string;
  agent_id: string;
  author_user_id: string | null;
  report_date: string; // YYYY-MM-DD (WITA)
  completed_today: string;
  in_progress: string;
  blockers_text: string;
  plan_tomorrow: string;
  status: string;
  submitted_at: string | null;
  /** Waktu Owner menandai laporan ini sudah dibaca (null = belum dibaca). */
  owner_read_at: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | null;
  author: DailyReportAuthor | null;
}

interface RawDailyReportRow {
  id: string;
  agent_id: string;
  author_user_id: string | null;
  report_date: string;
  summary: string;
  completed_today: string;
  in_progress: string;
  blockers_text: string;
  plan_tomorrow: string;
  status: string;
  submitted_at: string | null;
  owner_read_at?: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
  author: DailyReportAuthor | DailyReportAuthor[] | null;
}

const DAILY_REPORT_SELECT = `
  id,
  agent_id,
  author_user_id,
  report_date,
  summary,
  completed_today,
  in_progress,
  blockers_text,
  plan_tomorrow,
  status,
  submitted_at,
  owner_read_at,
  created_at,
  updated_at,
  agent:agents!daily_reports_agent_id_fkey(id, slug, name, platform, brand_color),
  author:users!daily_reports_author_user_id_fkey(id, full_name, role)
`;

const DAILY_REPORT_SELECT_LEGACY = stripPlatformFromSelect(DAILY_REPORT_SELECT);

/**
 * Kolom ringkas untuk shell (tanpa teks panjang summary, completed_today,
 * in_progress, plan_tomorrow, dan tanpa join author). Hanya memuat metadata
 * agent, blockers_text, dan owner_read_at untuk menghitung indikator hambatan
 * hari ini yang belum dibaca Owner.
 */
const DAILY_REPORT_SHELL_SELECT = `
  id,
  agent_id,
  report_date,
  blockers_text,
  owner_read_at,
  agent:agents!daily_reports_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Mengembalikan tanggal hari ini (YYYY-MM-DD) dalam zona waktu Asia/Makassar (WITA).
 */
export function getTodayWitaDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function isValidIsoDate(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw);
}

export function formatIndonesianDate(isoDate: string): string {
  try {
    const date = new Date(`${isoDate}T12:00:00+08:00`);
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Makassar",
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function normalizeDailyReportRow(
  row: RawDailyReportRow
): DailyReportItem {
  return {
    id: row.id,
    agent_id: row.agent_id,
    author_user_id: row.author_user_id,
    report_date: row.report_date,
    completed_today: row.completed_today || row.summary || "",
    in_progress: row.in_progress || "",
    blockers_text: row.blockers_text || "",
    plan_tomorrow: row.plan_tomorrow || "",
    status: row.status,
    submitted_at: row.submitted_at,
    owner_read_at: row.owner_read_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    agent: pickSingle(row.agent),
    author: pickSingle(row.author),
  };
}

/**
 * Mengambil laporan harian untuk tanggal tertentu (untuk Owner: semua agent; untuk Operator: miliknya sendiri).
 */
export async function fetchDailyReportsByDate(
  supabase: SupabaseClient,
  reportDate: string
): Promise<{ reports: DailyReportItem[]; error: string | null }> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("daily_reports")
        .select(DAILY_REPORT_SELECT)
        .eq("report_date", reportDate)
        .order("updated_at", { ascending: false }),
    () =>
      supabase
        .from("daily_reports")
        .select(DAILY_REPORT_SELECT_LEGACY)
        .eq("report_date", reportDate)
        .order("updated_at", { ascending: false })
  );

  if (error) {
    return { reports: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawDailyReportRow[];
  return {
    reports: rows.map(normalizeDailyReportRow),
    error: null,
  };
}

/**
 * Mengambil riwayat laporan harian milik agent operator (maks. 30 hari terakhir).
 */
export async function fetchOperatorReportHistory(
  supabase: SupabaseClient,
  agentId: string
): Promise<{ reports: DailyReportItem[]; error: string | null }> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("daily_reports")
        .select(DAILY_REPORT_SELECT)
        .eq("agent_id", agentId)
        .order("report_date", { ascending: false })
        .limit(30),
    () =>
      supabase
        .from("daily_reports")
        .select(DAILY_REPORT_SELECT_LEGACY)
        .eq("agent_id", agentId)
        .order("report_date", { ascending: false })
        .limit(30)
  );

  if (error) {
    return { reports: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawDailyReportRow[];
  return {
    reports: rows.map(normalizeDailyReportRow),
    error: null,
  };
}

/**
 * Hambatan laporan dihitung di Butuh Perhatian hanya bila teksnya terisi
 * dan Owner belum menandai laporan tersebut sebagai sudah dibaca.
 */
export function isUnreadReportBlocker(report: {
  blockers_text?: string | null;
  owner_read_at?: string | null;
}): boolean {
  return (report.blockers_text ?? "").trim() !== "" && !report.owner_read_at;
}

export { DAILY_REPORT_SELECT, DAILY_REPORT_SHELL_SELECT };
