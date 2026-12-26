import type { SupabaseClient } from "@supabase/supabase-js";
import type { LandingSignupInterest } from "@/types/database";

export type { LandingSignupInterest };

export interface LandingSignupView {
  id: string;
  name: string;
  whatsapp: string;
  agent_count: number;
  main_problem: string;
  interest: LandingSignupInterest;
  created_at: string;
}

export interface ValidatedLandingSignupInput {
  name: string;
  whatsapp: string;
  agent_count: number;
  main_problem: string;
  interest: LandingSignupInterest;
  consent: true;
}

export type LandingSignupFieldErrors = Partial<
  Record<
    "name" | "whatsapp" | "agent_count" | "main_problem" | "interest" | "consent",
    string
  >
>;

export const LANDING_SIGNUP_INTEREST_VALUES: ReadonlyArray<LandingSignupInterest> = [
  "coba_gratis",
  "dibantu_pasang",
  "kabari_versi_pro",
  "starter_pack",
];

const VALID_INTEREST_SET = new Set<string>(LANDING_SIGNUP_INTEREST_VALUES);

export const LANDING_SIGNUP_INTEREST_LABELS: Record<LandingSignupInterest, string> = {
  coba_gratis: "Coba gratis sendiri",
  dibantu_pasang: "Jasa Pasang",
  kabari_versi_pro: "Kabari saya soal Versi Pro",
  starter_pack: "Starter Pack",
};

export const LANDING_SIGNUP_RATE_LIMIT_MAX = 5;
export const LANDING_SIGNUP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

// S-01: batas global anti banjir spam (selain batas per IP di atas) dan
// batas ukuran body sebelum JSON di-parse.
export const LANDING_SIGNUP_GLOBAL_HOUR_MAX = 100;
export const LANDING_SIGNUP_GLOBAL_HOUR_WINDOW_MS = 60 * 60 * 1000;
export const LANDING_SIGNUP_GLOBAL_DAY_MAX = 500;
export const LANDING_SIGNUP_GLOBAL_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const LANDING_SIGNUP_MAX_BODY_BYTES = 8 * 1024;

const WHATSAPP_ALLOWED_RE = /^[0-9+\-\s]+$/;

export function isValidLandingInterest(value: unknown): value is LandingSignupInterest {
  return typeof value === "string" && VALID_INTEREST_SET.has(value);
}

export function getLandingInterestLabel(interest: string): string {
  if (isValidLandingInterest(interest)) {
    return LANDING_SIGNUP_INTEREST_LABELS[interest];
  }
  return interest;
}

export function validateLandingSignupPayload(raw: unknown):
  | { ok: true; data: ValidatedLandingSignupInput }
  | { ok: false; error: string; fieldErrors: LandingSignupFieldErrors } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "Format data pendaftaran tidak valid.",
      fieldErrors: {},
    };
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: LandingSignupFieldErrors = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 100) {
    fieldErrors.name = "Nama wajib diisi (1 sampai 100 karakter).";
  }

  const whatsapp = typeof body.whatsapp === "string" ? body.whatsapp.trim() : "";
  if (
    whatsapp.length < 6 ||
    whatsapp.length > 25 ||
    !WHATSAPP_ALLOWED_RE.test(whatsapp) ||
    !/\d/.test(whatsapp)
  ) {
    fieldErrors.whatsapp =
      "Nomor WhatsApp harus 6 sampai 25 karakter (hanya angka, spasi, +, atau -).";
  }

  let parsedAgentCount: number | null = null;
  if (typeof body.agent_count === "number") {
    parsedAgentCount = body.agent_count;
  } else if (
    typeof body.agent_count === "string" &&
    /^\d+$/.test(body.agent_count.trim())
  ) {
    parsedAgentCount = Number(body.agent_count.trim());
  }

  if (
    parsedAgentCount === null ||
    !Number.isInteger(parsedAgentCount) ||
    parsedAgentCount < 1 ||
    parsedAgentCount > 999
  ) {
    fieldErrors.agent_count = "Jumlah agent harus bilangan bulat antara 1 sampai 999.";
  }

  const mainProblem =
    typeof body.main_problem === "string" ? body.main_problem.trim() : "";
  if (mainProblem.length < 1 || mainProblem.length > 1000) {
    fieldErrors.main_problem =
      "Ceritakan masalah utamamu (1 sampai 1000 karakter).";
  }

  const interest = body.interest;
  if (!isValidLandingInterest(interest)) {
    fieldErrors.interest = "Pilih salah satu minat yang tersedia.";
  }

  const consent = body.consent === true;
  if (!consent) {
    fieldErrors.consent =
      "Centang persetujuan penggunaan data terlebih dahulu sebelum mengirim.";
  }

  const firstError =
    fieldErrors.name ??
    fieldErrors.whatsapp ??
    fieldErrors.agent_count ??
    fieldErrors.main_problem ??
    fieldErrors.interest ??
    fieldErrors.consent;

  if (
    firstError ||
    parsedAgentCount === null ||
    !isValidLandingInterest(interest) ||
    !consent
  ) {
    return {
      ok: false,
      error: firstError ?? "Periksa kembali isian formulir.",
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      name,
      whatsapp,
      agent_count: parsedAgentCount,
      main_problem: mainProblem,
      interest,
      consent: true,
    },
  };
}

