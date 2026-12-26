// Cache daftar kanal yang dapat diakses agent untuk /api/agent/doorbell (TTL 60 detik per isolate).
// Dipisahkan ke modul lib agar endpoint arsip/pulihkan kanal dapat membersihkan cache
// tanpa mengekspor fungsi tambahan dari file route.ts Next.js.
const channelCache = new Map<string, { ids: string[]; at: number }>();

export const DOORBELL_CHANNEL_CACHE_TTL_MS = 60 * 1000;

export function getCachedDoorbellChannelIds(agentId: string): string[] | null {
  const cached = channelCache.get(agentId);
  if (!cached) return null;
  if (Date.now() - cached.at >= DOORBELL_CHANNEL_CACHE_TTL_MS) {
    channelCache.delete(agentId);
    return null;
  }
  return cached.ids;
}

export function setCachedDoorbellChannelIds(
  agentId: string,
  ids: string[]
): void {
  channelCache.set(agentId, { ids, at: Date.now() });
}

export function clearDoorbellChannelCache(): void {
  channelCache.clear();
}
