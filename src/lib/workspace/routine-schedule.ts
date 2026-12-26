// Logika murni jadwal rutinitas (Fase B): pola harian/mingguan/bulanan,
// cakupan penanggung jawab, dan jam tenggat WITA. Tanpa impor alias supaya
// bisa diuji unit langsung dengan node --test.

export type RecurrenceType = "daily" | "weekly" | "monthly";
export type AssigneeScope = "specific" | "all";
export type RoutineKind = "pesan" | "tugas";
export type RoutineRunStatus = "terkirim" | "gagal" | "menunggu";
export type RoutineRunDisplayStatus =
  | "terkirim"
  | "gagal"
  | "menunggu"
  | "tidak_terkirim";

export const ROUTINE_RUN_OVERDUE_MS = 2 * 60 * 60 * 1000;

export function normalizeRecurrenceType(raw: unknown): RecurrenceType {
  if (raw === "daily" || raw === "monthly") return raw;
  return "weekly";
}

export function normalizeAssigneeScope(raw: unknown): AssigneeScope {
  return raw === "all" ? "all" : "specific";
}

export function normalizeRoutineKind(raw: unknown): RoutineKind {
  return raw === "pesan" ? "pesan" : "tugas";
}

export function normalizeRoutineRunStatus(raw: unknown): RoutineRunStatus {
  if (raw === "terkirim" || raw === "gagal") return raw;
  return "menunggu";
}

/**
 * Validasi slug kanal tujuan opsional (kosong -> null).
 * Format mengikuti slug kanal MuseOS (huruf kecil, angka, tanda hubung).
 */
export function validateOutputChannelSlug(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string") {
    return { value: null, error: "Slug kanal tujuan tidak valid." };
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return { value: null, error: null };
  }
  if (trimmed.length > 100 || !/^[a-z0-9][a-z0-9-_]*$/.test(trimmed)) {
    return { value: null, error: "Format slug kanal tujuan tidak valid." };
  }
  return { value: trimmed, error: null };
}

/**
 * Menentukan status tampilan riwayat hasil rutinitas saat render (tanpa cron).
 * Baris "menunggu" yang lewat 2 jam dari scheduled_for tampil "tidak_terkirim".
 */
export function resolveRoutineRunDisplayStatus(
  status: RoutineRunStatus,
  scheduledForIso: string,
  nowMs: number = Date.now()
): RoutineRunDisplayStatus {
  if (status === "terkirim") return "terkirim";
  if (status === "gagal") return "gagal";
  const scheduledMs = Date.parse(scheduledForIso);
  if (!Number.isNaN(scheduledMs) && nowMs - scheduledMs > ROUTINE_RUN_OVERDUE_MS) {
    return "tidak_terkirim";
  }
  return "menunggu";
}

/** URL tujuan klik baris riwayat hasil di panel detail rutinitas. */
export function buildRoutineRunHref(
  channelSlug: string | null | undefined,
  messageId: string | null | undefined
): string | null {
  const slug = typeof channelSlug === "string" ? channelSlug.trim() : "";
  if (!slug) return null;
  const base = `/channels/${encodeURIComponent(slug)}`;
  const msg = typeof messageId === "string" ? messageId.trim() : "";
  return msg ? `${base}#msg-${encodeURIComponent(msg)}` : base;
}

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

function toYmd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Memajukan tanggal jadwal satu periode. Harian +1, Mingguan +7, Bulanan bulan berikutnya. */
export function advanceOccurrenceDate(
  currentYmd: string,
  recurrenceType: RecurrenceType,
  dayOfMonth: number | null
): string {
  const { y, m, d } = parseYmd(currentYmd);
  if (recurrenceType === "monthly") {
    const nextMonth = m === 12 ? 1 : m + 1;
    const nextYear = m === 12 ? y + 1 : y;
    const targetDay = Math.min(Math.max(dayOfMonth ?? d, 1), 28);
    return toYmd(nextYear, nextMonth, targetDay);
  }
  const step = recurrenceType === "daily" ? 1 : 7;
  const dt = new Date(Date.UTC(y, m - 1, d + step));
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Menentukan agent penerima tugas satu periode.
 * - scope "all": semua anggota proyek saat tugas dilahirkan.
 * - scope "specific": agent_ids terpilih yang masih anggota proyek;
 *   jatuh balik ke agent jangkar (agent_id lama) bila daftar kosong.
 * Hasil unik, urutan stabil mengikuti daftar anggota proyek.
 */
export function resolveAssigneeIds(input: {
  scope: AssigneeScope;
  agentIds: string[] | null | undefined;
  anchorAgentId: string;
  memberAgentIds: string[];
}): string[] {
  const members = [...new Set(input.memberAgentIds.filter(Boolean))];
  if (input.scope === "all") {
    return members.length > 0 ? members : [input.anchorAgentId];
  }
  const chosen = new Set((input.agentIds ?? []).filter(Boolean));
  const resolved = members.filter((id) => chosen.has(id));
  if (resolved.length > 0) return resolved;
  if (chosen.size > 0 && members.length === 0) return [...chosen];
  return [input.anchorAgentId];
}

/** Jam tenggat "HH:MM" (WITA) atau null. */
export function validateDueTime(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string" || !/^\d{2}:\d{2}(:\d{2})?$/.test(raw.trim())) {
    return { value: null, error: "Format jam harus HH:MM." };
  }
  const [hh, mm] = raw.trim().split(":").map(Number);
  if (hh > 23 || mm > 59) {
    return { value: null, error: "Jam tidak valid." };
  }
  return {
    value: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    error: null,
  };
}

/** Tenggat ISO untuk tanggal periode + jam WITA (UTC+8). Tanpa jam: akhir hari WITA. */
export function dueAtForOccurrence(
  occurrenceYmd: string,
  dueTime: string | null
): string {
  const time = dueTime ?? "23:59";
  return new Date(`${occurrenceYmd}T${time}:00+08:00`).toISOString();
}
