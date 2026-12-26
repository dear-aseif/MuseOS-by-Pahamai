import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSentryEvent } from "../src/lib/server/sentry.ts";

const src = readFileSync(
  new URL("../src/lib/server/sentry.ts", import.meta.url),
  "utf8"
);

describe("sentry payload", () => {
  test("field sensitif tetap dilarang di sentry.ts, detail tersaring diperbolehkan", () => {
    assert.doesNotMatch(src, /user_id|agent_id|request|cookies/);
    assert.match(src, /tags:\s*\{\s*source/);
    assert.match(src, /fingerprint:/);
  });

  test("extra.detail diredaksi ulang dan dipotong maksimal 1000 karakter", () => {
    const longNoise = "x".repeat(1200);
    const event = buildSentryEvent({
      source: "web_api",
      route: "/api/projects",
      message: "Gagal simpan password=rahasia123",
      detail: `method=POST | route=/api/projects | authorization=BearerAbc123 | secret=mysecret99 | api_key=key_12345 | token=tok_999 | Key (email)=(owner@contoh.id) | ${longNoise}`,
      statusCode: 500,
    });

    assert.ok(event.extra?.detail);
    assert.ok(event.extra.detail.length <= 1000);
    assert.equal(event.extra.detail.includes("BearerAbc123"), false);
    assert.equal(event.extra.detail.includes("mysecret99"), false);
    assert.equal(event.extra.detail.includes("key_12345"), false);
    assert.equal(event.extra.detail.includes("tok_999"), false);
    assert.equal(event.extra.detail.includes("owner@contoh.id"), false);
    assert.match(event.extra.detail, /authorization=\[REDACTED\]/i);
    assert.match(event.extra.detail, /secret=\[REDACTED\]/i);
    assert.match(event.extra.detail, /api_key=\[REDACTED\]/i);
    assert.match(event.extra.detail, /token=\[REDACTED\]/i);
    assert.match(event.extra.detail, /Key \(\[REDACTED\]\)=\(\[REDACTED\]\)/);
    assert.equal(event.message.formatted.includes("rahasia123"), false);
  });

  test("tanpa extra.detail bila detail kosong atau tidak dikirim", () => {
    const evNull = buildSentryEvent({
      source: "other",
      route: "/api/health",
      message: "Error uji",
      detail: null,
      statusCode: 500,
    });
    assert.equal("extra" in evNull, false);

    const evEmpty = buildSentryEvent({
      source: "other",
      route: "/api/health",
      message: "Error uji",
      detail: "   ",
      statusCode: 500,
    });
    assert.equal("extra" in evEmpty, false);
  });

  test("fingerprint stabil tersusun dari source, route, dan message <= 200 karakter", () => {
    const longMsg = "A".repeat(350);
    const event = buildSentryEvent({
      source: "agent_api",
      route: "/api/agent/messages",
      message: longMsg,
      statusCode: 502,
    });

    assert.ok(Array.isArray(event.fingerprint));
    assert.equal(event.fingerprint.length, 3);
    assert.equal(event.fingerprint[0], "agent_api");
    assert.equal(event.fingerprint[1], "/api/agent/messages");
    assert.equal(event.fingerprint[2].length, 200);
  });
});
