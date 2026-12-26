import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Alamat Monitor Resource VM gabungan (halaman Workers yang sudah ada),
 * lengkap dengan kunci aksesnya. Disimpan sebagai variabel lingkungan
 * VM_MONITOR_URL di Cloudflare supaya kunci tidak masuk ke repo.
 * Mengembalikan null bila belum dikonfigurasi.
 */
export async function getVmMonitorUrl(): Promise<string | null> {
  let cfValue: unknown = null;
  try {
    const context = await getCloudflareContext({ async: true });
    cfValue = (context.env as Record<string, unknown> | undefined)?.[
      "VM_MONITOR_URL"
    ];
  } catch {
    cfValue = null;
  }
  const raw =
    typeof cfValue === "string" && cfValue.trim().length > 0
      ? cfValue.trim()
      : process.env.VM_MONITOR_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Apakah monitor terkonfigurasi, tanpa mengekspos URL/kuncinya ke browser. */
export async function hasVmMonitor(): Promise<boolean> {
  return (await getVmMonitorUrl()) !== null;
}

/**
 * Bangun URL upstream monitor untuk subpath proksi. Query asli upstream
 * (termasuk kunci akses) selalu menang atas query dari browser, supaya
 * kunci tidak pernah perlu ada di sisi browser dan tidak bisa ditimpa.
 */
export function buildVmMonitorUpstreamUrl(
  configuredUrl: string,
  subPath: string[],
  browserSearchParams: URLSearchParams
): string | null {
  let base: URL;
  try {
    base = new URL(configuredUrl);
  } catch {
    return null;
  }
  if (base.protocol !== "https:") return null;
  const cleanSegments = subPath.filter(
    (segment) => segment && segment !== "." && segment !== ".."
  );
  const basePath = base.pathname.replace(/\/+$/, "");
  base.pathname = cleanSegments.length
    ? `${basePath}/${cleanSegments.map(encodeURIComponent).join("/")}`
    : base.pathname;
  const merged = new URLSearchParams(browserSearchParams);
  for (const [key, value] of base.searchParams) {
    merged.set(key, value);
  }
  base.search = merged.toString();
  return base.toString();
}

export type VmMonitorAgentAction = "summary" | "refresh";

export const VM_MONITOR_AGENT_SLUG_PATTERN = /^[a-z0-9_-]+$/;

/** Validasi slug agent sebelum dipakai ke query upstream monitor VM. */
export function isValidVmMonitorAgentSlug(slug: string): boolean {
  return VM_MONITOR_AGENT_SLUG_PATTERN.test(slug);
}

/**
 * Bangun URL upstream `/summary` atau `/refresh` untuk satu agent spesifik.
 * Query kunci dari `VM_MONITOR_URL` selalu dipertahankan oleh
 * `buildVmMonitorUpstreamUrl` dan tidak pernah keluar ke browser.
 */
export function buildVmMonitorAgentActionUrl(
  configuredUrl: string,
  slug: string,
  action: VmMonitorAgentAction
): string | null {
  if (!isValidVmMonitorAgentSlug(slug)) return null;
  if (action !== "summary" && action !== "refresh") return null;
  return buildVmMonitorUpstreamUrl(
    configuredUrl,
    [action],
    new URLSearchParams({ agent: slug })
  );
}

/**
 * Tulis ulang HTML monitor agar tautan/aset relatif tetap lewat proksi
 * MuseOS dan URL upstream berkunci tidak bocor ke DOM browser.
 */
export function rewriteVmMonitorHtml(
  html: string,
  configuredUrl: string
): string {
  let origin = "";
  try {
    origin = new URL(configuredUrl).origin;
  } catch {
    origin = "";
  }
  let out = origin ? html.split(origin).join("/api/vm-monitor") : html;
  // Buang query berkunci bila halaman monitor menautkan dirinya sendiri.
  out = out.replace(/(\/api\/vm-monitor[^"'\s<>]*)\?[^"'\s<>]*/g, "$1");
  if (/<base\s/i.test(out)) {
    out = out.replace(/<base\s[^>]*>/i, '<base href="/api/vm-monitor/">');
  } else if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}<base href="/api/vm-monitor/">`);
  } else {
    out = `<base href="/api/vm-monitor/">${out}`;
  }
  return out;
}
