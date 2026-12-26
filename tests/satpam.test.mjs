import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_TOTAL_NEURONS,
  DAILY_LIMIT_NEURONS,
  estimateNeurons,
  parseSatpamLabel,
  rondaThreshold,
} from "../src/lib/server/satpam-core.ts";

describe("satpam shadow", () => {
  test("pagar total $1 dan sub-pagar harian sesuai spec", () => {
    assert.equal(BUDGET_TOTAL_NEURONS, 90909);
    assert.equal(DAILY_LIMIT_NEURONS, 2000);
    // $1 pada $0,011 per 1.000 Neurons
    assert.ok(Math.abs((BUDGET_TOTAL_NEURONS / 1000) * 0.011 - 1) < 0.001);
  });

  test("estimasi Neurons satu label kecil, tidak nol", () => {
    const n = estimateNeurons(500, 80);
    assert.ok(n >= 1 && n <= 12, `neurons=${n}`);
  });

  test("label JSON valid diterima, skema tertutup ditegakkan", () => {
    const ok = parseSatpamLabel(
      '{"target_agent":"sam","urgency":"mendesak","needs_wake":true,"reason":"disebut namanya"}'
    );
    assert.equal(ok.target_agent, "sam");
    assert.equal(ok.needs_wake, true);
    assert.equal(
      parseSatpamLabel(
        '{"target_agent":"orang_lain","urgency":"mendesak","needs_wake":true,"reason":"x"}'
      ),
      null
    );
    assert.equal(parseSatpamLabel("bukan json"), null);
    assert.equal(
      parseSatpamLabel('{"target_agent":"sam","urgency":"parah","needs_wake":true}'),
      null
    );
  });

  test("dedupe ronda per ambang 3, 15, 60 menit", () => {
    assert.equal(rondaThreshold(2.9), null);
    assert.equal(rondaThreshold(3), 3);
    assert.equal(rondaThreshold(14.9), 3);
    assert.equal(rondaThreshold(15), 15);
    assert.equal(rondaThreshold(59), 15);
    assert.equal(rondaThreshold(60), 60);
    assert.equal(rondaThreshold(600), 60);
  });
});
