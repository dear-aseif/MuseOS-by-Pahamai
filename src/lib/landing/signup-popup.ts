/**
 * Helper murni untuk Signup_Popup di landing MuseOS.
 *
 * Popup terbuka saat hash URL `#daftar` (saat dimuat, hashchange, popstate).
 * Saat popup ditutup, hash dihapus lewat
 * `history.replaceState(history.state, "", urlWithoutHash(location))`
 * agar halaman tidak menggulir. Tidak ada akses React maupun DOM di sini.
 */
export const SIGNUP_HASH = "#daftar";

/** True hanya bila hash persis `#daftar`. */
export function isSignupHash(hash: string): boolean {
  return hash === SIGNUP_HASH;
}

/** URL tanpa hash: pathname + search, misalnya `/?ref=a`. */
export function urlWithoutHash(loc: { pathname: string; search: string }): string {
  return loc.pathname + loc.search;
}
