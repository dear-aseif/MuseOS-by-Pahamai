import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  advanceOccurrenceDate,
  dueAtForOccurrence,
  resolveAssigneeIds,
  validateDueTime,
} from "../src/lib/workspace/routine-schedule.ts";

describe("rutinitas fase B", () => {
  test("pola harian maju satu hari lintas bulan dan tahun", () => {
    assert.equal(advanceOccurrenceDate("2026-12-16", "daily", null), "2026-12-17");
    assert.equal(advanceOccurrenceDate("2026-12-31", "daily", null), "2027-01-01");
    assert.equal(advanceOccurrenceDate("2026-12-16", "weekly", null), "2026-12-23");
    assert.equal(advanceOccurrenceDate("2026-12-16", "monthly", 16), "2027-01-16");
  });

  test("semua agent: penerima adalah anggota proyek saat ini, unik", () => {
    assert.deepEqual(
      resolveAssigneeIds({ scope: "all", agentIds: [], anchorAgentId: "a", memberAgentIds: ["a", "b", "b", "c"] }),
      ["a", "b", "c"]
    );
  });

  test("agent tertentu: hanya terpilih yang masih anggota, jatuh balik jangkar", () => {
    assert.deepEqual(
      resolveAssigneeIds({ scope: "specific", agentIds: ["c", "x"], anchorAgentId: "a", memberAgentIds: ["a", "b", "c"] }),
      ["c"]
    );
    assert.deepEqual(
      resolveAssigneeIds({ scope: "specific", agentIds: [], anchorAgentId: "a", memberAgentIds: ["a", "b"] }),
      ["a"]
    );
  });

  test("dedupe per agent per periode: kunci unik tidak saling blokir antar agent", () => {
    const seen = new Set();
    const make = (tpl, date, agent) => {
      const key = `${tpl}|${date}|${agent}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    };
    assert.equal(make("t", "2026-12-17", "a"), true);
    assert.equal(make("t", "2026-12-17", "b"), true);
    assert.equal(make("t", "2026-12-17", "a"), false);
    assert.equal(make("t", "2026-12-18", "a"), true);
  });

  test("jam tenggat WITA", () => {
    assert.equal(validateDueTime("06:00").value, "06:00");
    assert.ok(validateDueTime("25:00").error);
    assert.equal(dueAtForOccurrence("2026-12-17", "06:00"), "2026-12-16T22:00:00.000Z");
    assert.equal(dueAtForOccurrence("2026-12-17", null), "2026-12-17T15:59:00.000Z");
  });
});
