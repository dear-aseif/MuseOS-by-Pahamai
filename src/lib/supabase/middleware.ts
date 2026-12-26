import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const LOGIN_PATH = "/login";
const RESET_PASSWORD_PATH = "/reset-password";
// Satu-satunya Web API yang boleh dipanggil saat must_change_password:
// endpoint ini sendiri yang mengganti kata sandi lalu menghapus flag-nya.
const COMPLETE_PASSWORD_CHANGE_PATH = "/api/auth/complete-password-change";
const PUBLIC_INFO_PATHS = new Set(["/syarat", "/privasi"]);

function applyNoStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

function redirectTo(request: NextRequest, pathname: string, source: NextResponse) {
  const target = request.nextUrl.clone();
  target.pathname = pathname;
  target.search = "";
  const redirect = NextResponse.redirect(target);
  // Teruskan cookie sesi yang mungkin diperbarui/dihapus oleh Supabase.
  source.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return applyNoStore(redirect);
}

function jsonWithSessionCookies(
  body: { error: string; code?: string },
  status: number,
  source: NextResponse
) {
  const json = NextResponse.json(body, { status });
  // Teruskan cookie sesi yang mungkin diperbarui/dihapus oleh Supabase.
  source.cookies.getAll().forEach((cookie) => json.cookies.set(cookie));
  return applyNoStore(json);
}

/**
 * Penjaga sesi untuk seluruh route aplikasi.
 * - Publik tanpa sesi: HANYA halaman depan (GET /) dan kirim formulir (POST /api/landing-signups),
 *   selain /login dan /api/agent/* (autentikasi Bearer token).
 * - Belum login pada route lain: halaman diarahkan ke /login, route /api/* dijawab 401 JSON.
 * - Sudah login dan membuka /login: diarahkan ke halaman utama.
 * - Web API (/api/* selain agent, landing-signups, dan complete-password-change)
 *   ditolak 403 bila profil tidak ada, akun nonaktif, atau masih wajib ganti
 *   kata sandi sementara. Halaman tidak dicek di sini: layout workspace dan
 *   halaman root mengarahkan must_change_password ke /reset-password, dan
 *   getCurrentProfile() mengembalikan profil null untuk akun nonaktif.
 * - Konfigurasi Supabase hilang: gagal tertutup (route non-publik ditolak).
 * Identitas diverifikasi lewat auth.getUser() (divalidasi server Supabase),
 * bukan sekadar membaca isi cookie.
 */
export async function updateSession(
  request: NextRequest,
  cspOptions?: { nonce: string; csp: string }
) {
  // Nonce CSP diteruskan lewat header request agar Next.js memasangnya ke
  // script/style inline saat rendering, lalu CSP yang sama dipasang ke
  // respons akhir apa pun jalurnya (halaman, redirect, maupun JSON).
  if (cspOptions) {
    request.headers.set("x-nonce", cspOptions.nonce);
    request.headers.set("Content-Security-Policy", cspOptions.csp);
  }
  const response = await updateSessionInner(request);
  if (cspOptions) {
    response.headers.set("Content-Security-Policy", cspOptions.csp);
  }
  return response;
}

