import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateSkillZipPackage } from "../src/lib/workspace/skill-zip.ts";
import {
  buildVmMonitorUpstreamUrl,
  rewriteVmMonitorHtml,
} from "../src/lib/server/vm-monitor.ts";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Bangun ZIP STORE minimal; localName boleh beda dari nama Central Directory
// untuk mensimulasikan polyglot parser differential.
function buildZip(entries) {
  const enc = new TextEncoder();
  const chunks = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = enc.encode(entry.name);
    const localName = enc.encode(entry.localName ?? entry.name);
    const data = enc.encode(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true); // STORE
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, localName.length, true);
    chunks.push(new Uint8Array(local.buffer), localName, data);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(10, 0, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += 30 + localName.length + data.length;
  }
  const cdSize = centrals.reduce((sum, c) => sum + c.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, offset, true);
  const all = [...chunks, ...centrals, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(all.reduce((sum, c) => sum + c.length, 0));
  let pos = 0;
  for (const chunk of all) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

const skillMd = { name: "SKILL.md", data: "---\nname: uji\n---\nIsi skill.\n" };

describe("S-10 validasi ZIP skill", () => {
  test("paket normal lolos", async () => {
    const result = await validateSkillZipPackage(buildZip([skillMd]));
    assert.equal(result.ok, true);
  });

  test("nama Local Header beda dari Central Directory ditolak (polyglot)", async () => {
    const result = await validateSkillZipPackage(
      buildZip([skillMd, { name: "aman.txt", localName: "jahat.exe", data: "x" }])
    );
    assert.equal(result.ok, false);
  });

  test("entri duplikat ditolak, termasuk beda huruf besar/kecil", async () => {
    const dup = await validateSkillZipPackage(buildZip([skillMd, skillMd]));
    assert.equal(dup.ok, false);
    const dupCase = await validateSkillZipPackage(
      buildZip([skillMd, { name: "skill.md", data: "x" }])
    );
    assert.equal(dupCase.ok, false);
  });

  test("prefix drive Windows dan titik dua ditolak", async () => {
    const drive = await validateSkillZipPackage(
      buildZip([skillMd, { name: "C:/jahat.txt", data: "x" }])
    );
    assert.equal(drive.ok, false);
    const ads = await validateSkillZipPackage(
      buildZip([skillMd, { name: "file.txt:stream", data: "x" }])
    );
    assert.equal(ads.ok, false);
  });

  test("writePromise inflate ditangani catch-nya", () => {
    assert.match(readSrc("../src/lib/workspace/skill-zip.ts"), /writePromise\.catch/);
  });
});

describe("S-10 approval skill_install", () => {
  test("decision revision_requested ditolak untuk skill_install", () => {
    const route = readSrc("../src/app/api/approvals/[id]/decision/route.ts");
    assert.match(route, /category === "skill_install" && decision === "revision_requested"/);
  });

  test("PATCH revisi ditolak untuk dan menuju skill_install", () => {
    const route = readSrc("../src/app/api/approvals/[id]/route.ts");
    assert.match(route, /existing\.category === "skill_install"/);
    assert.match(route, /category === "skill_install"/);
  });

  test("migrasi mengunci di level DB", () => {
    const sql = readSrc("../supabase/migrations/20261216000600_security_s10_s13.sql");
    assert.match(sql, /guard_skill_install_approval/);
    assert.match(sql, /revision_requested/);
  });
});

describe("S-13 CSP, avatar, VM monitor", () => {
  test("CSP img-src tanpa https, ada object-src none dan frame-src self", () => {
    // CSP aplikasi kini dibangun middleware dengan nonce (csp.ts).
    const config = readSrc("../src/lib/server/csp.ts");
    assert.match(config, /img-src 'self' data: blob:/);
    assert.doesNotMatch(config, /img-src[^"]*https:/);
    assert.match(config, /object-src 'none'/);
    assert.match(config, /frame-src 'self'/);
  });

  test("komponen avatar hanya memuat /api/avatars/", () => {
    const avatar = readSrc("../src/components/ui/avatar.tsx");
    assert.match(avatar, /\\\/api\\\/avatars\\\//);
  });

  test("migrasi mengunci avatar_url internal", () => {
    const sql = readSrc("../supabase/migrations/20261216000600_security_s10_s13.sql");
    assert.match(sql, /users_avatar_url_internal_only/);
  });

  test("halaman agent tidak lagi menyuntikkan URL monitor berkunci", () => {
    const page = readSrc("../src/app/(workspace)/agents/[slug]/page.tsx");
    assert.doesNotMatch(page, /vmMonitorUrl/);
    assert.match(page, /\/api\/vm-monitor/);
  });

  test("proksi: query kunci upstream menang, subpath traversal dibuang", () => {
    const url = buildVmMonitorUpstreamUrl(
      "https://monitor.example/panel?key=rahasia",
      ["..", "data"],
      new URLSearchParams("key=timpa&x=1")
    );
    const parsed = new URL(url);
    assert.equal(parsed.pathname, "/panel/data");
    assert.equal(parsed.searchParams.get("key"), "rahasia");
    assert.equal(parsed.searchParams.get("x"), "1");
  });

  test("rewrite HTML membuang origin dan query berkunci dari DOM", () => {
    const html =
      '<html><head><title>m</title></head><body><a href="https://monitor.example/panel?key=rahasia">x</a></body></html>';
    const out = rewriteVmMonitorHtml(html, "https://monitor.example/panel?key=rahasia");
    assert.doesNotMatch(out, /rahasia/);
    assert.doesNotMatch(out, /monitor\.example/);
    assert.match(out, /<base href="\/api\/vm-monitor\/">/);
  });
});
