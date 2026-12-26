import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// remoteBindings mati: binding AI pilot satpam hanya hidup di Worker ter-deploy,
// build lokal dan CI tidak boleh tersangkut sesi proxy remote wrangler.
initOpenNextCloudflareForDev({ remoteBindings: false });

const baseSecurityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // Mikrofon situs sendiri wajib diizinkan: dikte suara composer memakainya.
    // Bila ditutup total, browser menolak izin sebelum sempat bertanya.
    value: "camera=(), microphone=(self), geolocation=(), payment=()",
  },
];

// CSP halaman aplikasi TIDAK lagi statis di sini: middleware memasangnya
// per-request dengan nonce (src/lib/server/csp.ts) agar 'unsafe-inline'
// bisa dicabut dari script-src/style-src. Header statis di bawah hanya
// pelengkap yang tidak bergantung request.
const securityHeaders = [...baseSecurityHeaders];

// CSP khusus halaman publik standalone /brand (MuseOS Brand & Logo Guidelines):
// hanya melonggarkan Tailwind CDN dan Google Fonts yang dipakai dokumen itu,
// tanpa mengubah CSP route aplikasi lain.
const brandSecurityHeaders = [
  {
    key: "Content-Security-Policy",
    value: [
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
    ].join("; "),
  },
  ...baseSecurityHeaders,
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/brand",
        headers: brandSecurityHeaders,
      },
      {
        source: "/brand-guidelines.html",
        headers: brandSecurityHeaders,
      },
      // Dokumen proksi Monitor VM memang di-frame halaman agent sendiri;
      // CSP route-nya mengunci frame-ancestors 'self', XFO harus sejalan.
      {
        source: "/api/vm-monitor",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/api/vm-monitor/:path*",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      // Pratinjau publik /app-preview di-frame oleh halaman landing (same-origin);
      // CSP middleware mengunci frame-ancestors 'self' khusus rute ini, XFO sejalan.
      {
        source: "/app-preview",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/app-preview/:path*",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
  images: {
    // Nonaktifkan image optimizer bawaan Node.js agar aman di Cloudflare Workers
    unoptimized: true,
  },
  experimental: {
    // Beri ruang sedikit di atas 10 MB agar overhead multipart lampiran <= 10 MB tidak terpotong
    // dan berkas > 10 MB tetap diperiksa secara utuh oleh route handler.
    proxyClientMaxBodySize: "12mb",
  },
};

export default nextConfig;
