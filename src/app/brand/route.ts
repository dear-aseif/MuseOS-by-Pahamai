import { brandHtml } from "./brand-html";

// Halaman publik standalone MuseOS Brand & Logo Guidelines.
// Dokumen utuh di public/brand-guidelines.html disajikan apa adanya di /brand
// tanpa CSS global atau dark mode proyek. Rewrite ke berkas .html tidak jalan
// di OpenNext produksi (404) dan Worker tidak bisa membaca berkas saat
// runtime (500), jadi dokumen di-embed lewat brand-html.ts.
export const dynamic = "force-static";

const brandCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export function GET() {
  return new Response(brandHtml, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": brandCsp,
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy":
        "camera=(), microphone=(self), geolocation=(), payment=()",
    },
  });
}
