// Helper murni pilot satpam, tanpa impor, supaya bisa dites unit.
export const SATPAM_MODEL = "@cf/zai-org/glm-4.7-flash";
export const BUDGET_TOTAL_NEURONS = 90909; // $1 pada $0,011 per 1.000 Neurons
export const DAILY_LIMIT_NEURONS = 2000;
export const RESERVE_NEURONS = 12; // estimasi satu label, dikoreksi sesudah panggilan
export const MODEL_TIMEOUT_MS = 15000;

export const TARGET_AGENTS = [
  "elsa",
  "sam",
  "deva",
  "lulu",
  "hermes",
  "owner",
  "tidak_ada",
] as const;
export const URGENCIES = ["mendesak", "biasa", "sepele"] as const;

export interface SatpamLabel {
  target_agent: (typeof TARGET_AGENTS)[number];
  urgency: (typeof URGENCIES)[number];
  needs_wake: boolean;
  reason: string;
}

export interface SatpamEvent {
  eventType: string;
  eventId?: string | null;
  channelSlug?: string | null;
  senderLabel?: string | null;
  content: string;
}

// Estimasi Neurons dari token: tarif katalog $0,0605 input dan $0,40 output
// per 1M token, konversi $0,011 per 1.000 Neurons.
export function estimateNeurons(
  promptTokens: number,
  completionTokens: number
): number {
  const usd =
    (promptTokens * 0.0605 + completionTokens * 0.4) / 1_000_000;
  return Math.max(1, Math.ceil((usd / 0.011) * 1000));
}

export function parseSatpamLabel(raw: unknown): SatpamLabel | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      value = JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  const target = obj.target_agent;
  const urgency = obj.urgency;
  if (
    typeof target !== "string" ||
    !(TARGET_AGENTS as readonly string[]).includes(target)
  ) {
    return null;
  }
  if (
    typeof urgency !== "string" ||
    !(URGENCIES as readonly string[]).includes(urgency)
  ) {
    return null;
  }
  if (typeof obj.needs_wake !== "boolean") return null;
  const reason =
    typeof obj.reason === "string" ? obj.reason.slice(0, 240) : "";
  return {
    target_agent: target as SatpamLabel["target_agent"],
    urgency: urgency as SatpamLabel["urgency"],
    needs_wake: obj.needs_wake,
    reason,
  };
}

// Ambang dedupe ronda berdasarkan umur item belum dibaca.
export function rondaThreshold(ageMinutes: number): 3 | 15 | 60 | null {
  if (ageMinutes >= 60) return 60;
  if (ageMinutes >= 15) return 15;
  if (ageMinutes >= 3) return 3;
  return null;
}

