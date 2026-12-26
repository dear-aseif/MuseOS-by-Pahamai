/**
 * Verifikasi Cloudflare Turnstile untuk formulir publik (poin 1 gerbang
 * keamanan 16 Des 2026).
 *
 * Aturan main yang disengaja:
 * - Bila secret TURNSTILE_SECRET_KEY terpasang, verifikasi WAJIB lolos.
 *   Token kosong, token ditolak Cloudflare, jaringan gagal, atau respons
 *   tidak terbaca semuanya gagal tertutup (fail closed), kiriman ditolak.
 * - Bila secret belum terpasang, Turnstile dianggap belum diaktifkan dan
 *   formulir berjalan dengan perlindungan yang sudah ada (honeypot, batas
 *   laju per IP dan global, wajib JSON, Origin se-host). Keadaan ini harus
 *   dinyatakan jujur di laporan, bukan diklaim sudah terlindungi Turnstile.
 * - Token dan secret tidak pernah dicatat atau dikembalikan ke klien.
 */

export const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048;
const TURNSTILE_VERIFY_TIMEOUT_MS = 5000;

export type TurnstileVerifyResult =
  | { configured: false; ok: true }
  | { configured: true; ok: true }
  | { configured: true; ok: false; reason: string };

/** Ambil token Turnstile dari payload JSON; null bila tidak valid. */
export function extractTurnstileToken(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = (raw as Record<string, unknown>).turnstile_token;
  if (typeof value !== "string") return null;
  const token = value.trim();
  if (!token || token.length > TURNSTILE_TOKEN_MAX_LENGTH) return null;
  return token;
}

export async function verifyTurnstileToken(options: {
  secret: string | null;
  token: string | null;
  remoteIp?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  const secret = options.secret?.trim();
  if (!secret) return { configured: false, ok: true };
  if (!options.token) {
    return { configured: true, ok: false, reason: "token_kosong" };
  }

  const body = new URLSearchParams({
    secret,
    response: options.token,
  });
  const remoteIp = options.remoteIp?.trim();
  if (remoteIp && remoteIp !== "unknown") body.set("remoteip", remoteIp);

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(TURNSTILE_VERIFY_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { configured: true, ok: false, reason: `http_${res.status}` };
    }
    const data = (await res.json().catch(() => null)) as {
      success?: unknown;
    } | null;
    if (data?.success === true) return { configured: true, ok: true };
    return { configured: true, ok: false, reason: "ditolak" };
  } catch {
    // Jaringan gagal atau timeout: gagal tertutup, jangan loloskan kiriman.
    return { configured: true, ok: false, reason: "jaringan" };
  }
}
