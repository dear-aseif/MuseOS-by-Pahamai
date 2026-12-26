import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildVmMonitorAgentActionUrl,
  buildVmMonitorUpstreamUrl,
  isValidVmMonitorAgentSlug,
} from "../src/lib/server/vm-monitor.ts";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("VM monitor per-agent URL helper", () => {
  test("validasi slug menerima [a-z0-9_-]+ dan menolak karakter lain", () => {
    for (const valid of ["elsa", "deva", "sam", "raka-t52", "agent_01"]) {
      assert.equal(isValidVmMonitorAgentSlug(valid), true, `slug valid: ${valid}`);
    }
    for (const invalid of ["", "Elsa", "../elsa", "a/b", "a?k=1", "a b", "elsa.1"]) {
      assert.equal(
        isValidVmMonitorAgentSlug(invalid),
        false,
        `slug tidak valid: ${invalid}`
      );
    }
  });

  test("buildVmMonitorAgentActionUrl membangun URL /summary dan /refresh dengan kunci dari VM_MONITOR_URL", () => {
    const base = "https://vm-monitor.pahamai.workers.dev/?k=kunci-master-123";

    const summaryUrl = buildVmMonitorAgentActionUrl(base, "elsa", "summary");
    assert.ok(summaryUrl);
    const parsedSummary = new URL(summaryUrl);
    assert.equal(parsedSummary.origin, "https://vm-monitor.pahamai.workers.dev");
    assert.equal(parsedSummary.pathname, "/summary");
    assert.equal(parsedSummary.searchParams.get("agent"), "elsa");
    assert.equal(parsedSummary.searchParams.get("k"), "kunci-master-123");

    const refreshUrl = buildVmMonitorAgentActionUrl(base, "deva", "refresh");
    assert.ok(refreshUrl);
    const parsedRefresh = new URL(refreshUrl);
    assert.equal(parsedRefresh.pathname, "/refresh");
    assert.equal(parsedRefresh.searchParams.get("agent"), "deva");
    assert.equal(parsedRefresh.searchParams.get("k"), "kunci-master-123");
  });

  test("buildVmMonitorAgentActionUrl mempertahankan base path dan menolak input tidak valid", () => {
    const withBasePath = buildVmMonitorAgentActionUrl(
      "https://monitor.example/panel?k=rahasia",
      "sam",
      "summary"
    );
    assert.ok(withBasePath);
    const parsed = new URL(withBasePath);
    assert.equal(parsed.pathname, "/panel/summary");
    assert.equal(parsed.searchParams.get("agent"), "sam");
    assert.equal(parsed.searchParams.get("k"), "rahasia");

    assert.equal(
      buildVmMonitorAgentActionUrl("https://monitor.example/?k=x", "../sam", "summary"),
      null
    );
    assert.equal(
      buildVmMonitorAgentActionUrl("http://monitor.example/?k=x", "sam", "summary"),
      null
    );
    assert.equal(
      buildVmMonitorAgentActionUrl("https://monitor.example/?k=x", "sam", "other"),
      null
    );
  });

  test("proksi detail /api/vm-monitor?agent=<slug> meneruskan agent dan menjaga kunci upstream", () => {
    const detailUrl = buildVmMonitorUpstreamUrl(
      "https://vm-monitor.pahamai.workers.dev/?k=kunci-master",
      [],
      new URLSearchParams("agent=elsa&k=palsu")
    );
    assert.ok(detailUrl);
    const parsed = new URL(detailUrl);
    assert.equal(parsed.pathname, "/");
    assert.equal(parsed.searchParams.get("agent"), "elsa");
    assert.equal(parsed.searchParams.get("k"), "kunci-master");
  });
});

describe("VM monitor per-agent wiring & keamanan", () => {
  test("route /api/vm-monitor/agent/[slug] khusus owner, validasi slug, tidak duplikasi env", () => {
    const route = readSrc("../src/app/api/vm-monitor/agent/[slug]/route.ts");
    assert.match(route, /status:\s*401/);
    assert.match(route, /status:\s*403/);
    assert.match(route, /status:\s*400/);
    assert.match(route, /status:\s*503/);
    assert.match(route, /status:\s*502/);
    assert.match(route, /private, no-store/);
    assert.match(route, /getVmMonitorUrl/);
    assert.match(route, /buildVmMonitorAgentActionUrl/);
    assert.doesNotMatch(route, /process\.env\.VM_MONITOR_URL/);
  });

  test("komponen panel memuat data-testid wajib dan tidak menyentuh env kunci", () => {
    const panel = readSrc("../src/components/agent-vm-monitor-panel.tsx");
    assert.match(panel, /data-testid="agent-vm-monitor-panel"/);
    assert.match(panel, /data-testid="agent-vm-monitor-status"/);
    assert.match(panel, /data-testid="agent-vm-monitor-score"/);
    assert.match(panel, /data-testid="agent-vm-monitor-refresh"/);
    assert.doesNotMatch(panel, /process\.env/);
  });

  test("halaman detail agent memakai panel per-agent dan tautan /api/vm-monitor?agent=", () => {
    const page = readSrc("../src/app/(workspace)/agents/[slug]/page.tsx");
    assert.match(page, /AgentVmMonitorPanel/);
    assert.match(page, /\/api\/vm-monitor\?agent=/);
    assert.doesNotMatch(page, /agent-vm-monitor-frame/);
    assert.doesNotMatch(page, /halaman monitor gabungan/);
  });
});
