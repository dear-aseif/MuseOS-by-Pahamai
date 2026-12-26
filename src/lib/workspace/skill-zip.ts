export const SKILL_PACKAGES_BUCKET = "skill-packages";
export const MAX_SKILL_PACKAGE_BYTES = 10 * 1024 * 1024; // 10485760 byte (10 MB)
const MAX_ZIP_ENTRIES = 500;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB anti zip-bomb
const MAX_SINGLE_ENTRY_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB

const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

export const FORBIDDEN_BINARY_EXTENSIONS = new Set([
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "elf",
  "o",
  "a",
  "lib",
  "com",
  "msi",
  "msp",
  "scr",
  "cpl",
  "sys",
  "drv",
  "ocx",
  "app",
  "dmg",
  "pkg",
  "deb",
  "rpm",
  "apk",
  "ipa",
  "wasm",
  "class",
  "jar",
  "war",
  "ear",
  "pyc",
  "pyo",
  "pyd",
  "node",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "cab",
  "iso",
  "img",
]);

const VERSIONED_SO_PATTERN = /\.so(\.\d+)+$/i;

export function hasForbiddenBinaryExtension(filePath: string): boolean {
  const normalized = filePath.trim().replace(/\\/g, "/");
  const baseName = normalized.split("/").pop() ?? "";
  if (!baseName) return false;
  if (VERSIONED_SO_PATTERN.test(baseName)) {
    return true;
  }
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === baseName.length - 1) {
    return false;
  }
  const ext = baseName.slice(dotIdx + 1).toLowerCase();
  return FORBIDDEN_BINARY_EXTENSIONS.has(ext);
}

function hasBinaryMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength >= 4) {
    const b0 = bytes[0];
    const b1 = bytes[1];
    const b2 = bytes[2];
    const b3 = bytes[3];
    // ELF: 7f 45 4c 46
    if (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) return true;
    // WebAssembly: 00 61 73 6d
    if (b0 === 0x00 && b1 === 0x61 && b2 === 0x73 && b3 === 0x6d) return true;
    // Mach-O / Java class
    if (
      (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) ||
      ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe) ||
      (b0 === 0xca && b1 === 0xfe && b2 === 0xba && b3 === 0xbe)
    ) {
      return true;
    }
    // Nested ZIP: 50 4b 03 04 / 50 4b 05 06 / 50 4b 07 08
    if (
      b0 === 0x50 &&
      b1 === 0x4b &&
      ((b2 === 0x03 && b3 === 0x04) ||
        (b2 === 0x05 && b3 === 0x06) ||
        (b2 === 0x07 && b3 === 0x08))
    ) {
      return true;
    }
    // RAR: 52 61 72 21
    if (b0 === 0x52 && b1 === 0x61 && b2 === 0x72 && b3 === 0x21) return true;
    // 7z: 37 7a bc af
    if (b0 === 0x37 && b1 === 0x7a && b2 === 0xbc && b3 === 0xaf) return true;
  }

  if (bytes.byteLength >= 3) {
    // BZIP2: 42 5a 68
    if (bytes[0] === 0x42 && bytes[1] === 0x5a && bytes[2] === 0x68) return true;
  }

  if (bytes.byteLength >= 2) {
    // GZIP: 1f 8b
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return true;
    // Windows PE / DOS MZ header followed by non-text / binary data
    if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
      for (let i = 2; i < Math.min(bytes.byteLength, 512); i += 1) {
        const c = bytes[i];
        if (c === 0x00 || (c < 0x09 && c !== 0x00) || (c > 0x0d && c < 0x20)) {
          return true;
        }
      }
    }
  }

  return false;
}

function isBinaryContent(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  if (hasBinaryMagicBytes(bytes)) return true;

  // NUL byte anywhere in content indicates binary data
  let suspiciousControlCount = 0;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i];
    if (b === 0x00) {
      return true;
    }
    if ((b < 0x09) || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      suspiciousControlCount += 1;
    }
  }

  // High ratio of non-printable control characters
  if (suspiciousControlCount > 0 && suspiciousControlCount / bytes.byteLength > 0.05) {
    return true;
  }

  // Must decode as valid UTF-8 text
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return true;
  }

  return false;
}

async function inflateRawBounded(
  compressed: Uint8Array,
  maxOutputBytes: number
): Promise<{ ok: true; data: Uint8Array } | { ok: false; error: string }> {
  try {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const writePromise = writer.write(copy).then(() => writer.close());
    // Cegah unhandled rejection bila pembacaan gagal/dibatalkan lebih dulu;
    // await writePromise di bawah tetap melempar error aslinya.
    writePromise.catch(() => {});

    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxOutputBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            error: "Ukuran hasil ekstraksi berkas dalam ZIP melebihi batas aman.",
          };
        }
        chunks.push(value);
      }
    }

    await writePromise;

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, data: out };
  } catch {
    return {
      ok: false,
      error: "Gagal mengekstrak isi berkas di dalam arsip ZIP.",
    };
  }
}

