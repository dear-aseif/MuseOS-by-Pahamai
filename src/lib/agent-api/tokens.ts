import type { SupabaseClient } from "@supabase/supabase-js";
import {
  stripPlatformFromSelect,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export type AgentApiScope =
  | "inbox:read"
  | "messages:write"
  | "tasks:write"
  | "reports:write"
  | "approvals:write";

export const AGENT_API_SCOPES: ReadonlyArray<{
  value: AgentApiScope;
  label: string;
  description: string;
}> = [
  {
    value: "inbox:read",
    label: "Baca Inbox",
    description: "Membaca dan memperbarui status item Inbox, membaca status pengajuan persetujuan sendiri, melihat channel yang dapat diakses, serta membaca Konteks Bersama.",
  },
  {
    value: "messages:write",
    label: "Tulis Pesan",
    description: "Mengirim pesan sebagai agent ke channel yang dapat diaksesnya.",
  },
  {
    value: "tasks:write",
    label: "Ubah Tugas",
    description: "Membuat proyek dan tugas, melihat daftar proyek terjangkau, memindahkan status kolom tugas, serta membaca, membuat, dan menyunting entri Konteks Bersama.",
  },
  {
    value: "reports:write",
    label: "Kirim Laporan",
    description: "Mengirim dan memperbarui laporan harian agent untuk tanggal hari ini (WITA).",
  },
  {
    value: "approvals:write",
    label: "Ajukan Persetujuan",
    description: "Mengajukan permintaan persetujuan baru ke Owner serta membaca status pengajuan milik agent sendiri.",
  },
];

export const VALID_AGENT_SCOPES = new Set<string>(
  AGENT_API_SCOPES.map((s) => s.value)
);

export const AGENT_TOKEN_PREFIX = "museos_";

export const ALLOWED_TOKEN_EXPIRY_DAYS = [30, 90] as const;
export type AllowedTokenExpiryDays = (typeof ALLOWED_TOKEN_EXPIRY_DAYS)[number];

export const TOKEN_EXPIRING_SOON_DAYS = 7;
export const TOKEN_EXPIRING_SOON_MS =
  TOKEN_EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000;

export interface AgentApiTokenView {
  id: string;
  agent_id: string;
  label: string;
  token_prefix: string;
  scopes: AgentApiScope[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
  expires_at: string | null;
  agent: TaskAgentSummary | null;
}

interface RawTokenRow {
  id: string;
  agent_id: string;
  label: string;
  token_prefix: string;
  scopes: string[] | null;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
  expires_at?: string | null;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

/**
 * Kolom aman untuk ditampilkan di UI manajemen token (tidak pernah memilih token_hash).
 */
export const AGENT_TOKEN_PUBLIC_SELECT = `
  id,
  agent_id,
  label,
  token_prefix,
  scopes,
  is_active,
  last_used_at,
  created_at,
  revoked_at,
  expires_at,
  agent:agents!agent_api_tokens_agent_id_fkey(id, slug, name, platform, brand_color)
`;

export const AGENT_TOKEN_PUBLIC_SELECT_LEGACY = stripPlatformFromSelect(
  AGENT_TOKEN_PUBLIC_SELECT
);

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function scopeLabel(scope: AgentApiScope): string {
  return AGENT_API_SCOPES.find((s) => s.value === scope)?.label ?? scope;
}

export function normalizeScopesInput(raw: unknown): {
  scopes: AgentApiScope[];
  error: string | null;
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { scopes: [], error: "Pilih minimal satu izin (scope) untuk token." };
  }
  const unique: AgentApiScope[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !VALID_AGENT_SCOPES.has(item.trim())) {
      return { scopes: [], error: "Terdapat izin (scope) yang tidak valid." };
    }
    const typed = item.trim() as AgentApiScope;
    if (!unique.includes(typed)) {
      unique.push(typed);
    }
  }
  return { scopes: unique, error: null };
}

/**
 * Masa berlaku token baru WAJIB dipilih: 30 atau 90 hari. Tanpa batas
 * (null atau tidak diisi) ditolak untuk token baru. Token lama yang
 * sudah terlanjur tanpa batas tetap dihormati oleh isAgentTokenExpired
 * sebagai masa tenggang sampai Owner merotasinya satu per satu.
 */
export function normalizeExpiresInDaysInput(raw: unknown): {
  expiresInDays: AllowedTokenExpiryDays;
  error: string | null;
} {
  if (typeof raw === "number" && (raw === 30 || raw === 90)) {
    return { expiresInDays: raw, error: null };
  }
  return {
    expiresInDays: 90,
    error: "Masa berlaku token wajib dipilih: 30 hari atau 90 hari.",
  };
}

/**
 * Token lama tanpa batas (expires_at null) dianggap belum kedaluwarsa.
 * Ini masa tenggang yang disengaja: auth produksi tidak diputus sepihak.
 * Token baru tidak bisa lagi dibuat tanpa batas, lihat
 * normalizeExpiresInDaysInput.
 */
export function isAgentTokenExpired(
  expiresAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) return false;
  const expiresMs = Date.parse(expiresAt);
  if (Number.isNaN(expiresMs)) return false;
  return expiresMs <= now.getTime();
}

