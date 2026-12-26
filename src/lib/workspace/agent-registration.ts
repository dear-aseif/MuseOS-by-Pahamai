import {
  AGENT_PLATFORM_MAX_LENGTH,
  normalizeAgentPlatform,
} from "@/lib/workspace/agent-display-name";

export const AGENT_SLUG_PATTERN = /^[a-z0-9_-]+$/;
export const AGENT_BRAND_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
export const AGENT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AGENT_NAME_MAX_LENGTH = 80;
export const AGENT_SLUG_MAX_LENGTH = 60;
export const AGENT_DIVISION_MAX_LENGTH = 120;
export const AGENT_DESCRIPTION_MAX_LENGTH = 1000;
export const AGENT_EMAIL_MAX_LENGTH = 254;
export const AGENT_OPERATOR_EMAIL_DOMAIN = "museos.local";

export function buildDefaultOperatorEmail(slug: string): string {
  const clean = slug.trim().toLowerCase();
  return clean ? `${clean}@${AGENT_OPERATOR_EMAIL_DOMAIN}` : "";
}

export function buildCandidateOperatorEmails(
  slug: string,
  maxCandidates = 20
): string[] {
  const clean = slug.trim().toLowerCase();
  if (!clean) return [];
  const list = [`${clean}@${AGENT_OPERATOR_EMAIL_DOMAIN}`];
  for (let i = 2; i <= maxCandidates; i += 1) {
    list.push(`${clean}-${i}@${AGENT_OPERATOR_EMAIL_DOMAIN}`);
  }
  return list;
}

export interface BrandColorPreset {
  hex: string;
  label: string;
}

export const AGENT_BRAND_COLOR_PRESETS: ReadonlyArray<BrandColorPreset> = [
  { hex: "#2563EB", label: "Biru" },
  { hex: "#7C3AED", label: "Ungu" },
  { hex: "#E11D48", label: "Merah Mawar" },
  { hex: "#059669", label: "Hijau Zamrud" },
  { hex: "#D97706", label: "Kuning Amber" },
  { hex: "#0891B2", label: "Biru Toska" },
  { hex: "#4F46E5", label: "Indigo" },
  { hex: "#0F766E", label: "Hijau Teal" },
];

export interface RegisterAgentInput {
  name: string;
  slug: string;
  platform: string;
  division: string;
  description: string;
  brand_color: string;
  operator_email: string;
  auto_resolve_email: boolean;
}

export type RegisterAgentValidationResult =
  | { ok: true; data: RegisterAgentInput }
  | { ok: false; error: string };

export type RenameAgentValidationResult =
  | { ok: true; name: string }
  | { ok: false; error: string };

/**
 * Memvalidasi masukan ganti nama tampilan agent (tidak kosong, spasi dirapikan,
 * panjang maksimal AGENT_NAME_MAX_LENGTH).
 */
