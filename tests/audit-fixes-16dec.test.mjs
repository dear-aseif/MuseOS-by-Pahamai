import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  hashLandingIp,
  isJsonContentType,
  isOriginAllowed,
  LANDING_SIGNUP_GLOBAL_DAY_MAX,
  LANDING_SIGNUP_GLOBAL_HOUR_MAX,
  LANDING_SIGNUP_MAX_BODY_BYTES,
  readRequestBodyLimited,
} from "../src/lib/landing/signups.ts";
import { scanForSecrets } from "../src/lib/workspace/secret-guard.ts";
import { buildSentryEvent } from "../src/lib/server/sentry.ts";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const fakeAgentToken = `museos_${"a".repeat(64)}`;
const fakeJwt = `eyJ${"b".repeat(20)}.eyJ${"c".repeat(20)}.${"d".repeat(20)}`;

describe("S-01 form publik landing-signups", () => {
  test("batas global dan body sesuai kurasi", () => {
    assert.equal(LANDING_SIGNUP_GLOBAL_HOUR_MAX, 100);
    assert.equal(LANDING_SIGNUP_GLOBAL_DAY_MAX, 500);
    assert.equal(LANDING_SIGNUP_MAX_BODY_BYTES, 8 * 1024);
    const route = readSrc("../src/app/api/landing-signups/route.ts");
    assert.match(route, /LANDING_SIGNUP_GLOBAL_HOUR_MAX/);
    assert.match(route, /LANDING_SIGNUP_GLOBAL_DAY_MAX/);
    assert.match(route, /status: 429/);
    assert.match(route, /LANDING_IP_PEPPER/);
  });

  test("Content-Type wajib application/json", () => {
    assert.equal(isJsonContentType("application/json"), true);
    assert.equal(isJsonContentType("application/json; charset=utf-8"), true);
    assert.equal(isJsonContentType("text/plain"), false);
    assert.equal(isJsonContentType(null), false);
  });

  test("Origin bila hadir wajib se-host, absen diizinkan", () => {
    const base = "https://museos.example/api/landing-signups";
    assert.equal(isOriginAllowed(new Request(base, { method: "POST" })), true);
    assert.equal(
      isOriginAllowed(
        new Request(base, { method: "POST", headers: { Origin: "https://museos.example" } })
      ),
      true
    );
    assert.equal(
      isOriginAllowed(
        new Request(base, { method: "POST", headers: { Origin: "https://jahat.example" } })
      ),
      false
    );
    assert.equal(
      isOriginAllowed(
        new Request(base, { method: "POST", headers: { Origin: "null" } })
      ),
      false
    );
  });

  test("body di atas 8 KB ditolak sebelum parse, body normal lolos", async () => {
    const big = new Request("https://museos.example/api/landing-signups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ main_problem: "x".repeat(9000) }),
    });
    assert.deepEqual(await readRequestBodyLimited(big), { ok: false, tooLarge: true });

    const small = new Request("https://museos.example/api/landing-signups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Budi" }),
    });
    const read = await readRequestBodyLimited(small);
    assert.equal(read.ok, true);
    assert.equal(JSON.parse(read.text).name, "Budi");
  });

  test("hash IP: HMAC ber-pepper beda dari fallback dan dari SHA polos", async () => {
    const ip = "203.0.113.7";
    const plain = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip))
    ).toString("hex");
    const fallback = await hashLandingIp(ip);
    const peppered = await hashLandingIp(ip, "pepper-rahasia-server");
    const pepperedAgain = await hashLandingIp(ip, "pepper-rahasia-server");
    assert.match(fallback, /^[0-9a-f]{64}$/);
    assert.notEqual(fallback, plain);
    assert.notEqual(peppered, fallback);
    assert.notEqual(peppered, plain);
    assert.equal(peppered, pepperedAgain);
  });
});

