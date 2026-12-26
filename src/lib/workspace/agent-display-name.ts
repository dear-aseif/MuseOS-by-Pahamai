export const AGENT_PLATFORM_PRESETS = ["Muse", "Hermes", "OpenClaw"] as const;

export type AgentPlatformPreset = (typeof AGENT_PLATFORM_PRESETS)[number];

export type AgentPlatform = AgentPlatformPreset | (string & {});

export const AGENT_PLATFORM_MAX_LENGTH = 60;

export const AGENT_DISPLAY_SEPARATOR = "•";

export interface AgentIdentityInput {
  name?: string | null;
  slug?: string | null;
  platform?: string | null;
}

export interface AgentDisplayParts {
  /** Nama bersih agent tanpa awalan "Operator " dan tanpa akhiran platform/Agent redundant. */
  baseName: string;
  /** Platform dari kolom agents.platform bila ada; cadangan tebakan dari slug/nama. */
  platform: AgentPlatform;
  /** Label platform: "Agent <Platform>". */
  platformLabel: string;
  /** Tampilan lengkap: "<baseName> • Agent <Platform>". */
  fullName: string;
}

const EXISTING_PLATFORM_SUFFIX_RE =
  /\s*[•·]\s*(?:agent\s+[^•·]+|(?:muse|hermes|openclaw)\s+agent)\s*$/i;
const OPERATOR_PREFIX_RE = /^operator\s+(?=\S)/i;
const TRAILING_AGENT_WORD_RE = /\s+agent$/i;

const PRESET_CANONICAL_BY_LOWER = new Map<string, AgentPlatformPreset>(
  AGENT_PLATFORM_PRESETS.map((preset) => [preset.toLowerCase(), preset])
);

/**
 * Membersihkan masukan platform (trim, rapikan spasi, samakan kapitalisasi
 * preset standar seperti Muse, Hermes, OpenClaw). Mengembalikan null bila kosong.
 */
export function normalizeAgentPlatform(
  rawPlatform: string | null | undefined
): AgentPlatform | null {
  const cleaned = (rawPlatform ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const preset = PRESET_CANONICAL_BY_LOWER.get(cleaned.toLowerCase());
  return preset ?? cleaned;
}

/**
 * Membaca platform agent dari kolom data `platform` bila tersedia.
 * Tebakan dari slug atau nama hanya dipakai sebagai cadangan bila kolom
 * `platform` kosong (misalnya sebelum migrasi dijalankan Owner).
 */
export function getAgentPlatform(input: AgentIdentityInput): AgentPlatform {
  const explicit = normalizeAgentPlatform(input.platform);
  if (explicit) {
    return explicit;
  }
  const slug = (input.slug ?? "").toLowerCase();
  const name = (input.name ?? "").toLowerCase();
  if (slug.includes("hermes") || name.includes("hermes")) {
    return "Hermes";
  }
  return "Muse";
}

export function getAgentPlatformLabel(input: AgentIdentityInput): string {
  return `Agent ${getAgentPlatform(input)}`;
}

/**
 * Deteksi error PostgREST/Postgres saat kolom `platform` belum ada di DB
 * (sebelum migrasi dijalankan Owner), agar query bisa fallback aman.
 */
export function isMissingPlatformColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("platform") &&
    (msg.includes("does not exist") || msg.includes("could not find"))
  );
}

/**
 * Menghapus kolom `platform` dari string select PostgREST saat fallback ke
 * skema lama (sebelum migrasi kolom platform dijalankan).
 */
export function stripPlatformFromSelect(selectClause: string): string {
  return selectClause
    .replace(/,\s*platform\b/g, "")
    .replace(/\bplatform\s*,\s*/g, "");
}

/**
 * Menjalankan query dengan kolom `platform`, lalu fallback otomatis tanpa
 * kolom `platform` bila database belum menjalankan migrasi.
 */
export async function withPlatformColumnFallback<
  TPrimary extends {
    error?: { code?: string | null; message?: string | null } | null;
  },
  TFallback extends {
    error?: { code?: string | null; message?: string | null } | null;
  } = TPrimary,
