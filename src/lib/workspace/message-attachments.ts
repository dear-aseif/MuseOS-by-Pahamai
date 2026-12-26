import { sanitizeStorageFileName } from "@/lib/workspace/task-details";

export const MESSAGE_ATTACHMENTS_BUCKET = "message-attachments";
export const MAX_MESSAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10485760 byte (10 MB)
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIME_TYPE_PATTERN =
  /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;

const INLINE_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/avif",
]);

const EXTENSION_MIME_FALLBACK: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf", log: "text/plain", yaml: "application/yaml",
  yml: "application/yaml", toml: "application/toml",
  ts: "text/plain", tsx: "text/plain", js: "text/plain", mjs: "text/plain",
  jsx: "text/plain", css: "text/css", py: "text/x-python", sql: "application/sql",
};
export const ALLOWED_UPLOAD_EXTENSIONS = new Set(Object.keys(EXTENSION_MIME_FALLBACK));
const DANGEROUS_EXTENSIONS = new Set(["exe","msi","bat","cmd","com","scr","ps1","sh","bash","zsh","dll","so","dylib","app","dmg","pkg","deb","rpm","jar","war","class","apk","ipa","vbs","jscript","wsf","hta","cpl","inf","reg","lnk","html","htm","svg","php","asp","aspx","jsp","cgi","pl","rb"]);
export function validateUploadFileType(fileName: string, rawType?: string|null): {ok:true;mimeType:string}|{ok:false;error:string} {
  // S-04: trim tiap segmen agar "malware.exe .png" / "file. png" tidak
  // lolos cek ekstensi berbahaya hanya karena spasi di sekitar titik.
  const parts=fileName.toLowerCase().split(".").map((part)=>part.trim()).filter(Boolean);
  const ext=parts.length>1?parts[parts.length-1]:"";
  if(parts.slice(1).some(x=>DANGEROUS_EXTENSIONS.has(x)) || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) return {ok:false,error:"Jenis file tidak diizinkan. Unggah dokumen, gambar, audio, video, arsip zip, atau file teks/kode yang aman."};
  const mime=resolveAttachmentMimeType(rawType,fileName);
  if(!mime) return {ok:false,error:"Tipe berkas tidak valid."};
  const expected=EXTENSION_MIME_FALLBACK[ext];
  const generic=new Set(["application/octet-stream","binary/octet-stream","text/plain"]);
  if(mime!==expected && !generic.has(mime) && !(ext==="jpg"&&mime==="image/jpeg") && !(ext==="md"&&mime==="text/plain")) return {ok:false,error:"Isi/tipe file tidak cocok dengan ekstensinya."};
  return {ok:true,mimeType:expected};
}

const ZIP_CONTAINER_EXTENSIONS = new Set([
  "zip", "docx", "xlsx", "pptx", "odt", "ods", "odp",
]);
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "csv", "json", "log", "yaml", "yml", "toml",
  "ts", "tsx", "js", "mjs", "jsx", "css", "py", "sql", "rtf",
]);

function startsWithBytes(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function startsWithAscii(bytes: Uint8Array, text: string, offset = 0): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * S-04: cek magic bytes dasar terhadap ekstensi file. Ekstensi dan
 * file.type dari klien bisa dipalsukan, jadi isi awal berkas harus cocok
 * untuk gambar/PDF/ZIP (termasuk wadah ZIP docx/xlsx/pptx/odt/ods/odp),
 * dan biner PE (MZ) / ELF selalu ditolak apa pun ekstensinya. File teks
 * ditolak bila mengandung byte NUL di awal (tanda biner menyamar).
 * Pemanggil wajib menjalankan ini atas byte berkas sebelum unggah;
 * validateUploadFileType/validateChatAttachmentFile saja tidak membaca isi.
 */
export function validateUploadMagicBytes(
  fileName: string,
  input: Uint8Array | ArrayBuffer
): { ok: true } | { ok: false; error: string } {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const mismatch = {
    ok: false as const,
    error: "Isi file tidak cocok dengan ekstensinya.",
  };
  if (bytes.length === 0) return mismatch;

  // Biner executable tidak pernah diterima, apa pun ekstensi samaran.
  if (startsWithAscii(bytes, "MZ")) return mismatch; // PE/Windows
  if (startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46])) return mismatch; // ELF

  const parts = fileName.toLowerCase().split(".").map((part) => part.trim()).filter(Boolean);
  const ext = parts.length > 1 ? parts[parts.length - 1] : "";

  switch (ext) {
    case "png":
      return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        ? { ok: true }
        : mismatch;
    case "jpg":
    case "jpeg":
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]) ? { ok: true } : mismatch;
    case "gif":
      return startsWithAscii(bytes, "GIF87a") || startsWithAscii(bytes, "GIF89a")
        ? { ok: true }
        : mismatch;
    case "webp":
      return startsWithAscii(bytes, "RIFF") && startsWithAscii(bytes, "WEBP", 8)
        ? { ok: true }
        : mismatch;
    case "avif":
      return startsWithAscii(bytes, "ftyp", 4) &&
        (startsWithAscii(bytes, "avif", 8) || startsWithAscii(bytes, "avis", 8))
        ? { ok: true }
        : mismatch;
    case "pdf":
      return startsWithAscii(bytes, "%PDF-") ? { ok: true } : mismatch;
    default:
      break;
  }

  if (ZIP_CONTAINER_EXTENSIONS.has(ext)) {
    // PK\x03\x04 berkas biasa, PK\x05\x06 arsip kosong, PK\x07\x08 spanned.
    const isZip =
      startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
      startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
      startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08]);
    return isZip ? { ok: true } : mismatch;
  }

  if (TEXT_EXTENSIONS.has(ext)) {
    const head = bytes.subarray(0, Math.min(bytes.length, 8192));
    return head.includes(0) ? mismatch : { ok: true };
  }

  // Ekstensi lain yang diizinkan (audio/video/dokumen lama): PE/ELF di
  // atas sudah ditolak; magic khusus tidak diperiksa di tingkat dasar ini.
  return { ok: true };
}

