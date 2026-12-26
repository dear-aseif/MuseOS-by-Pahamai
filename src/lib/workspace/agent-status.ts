/**
 * Status agent yang jujur (keputusan Owner 15 Des 2026).
 *
 * Satu label saja untuk keadaan agentnya sendiri, dihitung dari sinyal
 * agent (pemakaian token API oleh doorbell dan aktivitas kanal), BUKAN
 * dari operator membuka web MuseOS. Kehadiran operator adalah hal lain
 * dan dilabeli terpisah sebagai "Operator membuka MuseOS".
 *
 * - working: ada aktivitas reading atau working yang masih segar.
 * - standby: sinyal agent segar (doorbell hidup), sedang tidak bekerja.
 * - disconnected: tidak ada sinyal agent segar, atau token tidak aktif.
 */

export type AgentDisplayStatus = "working" | "standby" | "disconnected";

/** Aktivitas reading/working dianggap segar selama 120 detik. */
export const AGENT_WORKING_FRESHNESS_MS = 120 * 1000;
/** Sinyal agent (doorbell polling) dianggap segar selama 5 menit. */
export const AGENT_STANDBY_FRESHNESS_MS = 5 * 60 * 1000;

export interface ComputeAgentDisplayStatusInput {
  /** Token API aktif diketahui ada. Bila token tidak diketahui (bukan
   * Owner), isi true supaya status tidak dihukum oleh data yang tidak
   * boleh dibaca pemanggil. */
  hasActiveToken: boolean;
  /** Sinyal agent terbaru: pemakaian token atau aktivitas kanal.
   * Kehadiran operator TIDAK boleh masuk ke sini. */
  latestAgentSignalAt: string | null;
  lastActivityState: "reading" | "working" | "idle" | null;
  lastActivityAt: string | null;
  now?: Date;
}

function ageMs(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  return nowMs - ts;
}

export function computeAgentDisplayStatus(
  input: ComputeAgentDisplayStatusInput
): AgentDisplayStatus {
  const nowMs = (input.now ?? new Date()).getTime();

  const activityAge = ageMs(input.lastActivityAt, nowMs);
  if (
    (input.lastActivityState === "reading" ||
      input.lastActivityState === "working") &&
    activityAge !== null &&
    activityAge <= AGENT_WORKING_FRESHNESS_MS
  ) {
    return "working";
  }

  if (!input.hasActiveToken) return "disconnected";

  const signalAge = ageMs(input.latestAgentSignalAt, nowMs);
  if (signalAge !== null && signalAge <= AGENT_STANDBY_FRESHNESS_MS) {
    return "standby";
  }

  return "disconnected";
}

export function agentDisplayStatusLabel(status: AgentDisplayStatus): string {
  switch (status) {
    case "working":
      return "Bekerja";
    case "standby":
      return "Siaga";
    case "disconnected":
      return "Tidak terhubung";
  }
}