describe("T-05 + R-02 pencarian global", () => {
  const search = readSrc("../src/lib/workspace/search.ts");

  test("pola .or membuang karakter pemisah PostgREST ,()\" dan *", () => {
    assert.match(search, /buildPostgrestOrIlikePattern/);
    assert.match(search, /replace\(\/\[,\(\)"\*\]\/g, ""\)/);
    // .or hanya memakai pola yang sudah dibersihkan (orPattern), bukan pattern mentah.
    assert.doesNotMatch(search, /\.or\(`title\.ilike\.\$\{pattern\}/);
    assert.match(search, /searchTasks\(supabase, q, orPattern/);
    assert.match(search, /searchContexts\(supabase, q, orPattern/);
  });

  test("pesan terhapus lunak disaring dari pencarian", () => {
    assert.match(search, /\.is\("deleted_at", null\)/);
  });
});

describe("S-06 matcher middleware", () => {
  test("/api/* selalu melewati middleware tanpa pengecualian ekstensi", () => {
    const middleware = readSrc("../src/middleware.ts");
    assert.match(middleware, /"\/api\/:path\*"/);
    assert.match(middleware, /\(\?!api\(\?:\/\|\$\)\|/);
  });
});

describe("S-07 redaksi log dan Sentry", () => {
  test("error-log menyaring museos_, JWT, email, dan Key Postgres", () => {
    const errorLog = readSrc("../src/lib/server/error-log.ts");
    assert.match(errorLog, /museos_\[A-Za-z0-9_-\]\{8,\}/);
    assert.match(errorLog, /REDACTED_JWT/);
    assert.match(errorLog, /REDACTED_EMAIL/);
    assert.match(errorLog, /Key \(\[REDACTED\]\)=\(\[REDACTED\]\)/);
    assert.match(errorLog, /sb_secret_/);
  });

  test("event Sentry tidak membawa token, JWT, email, atau nilai Key", () => {
    const event = buildSentryEvent({
      source: "other",
      route: "/api/landing-signups",
      message: `gagal ${fakeAgentToken} ${fakeJwt} user@contoh.id Key (email)=(user@contoh.id) postgres://u:p@host/db`,
      statusCode: 500,
    });
    const serialized = JSON.stringify(event);
    assert.equal(serialized.includes(fakeAgentToken), false);
    assert.equal(serialized.includes(fakeJwt), false);
    assert.equal(serialized.includes("user@contoh.id"), false);
    assert.equal(serialized.includes("postgres://u:p@"), false);
    assert.match(serialized, /REDACTED/);
  });

  test("pengiriman Sentry https saja, timeout, dan waitUntil", () => {
    const sentry = readSrc("../src/lib/server/sentry.ts");
    assert.match(sentry, /u\.protocol !== "https:"/);
    assert.match(sentry, /AbortSignal\.timeout\(3000\)/);
    assert.match(sentry, /waitUntil\(sending\)/);
  });
});

describe("R-01 secret-guard Konteks Bersama", () => {
  test("token museos_ tanpa kata Bearer ditolak", () => {
    assert.ok(scanForSecrets([`catatan token ${fakeAgentToken} untuk agent`]));
  });

  test("kunci sb_secret_ ditolak", () => {
    assert.ok(scanForSecrets([`kuncinya sb_secret_${"e".repeat(24)}`]));
  });

  test("URL berkredensial ditolak, URL biasa dan contoh placeholder lolos", () => {
    assert.ok(scanForSecrets(["sambung ke postgres://admin:SandiKuat99@db.contoh.id:5432/app"]));
    assert.equal(scanForSecrets(["lihat https://museos.example.com/context"]), null);
    assert.equal(scanForSecrets(["formatnya https://user:pass@host"]), null);
  });

  test("sandi berawalan kata umum tetap ditolak, prosa placeholder lolos", () => {
    assert.ok(scanForSecrets(["password: ownerProd2026!"]));
    assert.equal(
      scanForSecrets(["password: jangan pernah ditulis ke konteks bersama"]),
      null
    );
  });
});
