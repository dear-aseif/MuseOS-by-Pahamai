import { createBrowserClient } from "@supabase/ssr";

/**
 * Klien Supabase untuk komponen browser (digunakan pada task autentikasi dan realtime berikutnya).
 */
export function createSupabaseBrowserClient(
  urlOverride?: string | null,
  anonKeyOverride?: string | null
) {
  // Nilai NEXT_PUBLIC_* hanya tertanam saat build; di Cloudflare Workers
  // variabelnya hidup di runtime, jadi halaman server meneruskannya sebagai
  // props. Anon key memang publik by design, dilindungi RLS.
  const url = urlOverride ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = anonKeyOverride ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY wajib diatur."
    );
  }

  return createBrowserClient(url, anonKey);
}