async function updateSessionInner(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isLogin = pathname === LOGIN_PATH;
  const isResetPassword = pathname === RESET_PASSWORD_PATH;
  const isPublicGetMethod = request.method === "GET" || request.method === "HEAD";
  const isAppPreviewPath =
    (pathname === "/app-preview" || pathname.startsWith("/app-preview/")) &&
    isPublicGetMethod;
  const isPublicRootGet = pathname === "/" && isPublicGetMethod;
  const isPublicLegalGet = PUBLIC_INFO_PATHS.has(pathname) && isPublicGetMethod;
  const isLandingSignupsPath = pathname === "/api/landing-signups";
  const isSentryWebhookPath = pathname === "/api/webhooks/sentry";
  const isApi = pathname.startsWith("/api/");
  const isAgentApi = pathname === "/api/agent" || pathname.startsWith("/api/agent/");

  let response = NextResponse.next({ request });

  // Pratinjau interaktif berbasis data dummy sepenuhnya: izinkan GET/HEAD publik
  // tanpa login dan tanpa menyentuh Supabase produksi sama sekali.
  if (isAppPreviewPath) {
    return applyNoStore(response);
  }

  // Endpoint /api/agent/* diautentikasi lewat header Authorization: Bearer <token>,
  // bukan sesi login web. Token API agent tidak dapat membuka halaman web maupun /api/* lain.
  if (isAgentApi) {
    return applyNoStore(response);
  }

  // Endpoint webhook Sentry: HANYA POST yang diizinkan tanpa sesi login,
  // autentikasi diverifikasi lewat tanda tangan HMAC-SHA256 di route handler.
  if (isSentryWebhookPath) {
    if (request.method === "POST") {
      return applyNoStore(response);
    }
    return applyNoStore(
      NextResponse.json(
        { error: "Metode tidak diizinkan." },
        { status: 405, headers: { Allow: "POST" } }
      )
    );
  }

  // Endpoint formulir penangkap nama halaman depan: HANYA POST yang diizinkan tanpa sesi.
  // Metode lain (termasuk GET) ditolak dengan 405 agar daftar pendaftar tidak pernah terbaca publik.
  if (isLandingSignupsPath) {
    if (request.method === "POST") {
      return applyNoStore(response);
    }
    return applyNoStore(
      NextResponse.json(
        { error: "Metode tidak diizinkan." },
        { status: 405, headers: { Allow: "POST" } }
      )
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    if (isLogin || isResetPassword || isPublicRootGet || isPublicLegalGet) {
      return applyNoStore(response);
    }
    if (isApi) {
      return applyNoStore(
        NextResponse.json({ error: "Konfigurasi server belum lengkap." }, { status: 503 })
      );
    }
    return redirectTo(request, LOGIN_PATH, response);
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (isLogin || isResetPassword || isPublicRootGet || isPublicLegalGet) {
      return applyNoStore(response);
    }
    if (isApi) {
      return applyNoStore(
        NextResponse.json({ error: "Belum login." }, { status: 401 })
      );
    }
    return redirectTo(request, LOGIN_PATH, response);
  }

  if (isLogin) {
    return redirectTo(request, "/", response);
  }

  if (isApi && pathname !== COMPLETE_PASSWORD_CHANGE_PATH) {
    // Gerbang status akun untuk seluruh Web API berbasis sesi. Tanpa ini,
    // akun nonaktif atau ber-kata-sandi-sementara tetap bisa memanggil API
    // langsung walau UI sudah mengarahkannya keluar workspace.
    let status: { is_active: boolean; must_change_password?: boolean } | null =
      null;
    const primary = await supabase
      .from("users")
      .select("is_active, must_change_password")
      .eq("id", user.id)
      .maybeSingle();

    if (primary.error?.code === "42703") {
      // Kolom must_change_password belum ada (migrasi belum jalan): tetap
      // tegakkan is_active, jangan gagalkan seluruh API.
      const fallback = await supabase
        .from("users")
        .select("is_active")
        .eq("id", user.id)
        .maybeSingle();
      if (fallback.error) {
        return jsonWithSessionCookies(
          { error: "Gagal memeriksa status akun." },
          503,
          response
        );
      }
      status = fallback.data;
    } else if (primary.error) {
      return jsonWithSessionCookies(
        { error: "Gagal memeriksa status akun." },
        503,
        response
      );
    } else {
      status = primary.data;
    }

    if (!status) {
      return jsonWithSessionCookies(
        { error: "Akun belum terikat ke workspace.", code: "no_profile" },
        403,
        response
      );
    }
    if (status.is_active !== true) {
      return jsonWithSessionCookies(
        { error: "Akun tidak aktif.", code: "account_inactive" },
        403,
        response
      );
    }
    if (status.must_change_password === true) {
      return jsonWithSessionCookies(
        {
          error: "Wajib mengganti kata sandi sementara terlebih dahulu.",
          code: "must_change_password",
        },
        403,
        response
      );
    }
  }

  return applyNoStore(response);
}
