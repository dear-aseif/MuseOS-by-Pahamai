import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lib = readFileSync(
  new URL("../src/lib/landing/turnstile.ts", import.meta.url),
  "utf8"
);
const route = readFileSync(
  new URL("../src/app/api/landing-signups/route.ts", import.meta.url),
  "utf8"
);
const form = readFileSync(
  new URL("../src/components/landing-signup-form.tsx", import.meta.url),
  "utf8"
);
const config = readFileSync(
  new URL("../src/lib/server/csp.ts", import.meta.url),
  "utf8"
);
const page = readFileSync(
  new URL("../src/app/page.tsx", import.meta.url),
  "utf8"
);
const wrangler = readFileSync(
  new URL("../wrangler.jsonc", import.meta.url),
  "utf8"
);

describe("turnstile formulir publik", () => {
  test("verifikasi ke siteverify Cloudflare, gagal tertutup", () => {
    assert.match(lib, /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
    assert.match(lib, /configured: false, ok: true/);
    assert.match(lib, /token_kosong/);
    assert.match(lib, /reason: "jaringan"/);
    assert.match(lib, /AbortSignal\.timeout/);
  });

  test("route mewajibkan lolos bila secret terpasang, sebelum insert", () => {
    assert.match(route, /TURNSTILE_SECRET_KEY/);
    assert.match(route, /verifyTurnstileToken/);
    assert.ok(
      route.indexOf("verifyTurnstileToken") <
        route.indexOf('.from("landing_signups").insert'),
      "verifikasi harus sebelum insert"
    );
    assert.match(route, /status: 403/);
  });

  test("form merender widget hanya bila site key ada dan mengirim token", () => {
    // Site key datang sebagai prop dari server, bukan process.env klien:
    // nilai NEXT_PUBLIC_ di komponen klien tertanam saat build, jadi
    // variable runtime dashboard tidak akan sampai ke browser.
    assert.match(form, /turnstileSiteKey/);
    assert.doesNotMatch(form, /process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY/);
    assert.match(form, /turnstile_token/);
    assert.match(form, /render=explicit/);
    assert.match(form, /resetTurnstile/);
  });

  test("server membaca site key runtime dan wrangler menyimpannya", () => {
    assert.match(page, /readRuntimeEnvValue\(\s*"NEXT_PUBLIC_TURNSTILE_SITE_KEY"/);
    assert.match(page, /turnstileSiteKey=\{turnstileSiteKey\}/);
    assert.match(wrangler, /"NEXT_PUBLIC_TURNSTILE_SITE_KEY": "0x4AAAA/);
  });

  test("CSP hanya membuka challenges.cloudflare.com untuk Turnstile", () => {
    assert.match(config, /script-src[^"]*challenges\.cloudflare\.com/);
    assert.match(config, /frame-src[^"]*challenges\.cloudflare\.com/);
  });
});
