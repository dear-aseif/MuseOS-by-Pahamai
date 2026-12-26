/**
 * Aturan tombol Enter di composer chat (permintaan Owner 15 Des 2026).
 *
 * Di mobile (layar sentuh), Enter di keypad membuat baris baru dan pesan
 * hanya terkirim lewat tombol kirim di composer. Di desktop, Enter
 * mengirim dan Shift+Enter membuat baris baru.
 */

export interface ComposerEnterInput {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  /** Perangkat sentuh utama (pointer coarse), misalnya ponsel. */
  isTouchPrimary: boolean;
}

export function shouldSendOnEnter(input: ComposerEnterInput): boolean {
  if (input.key !== "Enter") return false;
  if (input.shiftKey || input.isComposing) return false;
  if (input.isTouchPrimary) return false;
  return true;
}

/**
 * Apakah perangkat ini memakai sentuhan sebagai penunjuk utama.
 * Dipakai saat Enter ditekan, bukan saat render, supaya tidak ada
 * perbedaan hasil render server dan klien.
 */
export function isTouchPrimaryDevice(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(pointer: coarse)").matches;
  }
  return "ontouchstart" in window;
}
