import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { scanForSecrets } from "../src/lib/workspace/secret-guard.ts";

describe("guardrails anti rahasia bocor Konteks Bersama", () => {
  test("pola rahasia jelas ditolak, hanya jenisnya yang kembali", () => {
    const cases = [
      "Authorization: Bearer abcdef0123456789ABCDEF0123456789",
      "kunci cadangannya sk-proj-abcdefghijklmnopqrstuvwxyz0123456789",
      "token github ghp_abcdefghijklmnopqrstuvwxyz0123456789abcd",
      "akses AKIAIOSFODNN7EXAMPLE untuk server",
      "bot slack xoxb-1234567890-abcdefghij",
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123",
      "-----BEGIN OPENSSH PRIVATE KEY-----",
      "password=rahasia123",
      "kata sandi: KucingTerbang99",
      "api_key = abcdef0123456789ABCDEF",
      "token operator: 0123456789abcdef0123456789abcdef01234567",
    ];
    for (const text of cases) {
      const kind = scanForSecrets([text]);
      assert.ok(kind, `harusnya terdeteksi: ${text.slice(0, 30)}`);
    }
  });

  test("prosa Indonesia normal lolos", () => {
    assert.equal(
      scanForSecrets([
        "Keputusan penting wajib ditulis ke Konteks Bersama oleh agent yang memutuskan. Token, kata sandi, dan kunci tidak pernah ditulis di sini. Password Owner tersimpan di tempatnya sendiri dan tidak dibagikan lewat chat.",
      ]),
      null
    );
    assert.equal(
      scanForSecrets(["password: jangan pernah ditulis ke konteks bersama"]),
      null
    );
  });

  test("UUID, URL, dan hash commit lolos", () => {
    assert.equal(
      scanForSecrets([
        "Tugas 82b23df1-9416-4184-b357-f4a30497a4c0 selesai, bukti di https://museos.example.com/context dan commit 52c0b2e, hash penuh 0123456789abcdef0123456789abcdef01234567.",
      ]),
      null
    );
  });
});
