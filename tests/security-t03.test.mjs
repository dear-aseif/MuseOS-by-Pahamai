import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// T-03 (audit Neon High 16 Des 2026): bypass persetujuan tugas berisiko.
// Perilaku database dibuktikan terhadap Postgres lokal saat perbaikan
// dibuat; tes ini mengunci keberadaan pengaman di route + migrasi agar
// tidak terhapus diam-diam pada perubahan berikutnya.
const webRoute = readFileSync(
  new URL(
    "../src/app/api/projects/[id]/tasks/[taskId]/route.ts",
    import.meta.url
  ),
  "utf8"
);
const agentRoute = readFileSync(
  new URL("../src/app/api/agent/tasks/[taskId]/route.ts", import.meta.url),
  "utf8"
);
const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261216000300_security_t03.sql",
    import.meta.url
  ),
  "utf8"
);

describe("T-03 gerbang persetujuan tugas berisiko", () => {
  test("Web PATCH: non-Owner tidak dapat mengubah risk_category", () => {
    assert.match(webRoute, /RISK_CATEGORY_FORBIDDEN/);
    assert.match(
      webRoute,
      /updates\.risk_category !== beforeTask\.risk_category/
    );
    assert.match(webRoute, /profile\.role !== "owner"/);
  });

  test("Web PATCH: non-Owner wajib approval belum terpakai sebelum done", () => {
    assert.match(webRoute, /has_unconsumed_task_approval/);
    assert.match(webRoute, /APPROVAL_REQUIRED/);
    // Update bersyarat anti-TOCTOU pada status + risk_category hasil cek.
    assert.match(webRoute, /\.eq\("status", beforeTask\.status\)/);
    assert.match(webRoute, /TASK_CHANGED/);
  });

  test("Agent PATCH: approval harus approved dan belum consumed", () => {
    assert.match(agentRoute, /\.is\("consumed_at", null\)/);
    assert.match(agentRoute, /taskRow\.status !== "done"/);
    assert.match(agentRoute, /\.eq\("status", taskRow\.status\)/);
    assert.match(agentRoute, /APPROVAL_REQUIRED/);
  });

  test("Migrasi: consumed_at, trigger tasks, konsumsi sekali pakai", () => {
    assert.match(migration, /add column if not exists consumed_at/);
    assert.match(migration, /trg_tasks_risk_approval_guard/);
    assert.match(migration, /before insert or update on public\.tasks/);
    assert.match(migration, /a\.consumed_at is null/);
    assert.match(migration, /set consumed_at = now\(\)/);
    assert.match(migration, /RISK_CATEGORY_FORBIDDEN/);
    assert.match(migration, /APPROVAL_REQUIRED/);
    // Sesi Owner dikecualikan, service_role (auth.uid() null) tidak.
    assert.match(
      migration,
      /v_is_owner_session := auth\.uid\(\) is not null and public\.is_owner\(\)/
    );
    // Kunci keputusan final hanya dilonggarkan untuk pengisian consumed_at.
    assert.match(migration, /old\.consumed_at is null/);
    assert.match(migration, /new\.consumed_at is not null/);
  });
});