>(
  runWithPlatform: () => PromiseLike<TPrimary>,
  runWithoutPlatform: () => PromiseLike<TFallback>
): Promise<TPrimary> {
  const primary = await runWithPlatform();
  if (isMissingPlatformColumnError(primary.error)) {
    return (await runWithoutPlatform()) as unknown as TPrimary;
  }
  return primary;
}

/**
 * Membersihkan nama dasar agent:
 * - Memangkas spasi berlebih
 * - Menghapus awalan "Operator " bila berasal dari users.full_name akun operator
 * - Menghapus akhiran format lama/baru ("• Agent Muse", "· Muse Agent", dll.) agar idempoten
 * - Menghapus akhiran " Agent" bila nama tersimpan seperti "Hermes Agent" agar tidak dobel
 */
export function cleanAgentBaseName(rawName: string | null | undefined): string {
  let cleaned = (rawName ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "Agent";

  cleaned = cleaned.replace(OPERATOR_PREFIX_RE, "").trim();

  // Lepas akhiran platform berulang bila input sudah pernah diformat.
  let previous = "";
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = cleaned.replace(EXISTING_PLATFORM_SUFFIX_RE, "").trim();
  }

  // "Hermes Agent" -> "Hermes", tetapi "Agent" saja tetap "Agent".
  if (TRAILING_AGENT_WORD_RE.test(cleaned)) {
    const withoutAgent = cleaned.replace(TRAILING_AGENT_WORD_RE, "").trim();
    if (withoutAgent.length > 0) {
      cleaned = withoutAgent;
    }
  }

  return cleaned || "Agent";
}

/**
 * Memecah nama tampilan agent menjadi bagian nama dasar dan label platform
 * untuk kebutuhan komponen yang menata bagian platform lebih redup & regular.
 */
export function getAgentDisplayParts(
  input: AgentIdentityInput
): AgentDisplayParts {
  const platform = getAgentPlatform(input);
  const platformLabel = `Agent ${platform}`;
  const baseName = cleanAgentBaseName(input.name);
  return {
    baseName,
    platform,
    platformLabel,
    fullName: `${baseName} ${AGENT_DISPLAY_SEPARATOR} ${platformLabel}`,
  };
}

/**
 * Memformat nama tampilan agent menjadi "Nama • Agent <Platform>".
 * Contoh:
 * - { name: "Sam", slug: "sam" } -> "Sam • Agent Muse"
 * - { name: "Hermes Agent", slug: "hermes-agent" } -> "Hermes • Agent Hermes"
 * - { name: "Leo", slug: "hermes-agent" } -> "Leo • Agent Hermes"
 */
export function formatAgentDisplayName(input: AgentIdentityInput): string {
  return getAgentDisplayParts(input).fullName;
}

/**
 * Memformat nama pelaku (pengirim pesan, penulis komentar, pengunggah file,
 * pemohon persetujuan, pembuat acara, dll.) agar akun Owner tetap tampil nama
 * aslinya sementara agent / akun operator ("Operator <Nama>") selalu tampil
 * dalam format "Nama • Agent <Platform>".
 */
export function formatActorDisplayName(params: {
  agent?: AgentIdentityInput | null;
  user?: { full_name?: string | null; role?: string | null } | null;
  fallback?: string;
}): string {
  const fallback = params.fallback ?? "Pengguna";
  const userRole = params.user?.role ?? null;
  const userName = (params.user?.full_name ?? "").replace(/\s+/g, " ").trim();

  if (userRole === "owner") {
    return userName || fallback;
  }

  if (params.agent && (params.agent.name?.trim() || params.agent.slug?.trim())) {
    return formatAgentDisplayName(params.agent);
  }

  if (userRole === "operator" || (userName && OPERATOR_PREFIX_RE.test(userName))) {
    if (!userName) return fallback;
    return formatAgentDisplayName({ name: userName });
  }

  return userName || fallback;
}

/**
 * Memformat label percakapan DM antar agent (dua atau lebih agent).
 */
export function formatAgentDmLabel(
  participants: ReadonlyArray<AgentIdentityInput>,
  fallback: string
): string {
  if (participants.length === 0) return fallback;
  return participants.map((participant) => formatAgentDisplayName(participant)).join(" & ");
}
