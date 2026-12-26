import { formatActorDisplayName } from "./agent-display-name.ts";

export interface ChatMessageReplyTo {
  id: string;
  sender_name: string;
  content: string;
}

export interface RawReplyRow {
  id: string;
  content: string;
  sender_user:
    | { full_name: string; role?: string | null }
    | { full_name: string; role?: string | null }[]
    | null;
  sender_agent:
    | { slug?: string | null; name: string }
    | { slug?: string | null; name: string }[]
    | null;
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function truncateQuote(content: string, max = 160): string {
  const clean = content.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

/** Batalkan tekan lama hanya bila jari benar-benar bergeser sebelum timer menyala. */
export function longPressMovedBeyond(
  start: { x: number; y: number },
  current: { x: number; y: number },
  threshold = LONG_PRESS_MOVE_THRESHOLD_PX
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > threshold;
}

/**
 * Posisi menu pesan di dalam viewport: jepit horizontal, dan balik ke atas
 * titik sentuh bila menu tidak muat di bawahnya.
 */
export function clampMessageMenuPosition(params: {
  x: number;
  y: number;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): { x: number; y: number } {
  const margin = params.margin ?? 8;
  const maxX = Math.max(margin, params.viewportWidth - params.menuWidth - margin);
  const x = Math.max(margin, Math.min(params.x, maxX));
  const fitsBelow = params.y + params.menuHeight + margin <= params.viewportHeight;
  const rawY = fitsBelow ? params.y : params.y - params.menuHeight - margin;
  const maxY = Math.max(margin, params.viewportHeight - params.menuHeight - margin);
  const y = Math.max(margin, Math.min(rawY, maxY));
  return { x, y };
}

/**
 * Klik sintetis dan contextmenu susulan sesudah tekan lama tidak boleh
 * menutup menu yang baru dibuka oleh tekan lama itu sendiri.
 */
export function shouldSuppressMenuClose(suppressUntil: number, now: number): boolean {
  return now < suppressUntil;
}

export function normalizeReplyTo(
  row: RawReplyRow | RawReplyRow[] | null | undefined
): ChatMessageReplyTo | null {
  const reply = pickSingle(row ?? null);
  if (!reply) return null;
  const agent = pickSingle(reply.sender_agent);
  const user = pickSingle(reply.sender_user);
  return {
    id: reply.id,
    sender_name: formatActorDisplayName({
      agent,
      user,
      fallback: "Pengguna",
    }),
    content: truncateQuote(reply.content || "(lampiran)"),
  };
}

