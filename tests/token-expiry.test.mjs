import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  isAgentTokenExpired,
  normalizeExpiresInDaysInput,
} from "../src/lib/agent-api/tokens.ts";

describe("masa berlaku token agent wajib", () => {
  test("token baru wajib 30 atau 90 hari", () => {
    assert.deepEqual(normalizeExpiresInDaysInput(30), {
      expiresInDays: 30,
      error: null,
    });
    assert.deepEqual(normalizeExpiresInDaysInput(90), {
      expiresInDays: 90,
      error: null,
    });
  });

  test("tanpa batas, kosong, dan nilai lain ditolak untuk token baru", () => {
    for (const raw of [null, undefined, 0, 7, 365, "90", ""]) {
      const result = normalizeExpiresInDaysInput(raw);
      assert.ok(result.error, `harusnya ditolak: ${String(raw)}`);
    }
  });

  test("token lama tanpa batas tetap dihormati sebagai masa tenggang", () => {
    assert.equal(isAgentTokenExpired(null), false);
    assert.equal(isAgentTokenExpired(undefined), false);
  });

  test("token yang melewati tanggal kedaluwarsa ditolak", () => {
    const now = new Date("2026-12-19T00:00:00.000Z");
    assert.equal(isAgentTokenExpired("2026-12-18T00:00:00.000Z", now), true);
    assert.equal(isAgentTokenExpired("2027-03-19T00:00:00.000Z", now), false);
  });
});
