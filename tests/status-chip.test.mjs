import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { TASK_STATUS_TOKENS } from "../src/lib/design-tokens.ts";

describe("warna status tugas", () => {
  test("tiap status punya warna sendiri, tidak oranye semua", () => {
    const tone = Object.fromEntries(TASK_STATUS_TOKENS.map((s) => [s.status, s.tone]));
    assert.equal(tone.overdue, "danger");
    assert.equal(tone.todo, "neutral");
    assert.equal(tone.in_progress, "info");
    assert.equal(tone.in_review, "warning");
    assert.equal(tone.done, "success");
    assert.equal(tone.active, "success");
    assert.equal(tone.urgent, "danger");
  });
});
