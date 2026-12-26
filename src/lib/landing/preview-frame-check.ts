/**
 * Preview_Check: aturan murni yang memutuskan apakah Preview_Slot boleh memasang
 * iframe ke `/app-preview?page=proyek` (Requirement 25.10, 25.11).
 *
 * Masukan diambil dari respons nyata `fetch` same-origin `HEAD` (atau `GET`
 * pengganti bila 405) dengan `redirect: "manual"`. Aturan diperiksa berurutan:
 * 1. `type === "opaqueredirect"`, `redirected`, atau status 300 sampai 399: `redirect`.
 * 2. Status bukan 200: `status-<kode>`.
 * 3. `X-Frame-Options` ada dan sesudah `trim` dan huruf besar bukan persis
 *    `SAMEORIGIN` (termasuk nilai ganda `DENY, SAMEORIGIN`): `x-frame-options`.
 * 4. `Content-Security-Policy` ada: dipecah per kebijakan (koma) lalu per direktif
 *    (titik koma). Setiap direktif `frame-ancestors` harus memuat token `'self'`;
 *    bila satu saja tidak (termasuk `'none'`): `frame-ancestors`.
 *    `Content-Security-Policy-Report-Only` tidak dibaca karena tidak memblokir.
 * 5. Selain itu lulus dengan alasan `frame-loading`.
 */

export const PREVIEW_FRAME_SRC = "/app-preview?page=proyek";
export const PREVIEW_FRAME_PATH = "/app-preview";

export type PreviewResponseInfo = {
  type: string;
  status: number;
  redirected: boolean;
  xFrameOptions: string | null;
  csp: string | null;
};

export type PreviewFailReason =
  | "redirect"
  | `status-${number}`
  | "x-frame-options"
  | "frame-ancestors";

export type PreviewCheckResult =
  | { ok: true; reason: "frame-loading" }
  | { ok: false; reason: PreviewFailReason };

/** Daftar sumber tiap direktif `frame-ancestors` di semua kebijakan CSP. */
function frameAncestorsDirectives(csp: string): string[][] {
  const directives: string[][] = [];
  for (const policy of csp.split(",")) {
    for (const directive of policy.split(";")) {
      const tokens = directive.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens[0] === "frame-ancestors") directives.push(tokens.slice(1));
    }
  }
  return directives;
}

export function evaluatePreviewResponse(info: PreviewResponseInfo): PreviewCheckResult {
  if (
    info.type === "opaqueredirect" ||
    info.redirected ||
    (info.status >= 300 && info.status <= 399)
  ) {
    return { ok: false, reason: "redirect" };
  }
  if (info.status !== 200) {
    return { ok: false, reason: `status-${info.status}` };
  }
  if (info.xFrameOptions !== null && info.xFrameOptions.trim().toUpperCase() !== "SAMEORIGIN") {
    return { ok: false, reason: "x-frame-options" };
  }
  if (info.csp !== null) {
    const failing = frameAncestorsDirectives(info.csp).some(
      (sources) => !sources.includes("'self'")
    );
    if (failing) return { ok: false, reason: "frame-ancestors" };
  }
  return { ok: true, reason: "frame-loading" };
}
