// Guardrails anti rahasia bocor untuk Konteks Bersama.
// Helper murni tanpa impor, supaya bisa dites unit.
// Memindai tulisan sebelum tersimpan, menolak pola rahasia yang jelas,
// dan tidak pernah mengembalikan nilai rahasianya, hanya jenisnya.

interface SecretPattern {
  kind: string;
  pattern: RegExp;
}

const PLACEHOLDER_VALUE =
  /^(jangan|tidak|belum|sudah|wajib|harus|tersimpan|diisi|owner|agent|contoh|placeholder|xxx+|\*+|<)/i;

const PATTERNS: SecretPattern[] = [
  {
    kind: "kunci privat (private key)",
    pattern: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/,
  },
  {
    kind: "token agent MuseOS",
    pattern: /\bmuseos_[A-Za-z0-9_-]{16,}/,
  },
  {
    kind: "kunci rahasia Supabase",
    pattern: /\bsb_secret_[A-Za-z0-9_-]{10,}/,
  },
  {
    kind: "URL berkredensial",
    // user:pass@host; nilai contoh literal pass/password/xxx dikecualikan.
    pattern:
      /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:(?!(?:pass|password|xxx+|\*+)@)[^\s/@]+@/i,
  },
  {
    kind: "token Bearer",
    pattern: /\bBearer\s+[A-Za-z0-9._\-+/=]{16,}/,
  },
  {
    kind: "kunci API",
    pattern:
      /\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|sbp_[A-Za-z0-9]{30,})/,
  },
  {
    kind: "token GitHub",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/,
  },
  {
    kind: "kunci akses AWS",
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    kind: "token Slack",
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  },
  {
    kind: "token JWT",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    kind: "penugasan token atau kunci API",
    pattern:
      /\b(?:api[_ ]?key|access[_ ]?token|auth[_ ]?token|refresh[_ ]?token|client[_ ]?secret|secret[_ ]?key|token)\s*[:=]\s*["']?[A-Za-z0-9._\-+/=]{16,}/i,
  },
  {
    kind: "rangkaian kredensial panjang",
    pattern:
      /\b(?:token|secret|kredensial|credential|kunci)\b[^\n]{0,40}?\b(?:[0-9a-fA-F]{40,}|[A-Za-z0-9+/]{40,}={0,2})\b/i,
  },
];

const PASSWORD_ASSIGNMENT =
  /\b(?:password|passwd|kata sandi|katasandi)\s*[:=]\s*["']?([^\s"']{4,})/gi;

/**
 * Mengembalikan jenis rahasia pertama yang ditemukan, atau null bila bersih.
 * Nilai rahasia tidak pernah dikembalikan.
 */
export function scanForSecrets(
  texts: Array<string | null | undefined>
): string | null {
  for (const text of texts) {
    if (!text) continue;
    for (const { kind, pattern } of PATTERNS) {
      if (pattern.test(text)) return kind;
    }
    PASSWORD_ASSIGNMENT.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PASSWORD_ASSIGNMENT.exec(text)) !== null) {
      const value = match[1];
      // R-01: awalan kata umum hanya placeholder bila tanpa angka/simbol,
      // agar sandi seperti ownerProd2026! tidak lolos sebagai prosa.
      if (
        PLACEHOLDER_VALUE.test(value) &&
        !/[0-9!@#$%^&*]/.test(value)
      ) {
        continue;
      }
      // Nilai kata biasa tanpa angka atau simbol lebih mirip prosa
      // daripada kata sandi sungguhan, kecuali sangat panjang.
      if (/[0-9!@#$%^&*_.\-]/.test(value) || value.length >= 12) {
        return "kata sandi";
      }
    }
  }
  return null;
}

export function secretGuardError(kind: string): string {
  return `Tulisan ditolak guardrails Konteks Bersama: terdeteksi pola ${kind}. Rahasia tidak pernah ditulis ke Konteks Bersama. Tulis ulang tanpa nilai rahasianya, cukup sebutkan tempat penyimpanannya.`;
}