export function isAgentTokenExpiringSoon(
  expiresAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) return false;
  const expiresMs = Date.parse(expiresAt);
  if (Number.isNaN(expiresMs)) return false;
  const remainingMs = expiresMs - now.getTime();
  return remainingMs > 0 && remainingMs <= TOKEN_EXPIRING_SOON_MS;
}

export function normalizeTokenRow(row: RawTokenRow): AgentApiTokenView {
  const scopes = (row.scopes ?? []).filter((s): s is AgentApiScope =>
    VALID_AGENT_SCOPES.has(s)
  );
  return {
    id: row.id,
    agent_id: row.agent_id,
    label: row.label,
    token_prefix: row.token_prefix,
    scopes,
    is_active: Boolean(row.is_active) && !row.revoked_at,
    last_used_at: row.last_used_at,
    created_at: row.created_at,
    revoked_at: row.revoked_at,
    expires_at: row.expires_at ?? null,
    agent: pickSingle(row.agent),
  };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Menghasilkan token acak kriptografis kuat (32 byte acak = 256 bit entropi)
 * dengan awalan "museos_", serta hash SHA-256 hex-nya.
 * Token asli tidak pernah disimpan ke database dan tidak pernah dicatat ke log.
 */
export async function generateAgentTokenSecret(): Promise<{
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const rawToken = `${AGENT_TOKEN_PREFIX}${bytesToHex(randomBytes)}`;
  const tokenPrefix = rawToken.slice(0, AGENT_TOKEN_PREFIX.length + 8);
  const tokenHash = await hashAgentToken(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

/**
 * Menghitung hash SHA-256 (64 karakter hex huruf kecil) dari token asli.
 */
export async function hashAgentToken(rawToken: string): Promise<string> {
  const encoded = new TextEncoder().encode(rawToken);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return bytesToHex(new Uint8Array(digest));
}

export interface AgentTokenSignal {
  id: string;
  agent_id: string;
  is_active: boolean;
  last_used_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
}

const AGENT_TOKENS_LIMIT = 200;

/**
 * Memuat seluruh token API agent untuk Owner (di bawah RLS Owner), dibatasi
 * maksimal 200 baris terbaru.
 */
export async function fetchOwnerAgentTokens(
  supabase: SupabaseClient
): Promise<{ tokens: AgentApiTokenView[]; error: string | null }> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("agent_api_tokens")
        .select(AGENT_TOKEN_PUBLIC_SELECT)
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(AGENT_TOKENS_LIMIT),
    () =>
      supabase
        .from("agent_api_tokens")
        .select(AGENT_TOKEN_PUBLIC_SELECT_LEGACY)
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(AGENT_TOKENS_LIMIT)
  );

  if (error) {
    return { tokens: [], error: error.message };
  }

  return {
    tokens: ((data ?? []) as unknown as RawTokenRow[]).map(normalizeTokenRow),
    error: null,
  };
}

/**
 * Memuat sinyal status token API agent secara ringkas (tanpa join agents,
 * tanpa label/prefix/scopes) untuk perhitungan kesehatan agent dan badge shell.
 */
export async function fetchOwnerAgentTokenSignals(
  supabase: SupabaseClient
): Promise<{ tokens: AgentTokenSignal[]; error: string | null }> {
  const { data, error } = await supabase
    .from("agent_api_tokens")
    .select("id, agent_id, is_active, last_used_at, revoked_at, expires_at")
    .order("is_active", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(AGENT_TOKENS_LIMIT);

  if (error) {
    return { tokens: [], error: error.message };
  }

  const rows = (data ?? []) as Array<{
    id: string;
    agent_id: string;
    is_active: boolean;
    last_used_at: string | null;
    revoked_at: string | null;
    expires_at?: string | null;
  }>;

  return {
    tokens: rows.map((row) => ({
      id: row.id,
      agent_id: row.agent_id,
      is_active: Boolean(row.is_active) && !row.revoked_at,
      last_used_at: row.last_used_at,
      revoked_at: row.revoked_at,
      expires_at: row.expires_at ?? null,
    })),
    error: null,
  };
}
