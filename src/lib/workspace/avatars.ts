import {
  MAX_MESSAGE_ATTACHMENT_BYTES,
  MESSAGE_ATTACHMENTS_BUCKET,
} from "@/lib/workspace/message-attachments";

export const AVATAR_STORAGE_BUCKET = MESSAGE_ATTACHMENTS_BUCKET;
export const MAX_AVATAR_BYTES = MAX_MESSAGE_ATTACHMENT_BYTES;

export type AvatarMimeType = "image/png" | "image/jpeg" | "image/webp";

const ALLOWED_AVATAR_MIME_TYPES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function normalizeDeclaredMime(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleaned === "image/jpg") return "image/jpeg";
  return cleaned;
}

/**
 * Mendeteksi format gambar avatar yang didukung (PNG, JPEG, WebP) langsung dari
 * magic bytes berkas agar berkas bukan gambar dengan nama/MIME palsu ditolak.
 */
export function detectAvatarImageMime(
  bytes: Uint8Array
): AvatarMimeType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function validateAvatarUpload(
  file: unknown,
  bytes: Uint8Array
):
  | { ok: true; mimeType: AvatarMimeType; sizeBytes: number }
  | { ok: false; error: string } {
  if (!(file instanceof File)) {
    return {
      ok: false,
      error: "Field file gambar wajib disertakan pada permintaan multipart.",
    };
  }

  if (file.size === 0 || bytes.byteLength === 0) {
    return {
      ok: false,
      error: "File kosong tidak dapat diunggah sebagai avatar.",
    };
  }

  if (file.size > MAX_AVATAR_BYTES || bytes.byteLength > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      error: "Ukuran gambar avatar melebihi batas maksimal 10 MB.",
    };
  }

  const declaredMime = normalizeDeclaredMime(file.type);
  if (
    declaredMime &&
    declaredMime !== "application/octet-stream" &&
    !ALLOWED_AVATAR_MIME_TYPES.has(declaredMime)
  ) {
    return {
      ok: false,
      error:
        "Format berkas tidak didukung. Avatar harus berupa gambar PNG, JPEG, atau WebP.",
    };
  }

  const detectedMime = detectAvatarImageMime(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      error:
        "Berkas bukan gambar yang valid. Avatar harus berupa gambar PNG, JPEG, atau WebP.",
    };
  }

  if (
    declaredMime &&
    declaredMime !== "application/octet-stream" &&
    declaredMime !== detectedMime
  ) {
    return {
      ok: false,
      error:
        "Isi berkas tidak cocok dengan tipe gambar yang dikirim. Gunakan gambar PNG, JPEG, atau WebP yang valid.",
    };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    sizeBytes: bytes.byteLength,
  };
}

export function buildAvatarStoragePath(userId: string): string {
  return `avatars/${userId}`;
}

export function buildAvatarUrl(userId: string, versionMs: number): string {
  return `/api/avatars/${userId}?v=${versionMs}`;
}