export interface ChatMessageAttachment {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at?: string;
}

export interface StagedAttachmentMetadata {
  id: string;
  channel_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface ValidatedAttachmentFile {
  originalName: string;
  safeName: string;
  mimeType: string;
  sizeBytes: number;
}

export function isInlinePreviewImageMime(mimeType: string): boolean {
  const normalized = (mimeType || "").split(";")[0]?.trim().toLowerCase() ?? "";
  return INLINE_IMAGE_MIME_TYPES.has(normalized);
}

export function resolveAttachmentMimeType(
  rawType: string | null | undefined,
  fileName: string
): string | null {
  const cleanedRaw = (rawType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleanedRaw.length > 0) {
    if (!MIME_TYPE_PATTERN.test(cleanedRaw)) {
      return null;
    }
    return cleanedRaw;
  }

  const ext = fileName.includes(".")
    ? fileName.split(".").pop()?.trim().toLowerCase() ?? ""
    : "";
  if (ext && EXTENSION_MIME_FALLBACK[ext]) {
    return EXTENSION_MIME_FALLBACK[ext];
  }

  return "application/octet-stream";
}

/**
 * Validasi file lampiran chat yang identik antara jalur web dan jalur agent
 * (mengikuti kebijakan lampiran tugas Task 8: batas 10 MB, file non-kosong,
 * tipe berkas valid dengan fallback application/octet-stream).
 */
export function validateChatAttachmentFile(
  file: unknown
): { ok: true; value: ValidatedAttachmentFile } | { ok: false; error: string } {
  if (!(file instanceof File)) {
    return { ok: false, error: "Pilih file terlebih dahulu untuk diunggah." };
  }

  if (file.size === 0) {
    return { ok: false, error: "File kosong tidak dapat diunggah." };
  }

  if (file.size > MAX_MESSAGE_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: "Ukuran file melebihi batas maksimal 10 MB.",
    };
  }

  const originalName = (file.name || "lampiran").trim().slice(0, 200) || "lampiran";
  const checked = validateUploadFileType(originalName, file.type);
  if (!checked.ok) return checked;
  const mimeType = checked.mimeType;

  const safeName = sanitizeStorageFileName(originalName);

  return {
    ok: true,
    value: {
      originalName,
      safeName,
      mimeType,
      sizeBytes: file.size,
    },
  };
}

/**
 * Versi async validateChatAttachmentFile yang sekaligus membaca byte awal
 * berkas dan menjalankan validateUploadMagicBytes. Jalur unggah wajib
 * memakai ini (atau memanggil validateUploadMagicBytes sendiri atas byte
 * berkas) agar cek magic bytes S-04 benar-benar berjalan sebelum simpan.
 */
export async function validateChatAttachmentFileWithMagic(
  file: unknown
): Promise<
  | { ok: true; value: ValidatedAttachmentFile }
  | { ok: false; error: string }
> {
  const validated = validateChatAttachmentFile(file);
  if (!validated.ok) return validated;
  const head = await (file as File).slice(0, 8192).arrayBuffer();
  const magic = validateUploadMagicBytes(validated.value.originalName, head);
  if (!magic.ok) return magic;
  return validated;
}

export function buildMessageAttachmentStoragePath(
  channelId: string,
  attachmentId: string,
  safeName: string
): string {
  return `${channelId}/${attachmentId}-${safeName}`;
}

export function parseAttachmentIdsInput(
  raw: unknown
): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, ids: [] };
  }

  if (!Array.isArray(raw)) {
    return {
      ok: false,
      error: "Parameter attachment_ids harus berupa array UUID.",
    };
  }

  if (raw.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    return {
      ok: false,
      error: `Maksimal ${MAX_ATTACHMENTS_PER_MESSAGE} lampiran per pesan.`,
    };
  }

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const item of raw) {
    if (typeof item !== "string") {
      return {
        ok: false,
        error: "Setiap ID lampiran harus berupa string UUID valid.",
      };
    }
    const trimmed = item.trim();
    if (!UUID_PATTERN.test(trimmed)) {
      return {
        ok: false,
        error: "Format ID lampiran tidak valid.",
      };
    }
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) {
      return {
        ok: false,
        error: "Daftar attachment_ids tidak boleh mengandung ID duplikat.",
      };
    }
    seen.add(lower);
    ids.push(trimmed);
  }

  return { ok: true, ids };
}

export function buildContentDispositionHeader(
  fileName: string,
  inline: boolean
): string {
  const asciiFallback = fileName
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_");
  const encodedFileName = encodeURIComponent(fileName);
  const mode = inline ? "inline" : "attachment";
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encodedFileName}`;
}
