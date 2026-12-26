import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("R-03 token pemulihan dibersihkan dari URL", () => {
  const src = readSrc("../src/app/reset-password/reset-password-form.tsx");

  test("scrub memakai replaceState dan menghapus parameter sensitif", () => {
    assert.match(src, /window\.history\.replaceState/);
    for (const key of ["code", "token_hash", "access_token", "refresh_token"]) {
      assert.ok(src.includes(`"${key}"`), `parameter ${key} harus dibersihkan`);
    }
  });

  test("scrub dipanggil sesudah token dibaca, sebelum pertukaran sesi", () => {
    const scrubAt = src.indexOf("scrubSensitiveUrlParams();");
    const exchangeAt = src.indexOf("exchangeCodeForSession");
    const verifyAt = src.indexOf("verifyOtp");
    assert.ok(scrubAt > 0 && scrubAt < exchangeAt && scrubAt < verifyAt);
  });

  test("panjang sandi minimal config 8", () => {
    const config = readSrc("../supabase/config.toml");
    assert.match(config, /^minimum_password_length = 8$/m);
  });
});

describe("R-04 sisa kode", () => {
  test("fallback owner_only_write hanya pada 42703, error lain gagal tertutup", () => {
    const src = readSrc("../src/lib/agent-api/auth.ts");
    const guards = src.match(/error\.code === "42703"/g) ?? [];
    assert.equal(guards.length, 3);
    assert.ok(!src.includes("const channels = primaryChannelsRes.error\n    ? ("));
    assert.ok(!src.includes("const channelRow = primaryRes.error\n    ? ("));
  });

  test("race approval mengembalikan 409, bukan 500", () => {
    const src = readSrc("../src/app/api/approvals/[id]/decision/route.ts");
    assert.match(src, /if \(!updated && !updateError\) \{[\s\S]*?status: 409/);
    assert.match(src, /if \(updateError\) \{[\s\S]*?status: 500/);
  });
});