export function validateRenameAgentInput(
  raw: unknown
): RenameAgentValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Format permintaan tidak valid." };
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.name !== "string") {
    return { ok: false, error: "Nama baru wajib diisi." };
  }
  const cleaned = body.name.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { ok: false, error: "Nama baru wajib diisi." };
  }
  if (cleaned.length > AGENT_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Nama agent maksimal ${AGENT_NAME_MAX_LENGTH} karakter.`,
    };
  }
  return { ok: true, name: cleaned };
}

/**
 * Mengubah nama agent menjadi usulan slug yang sesuai pola skema (^[a-z0-9_-]+$).
 */
export function slugifyAgentName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, AGENT_SLUG_MAX_LENGTH);
}

/**
 * Memvalidasi masukan pendaftaran agent baru di sisi server maupun klien.
 */
export function validateRegisterAgentInput(
  raw: unknown
): RegisterAgentValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Format permintaan tidak valid." };
  }

  const body = raw as Record<string, unknown>;

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return { ok: false, error: "Nama agent wajib diisi." };
  }
  if (name.length > AGENT_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Nama agent maksimal ${AGENT_NAME_MAX_LENGTH} karakter.`,
    };
  }

  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  if (!slug) {
    return { ok: false, error: "Slug agent wajib diisi." };
  }
  if (slug.length > AGENT_SLUG_MAX_LENGTH) {
    return {
      ok: false,
      error: `Slug agent maksimal ${AGENT_SLUG_MAX_LENGTH} karakter.`,
    };
  }
  if (!AGENT_SLUG_PATTERN.test(slug)) {
    return {
      ok: false,
      error:
        "Slug hanya boleh berisi huruf kecil (a-z), angka (0-9), tanda hubung (-), atau garis bawah (_).",
    };
  }

  let platform = "Muse";
  if (body.platform !== undefined && body.platform !== null) {
    if (typeof body.platform !== "string") {
      return { ok: false, error: "Format platform agent tidak valid." };
    }
    const normalizedPlatform = normalizeAgentPlatform(body.platform);
    if (!normalizedPlatform) {
      return { ok: false, error: "Platform agent wajib diisi." };
    }
    if (normalizedPlatform.length > AGENT_PLATFORM_MAX_LENGTH) {
      return {
        ok: false,
        error: `Platform agent maksimal ${AGENT_PLATFORM_MAX_LENGTH} karakter.`,
      };
    }
    platform = normalizedPlatform;
  }

  const division =
    typeof body.division === "string" ? body.division.trim() : "";
  if (!division) {
    return { ok: false, error: "Divisi agent wajib diisi." };
  }
  if (division.length > AGENT_DIVISION_MAX_LENGTH) {
    return {
      ok: false,
      error: `Divisi agent maksimal ${AGENT_DIVISION_MAX_LENGTH} karakter.`,
    };
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length > AGENT_DESCRIPTION_MAX_LENGTH) {
    return {
      ok: false,
      error: `Deskripsi agent maksimal ${AGENT_DESCRIPTION_MAX_LENGTH} karakter.`,
    };
  }

  const rawColor =
    typeof body.brand_color === "string" ? body.brand_color.trim() : "";
  if (!rawColor) {
    return { ok: false, error: "Warna merek wajib diisi." };
  }
  if (!AGENT_BRAND_COLOR_PATTERN.test(rawColor)) {
    return {
      ok: false,
      error: "Warna merek harus memakai format hex #RRGGBB (contoh: #2563EB).",
    };
  }
  const brandColor = rawColor.toUpperCase();

  const rawOperatorEmail =
    typeof body.operator_email === "string"
      ? body.operator_email.trim().toLowerCase()
      : "";
  const autoResolveEmail =
    body.auto_resolve_email === true || rawOperatorEmail.length === 0;
  const operatorEmail = rawOperatorEmail || buildDefaultOperatorEmail(slug);

  if (!operatorEmail) {
    return { ok: false, error: "Email operator wajib diisi." };
  }
  if (
    operatorEmail.length > AGENT_EMAIL_MAX_LENGTH ||
    !AGENT_EMAIL_PATTERN.test(operatorEmail)
  ) {
    return { ok: false, error: "Format email operator tidak valid." };
  }

  return {
    ok: true,
    data: {
      name,
      slug,
      platform,
      division,
      description,
      brand_color: brandColor,
      operator_email: operatorEmail,
      auto_resolve_email: autoResolveEmail,
    },
  };
}

const UPPER_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER_CHARS = "abcdefghijkmnopqrstuvwxyz";
const DIGIT_CHARS = "23456789";
const SYMBOL_CHARS = "!@#$%^&*";
const ALL_PASSWORD_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

function secureRandomIndex(maxExclusive: number): number {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % maxExclusive;
    }
  }
}

/**
 * Menghasilkan kata sandi sementara acak yang kuat menggunakan Web Crypto API
 * (berjalan di Node.js maupun Cloudflare Workers).
 */
export function generateTemporaryPassword(length = 20): string {
  const targetLength = Math.max(16, length);
  const chars: string[] = [
    UPPER_CHARS[secureRandomIndex(UPPER_CHARS.length)],
    UPPER_CHARS[secureRandomIndex(UPPER_CHARS.length)],
    LOWER_CHARS[secureRandomIndex(LOWER_CHARS.length)],
    LOWER_CHARS[secureRandomIndex(LOWER_CHARS.length)],
    DIGIT_CHARS[secureRandomIndex(DIGIT_CHARS.length)],
    DIGIT_CHARS[secureRandomIndex(DIGIT_CHARS.length)],
    SYMBOL_CHARS[secureRandomIndex(SYMBOL_CHARS.length)],
    SYMBOL_CHARS[secureRandomIndex(SYMBOL_CHARS.length)],
  ];

  while (chars.length < targetLength) {
    chars.push(ALL_PASSWORD_CHARS[secureRandomIndex(ALL_PASSWORD_CHARS.length)]);
  }

  // Acak urutan Fisher-Yates dengan sumber acak kriptografis
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join("");
}