function parseSkillNameFromFrontmatter(skillMdText: string): string | null {
  const normalized = skillMdText.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return null;
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return null;
  }
  const frontmatter = normalized.slice(4, endIdx);
  for (const line of frontmatter.split("\n")) {
    const match = line.match(/^\s*name\s*:\s*(.+?)\s*$/);
    if (match) {
      const cleaned = match[1].replace(/^["']|["']$/g, "").trim();
      if (cleaned.length > 0 && cleaned.length <= 120) {
        return cleaned;
      }
    }
  }
  return null;
}

export interface ValidatedSkillZip {
  files: string[];
  skillMdName: string | null;
  totalUncompressedBytes: number;
}

export type SkillZipValidationResult =
  | { ok: true; value: ValidatedSkillZip }
  | {
      ok: false;
      code:
        | "INVALID_ZIP"
        | "INVALID_ZIP_PATH"
        | "MISSING_ROOT_SKILL_MD"
        | "BINARY_NOT_ALLOWED";
      error: string;
      detectedFiles?: string[];
    };

/**
 * Memvalidasi paket ZIP skill secara murni (kompatibel Node.js dan Cloudflare Workers):
 * - Arsip ZIP valid (STORE / DEFLATE, tanpa enkripsi, tanpa path traversal, tanpa symlink).
 * - Wajib memiliki SKILL.md di akar arsip (bukan di dalam subdirektori).
 * - HARD STOP bila terdapat berkas biner (berdasarkan ekstensi maupun isi biner / magic bytes / NUL).
 */
export async function validateSkillZipPackage(
  bytes: Uint8Array
): Promise<SkillZipValidationResult> {
  if (bytes.byteLength < 22) {
    return {
      ok: false,
      code: "INVALID_ZIP",
      error: "Berkas bukan arsip ZIP yang valid.",
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Cari End of Central Directory (EOCD) dari belakang
  const minEocdOffset = Math.max(0, bytes.byteLength - 22 - 65535);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minEocdOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === bytes.byteLength) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    return {
      ok: false,
      code: "INVALID_ZIP",
      error: "Berkas bukan arsip ZIP yang valid.",
    };
  }

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdStartDisk = view.getUint16(eocdOffset + 6, true);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (diskNumber !== 0 || cdStartDisk !== 0) {
    return {
      ok: false,
      code: "INVALID_ZIP",
      error: "Arsip ZIP multi-disk tidak didukung.",
    };
  }

  if (
    entryCount === 0 ||
    entryCount > MAX_ZIP_ENTRIES ||
    entryCount === 0xffff ||
    cdOffset === 0xffffffff ||
    cdSize === 0xffffffff ||
    cdOffset + cdSize > eocdOffset
  ) {
    return {
      ok: false,
      code: "INVALID_ZIP",
      error: "Struktur arsip ZIP tidak valid atau melebihi batas jumlah berkas.",
    };
  }

  const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
  const entries: Array<{
    name: string;
    method: number;
    compressedSize: number;
    uncompressedSize: number;
    localHeaderOffset: number;
    flags: number;
    crc32: number;
    nameBytes: Uint8Array;
  }> = [];

  const seenNames = new Set<string>();
  const seenLocalOffsets = new Set<number>();
  let cursor = cdOffset;
  let declaredTotalUncompressed = 0;

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Header direktori arsip ZIP rusak.",
      };
    }

    if (view.getUint32(cursor, true) !== CD_HEADER_SIGNATURE) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Penanda direktori arsip ZIP tidak valid.",
      };
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Entri arsip ZIP terpotong atau tidak valid.",
      };
    }

    if ((flags & 0x01) !== 0) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Arsip ZIP terenkripsi tidak diizinkan.",
      };
    }

    if (method !== 0 && method !== 8) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Metode kompresi ZIP tidak didukung (hanya STORE atau DEFLATE).",
      };
    }

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    let name: string;
    try {
      name = utf8Decoder.decode(nameBytes);
    } catch {
      return {
        ok: false,
        code: "INVALID_ZIP_PATH",
        error: "Nama berkas di dalam arsip ZIP bukan UTF-8 yang valid.",
      };
    }

    cursor += 46 + nameLen + extraLen + commentLen;

    // Tolak symlink UNIX
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      return {
        ok: false,
        code: "INVALID_ZIP_PATH",
        error: "Symbolic link di dalam paket skill tidak diizinkan.",
      };
    }

    // Tolak path traversal, backslash, path absolut, dan karakter NUL
    if (
      !name ||
      name.includes("\0") ||
      name.includes("\\") ||
      name.startsWith("/") ||
      /^[a-zA-Z]:/.test(name) ||
      name.includes(":") ||
      name.split("/").some((segment) => segment === ".." || segment === ".")
    ) {
      return {
        ok: false,
        code: "INVALID_ZIP_PATH",
        error: "Path berkas di dalam arsip ZIP tidak aman.",
      };
    }

    const normalizedName = name.toLowerCase();
    if (seenNames.has(normalizedName) || seenLocalOffsets.has(localHeaderOffset)) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Arsip ZIP mengandung entri duplikat dan ditolak.",
      };
    }
    seenNames.add(normalizedName);
    seenLocalOffsets.add(localHeaderOffset);

    // Lewati entri direktori
    if (name.endsWith("/")) {
      continue;
    }

    if (uncompressedSize > MAX_SINGLE_ENTRY_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Ukuran berkas di dalam arsip ZIP melebihi batas 10 MB.",
      };
    }

    declaredTotalUncompressed += uncompressedSize;
    if (declaredTotalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Total ukuran hasil ekstraksi arsip ZIP melebihi batas aman.",
      };
    }

    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      flags,
      crc32,
      nameBytes: new Uint8Array(nameBytes),
    });
  }

  const fileNames = entries.map((e) => e.name);
  const hasRootSkillMd = fileNames.includes("SKILL.md");

  if (!hasRootSkillMd) {
    return {
      ok: false,
      code: "MISSING_ROOT_SKILL_MD",
      error: "Paket ZIP wajib memiliki berkas SKILL.md di akar arsip.",
    };
  }

  // Pemeriksaan biner: ekstensi terlarang + inspeksi isi setiap berkas
  const detectedBinaries: string[] = [];
  let skillMdName: string | null = null;
  let actualTotalUncompressed = 0;

  for (const entry of entries) {
    if (hasForbiddenBinaryExtension(entry.name)) {
      detectedBinaries.push(entry.name);
      continue;
    }

    if (entry.localHeaderOffset + 30 > cdOffset) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Local header berkas di dalam arsip ZIP rusak.",
      };
    }

    if (view.getUint32(entry.localHeaderOffset, true) !== LOCAL_HEADER_SIGNATURE) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Penanda local header berkas ZIP tidak valid.",
      };
    }

    const localFlags = view.getUint16(entry.localHeaderOffset + 6, true);
    const localMethod = view.getUint16(entry.localHeaderOffset + 8, true);
    const localCrc32 = view.getUint32(entry.localHeaderOffset + 14, true);
    const localCompressedSize = view.getUint32(entry.localHeaderOffset + 18, true);
    const localUncompressedSize = view.getUint32(entry.localHeaderOffset + 22, true);
    const localNameLen = view.getUint16(entry.localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(entry.localHeaderOffset + 28, true);
    const localNameBytes = bytes.subarray(
      entry.localHeaderOffset + 30,
      entry.localHeaderOffset + 30 + localNameLen
    );
    const usesDataDescriptor = (entry.flags & 0x08) !== 0;
    const localNameMatches =
      localNameBytes.byteLength === entry.nameBytes.byteLength &&
      localNameBytes.every((byte, i) => byte === entry.nameBytes[i]);
    if (
      !localNameMatches ||
      localMethod !== entry.method ||
      (localFlags & 0x01) !== (entry.flags & 0x01) ||
      (!usesDataDescriptor &&
        (localCrc32 !== entry.crc32 ||
          localCompressedSize !== entry.compressedSize ||
          localUncompressedSize !== entry.uncompressedSize))
    ) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Local header arsip ZIP tidak cocok dengan direktori pusat dan ditolak.",
      };
    }
    const dataStart = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;

    if (dataEnd > cdOffset) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Rentang data berkas di dalam arsip ZIP tidak valid.",
      };
    }

    const rawSlice = bytes.subarray(dataStart, dataEnd);
    let contentBytes: Uint8Array;

    if (entry.method === 0) {
      contentBytes = rawSlice;
    } else {
      const inflated = await inflateRawBounded(
        rawSlice,
        MAX_SINGLE_ENTRY_UNCOMPRESSED_BYTES
      );
      if (!inflated.ok) {
        return {
          ok: false,
          code: "INVALID_ZIP",
          error: inflated.error,
        };
      }
      contentBytes = inflated.data;
    }

    actualTotalUncompressed += contentBytes.byteLength;
    if (actualTotalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        code: "INVALID_ZIP",
        error: "Total ukuran hasil ekstraksi arsip ZIP melebihi batas aman.",
      };
    }

    if (isBinaryContent(contentBytes)) {
      detectedBinaries.push(entry.name);
      continue;
    }

    if (entry.name === "SKILL.md") {
      const skillMdText = new TextDecoder("utf-8").decode(contentBytes);
      skillMdName = parseSkillNameFromFrontmatter(skillMdText);
    }
  }

  if (detectedBinaries.length > 0) {
    return {
      ok: false,
      code: "BINARY_NOT_ALLOWED",
      error: `Paket skill mengandung berkas biner yang dilarang (${detectedBinaries.join(", ")}) dan ditolak sebelum audit.`,
      detectedFiles: detectedBinaries,
    };
  }

  return {
    ok: true,
    value: {
      files: fileNames,
      skillMdName,
      totalUncompressedBytes: actualTotalUncompressed,
    },
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  const outBytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < outBytes.length; i += 1) {
    hex += outBytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}
