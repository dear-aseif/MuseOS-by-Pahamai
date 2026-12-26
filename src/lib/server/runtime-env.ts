import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Membaca satu nilai variabel lingkungan pada runtime server.
 * Mendukung Cloudflare Workers (binding env) maupun Node.js lokal
 * (process.env). Nilai tidak pernah dicatat ke log.
 *
 * Dipakai untuk nilai yang dipasang lewat dashboard sesudah build,
 * misalnya site key publik Turnstile: nilai NEXT_PUBLIC_ yang dibaca
 * langsung di komponen klien tertanam saat build, jadi variable
 * runtime dashboard tidak akan pernah sampai ke browser. Server
 * membacanya di sini lalu meneruskannya sebagai prop.
 */
export async function readRuntimeEnvValue(
  name: string
): Promise<string | null> {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;
  try {
    const context = await getCloudflareContext({ async: true });
    const value = (context.env as unknown as Record<string, unknown>)[name];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}
