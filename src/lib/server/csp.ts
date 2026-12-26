// Content-Security-Policy MuseOS.
//
// CSP aplikasi dibangun per-request di middleware dengan nonce acak, supaya
// script/style inline bawaan Next.js (flight data, tema awal) tetap jalan
// tanpa 'unsafe-inline'. Halaman /brand tidak lewat sini: dokumen standalone
// statis itu punya CSP sendiri di route handler + next.config.ts dan masih
// membutuhkan 'unsafe-inline' untuk Tailwind CDN + handler inline-nya.

/** Nonce CSP 128-bit base64, dibuat baru untuk setiap request halaman. */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

/**
 * CSP halaman aplikasi (landing, login, dashboard).
 * - script-src tanpa 'unsafe-inline': hanya berkas sendiri, script inline
 *   ber-nonce dari Next.js, dan widget Turnstile formulir publik.
 * - style-src tanpa 'unsafe-inline': CSS sendiri + <style> ber-nonce.
 *   Atribut style="..." dari React (style dinamis komponen) tetap diizinkan
 *   lewat style-src-attr, yang tidak membuka <style> inline suntikan.
 */
export function buildAppCsp(
  nonce: string,
  isDev = false,
  options?: { allowSameOriginFrame?: boolean }
): string {
  const frameAncestors = options?.allowSameOriginFrame
    ? "frame-ancestors 'self'"
    : "frame-ancestors 'none'";
  return [
    "default-src 'self'",
    // 'unsafe-eval' hanya dev: React memakainya untuk debugging, produksi tidak.
    `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com${isDev ? " 'unsafe-eval'" : ""}`,
    // Style HMR dev disuntikkan inline tanpa nonce; produksi tetap nonce.
    isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'self' https://challenges.cloudflare.com",
    "object-src 'none'",
    frameAncestors,
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * CSP dokumen proksi Monitor VM (/api/vm-monitor). HTML upstream disajikan
 * same-origin agar kunci monitor tidak masuk DOM, jadi isinya dibatasi:
 * script/style inline milik halaman monitor sendiri boleh jalan dan fetch
 * datanya hanya ke origin MuseOS, tetapi tidak ada jalur keluar ke origin
 * lain (connect/img/form) dan dokumen hanya boleh di-frame halaman sendiri.
 * Sandbox iframe tidak dipakai: tanpa allow-same-origin fetch data monitor
 * kehilangan cookie sesi dan proksi menolaknya, sedangkan
 * allow-scripts + allow-same-origin pada src same-origin tidak memberi
 * perlindungan nyata. Isolasi penuh butuh origin terpisah untuk monitor.
 */
export const VM_MONITOR_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");
