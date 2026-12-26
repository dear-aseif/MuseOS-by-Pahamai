import type { NextRequest } from "next/server";
import { buildAppCsp, generateCspNonce } from "@/lib/server/csp";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // CSP nonce hanya untuk halaman: respons /api/* adalah JSON (proksi
  // monitor memasang CSP-nya sendiri), dan nonce per-request mewajibkan
  // rendering dinamis yang memang sudah berlaku di semua halaman aplikasi.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return updateSession(request);
  }
  const pathname = request.nextUrl.pathname;
  const isAppPreview =
    pathname === "/app-preview" || pathname.startsWith("/app-preview/");
  const nonce = generateCspNonce();
  const csp = buildAppCsp(nonce, process.env.NODE_ENV === "development", {
    allowSameOriginFrame: isAppPreview,
  });
  return updateSession(request, { nonce, csp });
}

export const config = {
  matcher: [
    /*
     * S-06: /api/* SELALU melewati middleware, tanpa pengecualian ekstensi,
     * agar /api/.../tes.png tidak lolos dari updateSession + header no-store.
     * Halaman lain: semua route kecuali aset statis Next.js dan berkas publik.
     */
    "/api/:path*",
    "/((?!api(?:/|$)|_next/static|_next/image|favicon.ico|manifest\\.webmanifest$|sw\\.js$|brand/?$|brand-guidelines\\.html$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4|webm)$).*)",
  ],
};