/**
 * Mengambil alamat IP pengirim dari header standar Cloudflare Workers / reverse proxy.
 * Hasil mentah hanya dipakai sementara untuk di-hash SHA-256 dan tidak pernah disimpan.
 */
export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Hash IP untuk batas laju (S-01). Bila pepper server tersedia
 * (env LANDING_IP_PEPPER, dibaca pemanggil dari secret runtime dan tidak
 * pernah diekspos), dipakai HMAC-SHA-256 ber-pepper sehingga hash IPv4
 * tidak bisa di-reverse dari dump database. Bila pepper belum dipasang,
 * fallback SHA-256 dengan prefix domain: tetap tidak menyimpan IP mentah,
 * tetapi WAJIB memasang LANDING_IP_PEPPER agar perlindungan penuh.
 */
export async function hashLandingIp(
  ip: string,
  pepper?: string | null
): Promise<string> {
  const message = new TextEncoder().encode(`museos:landing-ip:v1:${ip}`);
  const secret = pepper?.trim();
  if (secret) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    return bytesToHex(await crypto.subtle.sign("HMAC", key, message));
  }
  return bytesToHex(await crypto.subtle.digest("SHA-256", message));
}

/** @deprecated Pakai hashLandingIp(ip, pepper). Dipertahankan untuk kompatibilitas. */
export async function hashIpSha256Hex(ip: string): Promise<string> {
  return hashLandingIp(ip);
}

/** S-01: hanya Content-Type application/json (parameter charset diizinkan). */
export function isJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return value.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/**
 * S-01: bila header Origin hadir, host-nya wajib sama dengan host tujuan.
 * Origin absen (klien non-browser) diizinkan; Origin tidak valid ditolak.
 */
export function isOriginAllowed(request: Request): boolean {
  const origin = request.headers.get("origin")?.trim();
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

/**
 * S-01: membaca body dengan batas byte keras sebelum parse JSON, supaya
 * body raksasa tidak sempat memenuhi memori Worker. Stream dihentikan
 * begitu batas terlampaui, bukan dibaca sampai habis dulu.
 */
export async function readRequestBodyLimited(
  request: Request,
  maxBytes: number = LANDING_SIGNUP_MAX_BODY_BYTES
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: true }> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  if (!request.body) {
    return { ok: true, text: "" };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

/**
 * Mengambil N pendaftar halaman depan terbaru memakai klien sesi Owner
 * (RLS policy public.is_owner() mengizinkan Owner membaca dan menolak selain Owner).
 */
export async function fetchRecentLandingSignups(
  supabase: SupabaseClient,
  limit = 20
): Promise<{ signups: LandingSignupView[]; error: string | null }> {
  const { data, error } = await supabase
    .from("landing_signups")
    .select("id, name, whatsapp, agent_count, main_problem, interest, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return { signups: [], error: error.message };
  }

  return {
    signups: (data ?? []) as LandingSignupView[],
    error: null,
  };
}

export function formatSignupTimestampWita(iso: string): string {
  try {
    const formatted = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
    return `${formatted} WITA`;
  } catch {
    return iso;
  }
}
