import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildAppCsp,
  generateCspNonce,
  VM_MONITOR_CSP,
} from "../src/lib/server/csp.ts";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("CSP nonce aplikasi", () => {
  test("script-src dan style-src produksi tanpa unsafe-inline", () => {
    const csp = buildAppCsp("nonceuji123");
    assert.match(csp, /script-src 'self' 'nonce-nonceuji123' https:\/\/challenges\.cloudflare\.com;/);
    assert.match(csp, /style-src 'self' 'nonce-nonceuji123';/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-eval/);
    // Atribut style React tetap jalan lewat style-src-attr saja.
    assert.match(csp, /style-src-attr 'unsafe-inline'/);
    assert.match(csp, /img-src 'self' data: blob:/);
    assert.doesNotMatch(csp, /img-src[^;]*https:/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /frame-src 'self' https:\/\/challenges\.cloudflare\.com/);
  });

  test("nonce acak dan tidak berulang", () => {
    const a = generateCspNonce();
    const b = generateCspNonce();
    assert.ok(a.length >= 20);
    assert.notEqual(a, b);
  });

  test("middleware memasang nonce, layout memakainya, halaman publik dinamis", () => {
    const middleware = readSrc("../src/middleware.ts");
    assert.match(middleware, /generateCspNonce/);
    assert.match(middleware, /buildAppCsp/);
    const session = readSrc("../src/lib/supabase/middleware.ts");
    assert.match(session, /request\.headers\.set\("x-nonce"/);
    assert.match(session, /response\.headers\.set\("Content-Security-Policy"/);
    const layout = readSrc("../src/app/layout.tsx");
    assert.match(layout, /headers\(\)\)\.get\("x-nonce"\)/);
    assert.match(layout, /<script nonce=\{nonce\}/);
    for (const page of ["login", "syarat", "privasi"]) {
      assert.match(
        readSrc(`../src/app/${page}/page.tsx`),
        /export const dynamic = "force-dynamic"/,
        page
      );
    }
  });

  test("next.config tidak lagi memasang CSP aplikasi statis unsafe-inline", () => {
    const config = readSrc("../next.config.ts");
    // Sisa unsafe-inline di config hanya milik CSP khusus /brand.
    const brandSection = config.slice(config.indexOf("brandSecurityHeaders"));
    assert.match(brandSection, /unsafe-inline/);
    const appSection = config.slice(0, config.indexOf("brandSecurityHeaders"));
    assert.doesNotMatch(appSection, /script-src[^"]*unsafe-inline/);
    assert.doesNotMatch(appSection, /style-src[^"]*unsafe-inline/);
    assert.match(config, /\/api\/vm-monitor/);
    assert.match(config, /\/app-preview/);
    assert.match(config, /SAMEORIGIN/);
  });

  test("pengecualian frame-ancestors 'self' hanya aktif untuk rute /app-preview", () => {
    const defaultCsp = buildAppCsp("nonceuji123");
    assert.match(defaultCsp, /frame-ancestors 'none'/);
    assert.doesNotMatch(defaultCsp, /frame-ancestors 'self'/);

    const previewCsp = buildAppCsp("nonceuji123", false, {
      allowSameOriginFrame: true,
    });
    assert.match(previewCsp, /frame-ancestors 'self'/);
    assert.doesNotMatch(previewCsp, /frame-ancestors 'none'/);

    const middleware = readSrc("../src/middleware.ts");
    assert.match(middleware, /pathname === "\/app-preview"/);
    assert.match(middleware, /allowSameOriginFrame:\s*isAppPreview/);
  });
});

describe("CSP dan iframe Monitor VM", () => {
  test("CSP monitor mengunci jalur keluar dan frame hanya sendiri", () => {
    assert.match(VM_MONITOR_CSP, /default-src 'none'/);
    assert.match(VM_MONITOR_CSP, /connect-src 'self'/);
    assert.match(VM_MONITOR_CSP, /frame-ancestors 'self'/);
    assert.match(VM_MONITOR_CSP, /form-action 'none'/);
    assert.doesNotMatch(VM_MONITOR_CSP, /https:/);
  });

  test("route proksi memasang CSP monitor, iframe tanpa referrer", () => {
    const route = readSrc("../src/app/api/vm-monitor/[[...path]]/route.ts");
    assert.match(route, /VM_MONITOR_CSP/);
    const page = readSrc("../src/app/(workspace)/agents/[slug]/page.tsx");
    assert.match(page, /referrerPolicy="no-referrer"/);
  });
});

describe("migrasi pencabutan grant berlebih", () => {
  test("revoke TRUNCATE/TRIGGER/REFERENCES dari anon dan authenticated", () => {
    const sql = readSrc(
      "../supabase/migrations/20261219000200_revoke_anon_excess_grants.sql"
    );
    assert.match(sql, /revoke truncate, trigger, references\s+on all tables in schema public from anon;/);
    assert.match(sql, /revoke truncate, trigger, references\s+on all tables in schema public from authenticated;/);
    assert.match(sql, /alter default privileges in schema public/);
    assert.doesNotMatch(sql, /from service_role/);
  });
});
