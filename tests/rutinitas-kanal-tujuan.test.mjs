import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRoutineRunHref,
  normalizeRoutineKind,
  normalizeRoutineRunStatus,
  resolveRoutineRunDisplayStatus,
  ROUTINE_RUN_OVERDUE_MS,
  validateOutputChannelSlug,
} from "../src/lib/workspace/routine-schedule.ts";

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("rutinitas kanal tujuan & riwayat hasil", () => {
  test("normalisasi jenis rutinitas dan status riwayat", () => {
    assert.equal(normalizeRoutineKind("pesan"), "pesan");
    assert.equal(normalizeRoutineKind("tugas"), "tugas");
    assert.equal(normalizeRoutineKind("lain"), "tugas");
    assert.equal(normalizeRoutineKind(undefined), "tugas");

    assert.equal(normalizeRoutineRunStatus("terkirim"), "terkirim");
    assert.equal(normalizeRoutineRunStatus("gagal"), "gagal");
    assert.equal(normalizeRoutineRunStatus("menunggu"), "menunggu");
    assert.equal(normalizeRoutineRunStatus("lain"), "menunggu");
  });

  test("validasi slug kanal tujuan", () => {
    assert.deepEqual(validateOutputChannelSlug(null), {
      value: null,
      error: null,
    });
    assert.deepEqual(validateOutputChannelSlug(""), {
      value: null,
      error: null,
    });
    assert.deepEqual(validateOutputChannelSlug(" Umum "), {
      value: "umum",
      error: null,
    });
    assert.deepEqual(validateOutputChannelSlug("ruang-umum"), {
      value: "ruang-umum",
      error: null,
    });
    assert.ok(validateOutputChannelSlug("kanal tidak valid!").error);
    assert.ok(validateOutputChannelSlug(123).error);
  });

  test("status tampilan menghitung Tidak terkirim saat menunggu lewat 2 jam", () => {
    const scheduled = "2026-12-18T23:00:00.000Z"; // 19 Des 2026 07:00 WITA
    const scheduledMs = Date.parse(scheduled);

    assert.equal(
      resolveRoutineRunDisplayStatus("menunggu", scheduled, scheduledMs - 60_000),
      "menunggu"
    );
    assert.equal(
      resolveRoutineRunDisplayStatus(
        "menunggu",
        scheduled,
        scheduledMs + ROUTINE_RUN_OVERDUE_MS
      ),
      "menunggu"
    );
    assert.equal(
      resolveRoutineRunDisplayStatus(
        "menunggu",
        scheduled,
        scheduledMs + ROUTINE_RUN_OVERDUE_MS + 1
      ),
      "tidak_terkirim"
    );
    assert.equal(
      resolveRoutineRunDisplayStatus(
        "terkirim",
        scheduled,
        scheduledMs + ROUTINE_RUN_OVERDUE_MS + 60_000
      ),
      "terkirim"
    );
    assert.equal(
      resolveRoutineRunDisplayStatus(
        "gagal",
        scheduled,
        scheduledMs + ROUTINE_RUN_OVERDUE_MS + 60_000
      ),
      "gagal"
    );
  });

  test("tautan riwayat hasil mengarah ke kanal tujuan dan anchor pesan", () => {
    assert.equal(buildRoutineRunHref("umum", null), "/channels/umum");
    assert.equal(
      buildRoutineRunHref("umum", "msg-123"),
      "/channels/umum#msg-msg-123"
    );
    assert.equal(buildRoutineRunHref("", "msg-123"), null);
    assert.equal(buildRoutineRunHref(null, null), null);
  });

  test("spawn jenis pesan hanya membuat routine_runs, bukan tugas", () => {
    const src = readSrc("../src/lib/workspace/templates.ts");
    const pesanBranchStart = src.indexOf('if (template.routine_kind === "pesan")');
    const tasksBranchStart = src.indexOf("const memberAgentIds = await fetchProjectMemberAgentIds");
    assert.ok(pesanBranchStart > 0 && tasksBranchStart > pesanBranchStart);
    const pesanBranch = src.slice(pesanBranchStart, tasksBranchStart);
    assert.match(pesanBranch, /\.from\("routine_runs"\)/);
    assert.ok(!pesanBranch.includes('.from("tasks")'));
  });

  test("UI rutinitas tidak memakai em dash dan mempertahankan Laporan Harian", () => {
    const managerSrc = readSrc("../src/components/templates-manager.tsx");
    const pageSrc = readSrc("../src/app/(workspace)/rutinitas/page.tsx");
    assert.ok(!managerSrc.includes("—"), "templates-manager.tsx tidak boleh mengandung em dash");
    assert.ok(!pageSrc.includes("—"), "rutinitas/page.tsx tidak boleh mengandung em dash");
    assert.ok(pageSrc.includes('data-testid="routine-bawaan-laporan-harian"'));
    assert.ok(managerSrc.includes("Riwayat Hasil"));
    assert.ok(managerSrc.includes("Tidak terkirim"));
  });

  test("migrasi routine_runs menerapkan RLS dan mencabut grant anon/public", () => {
    const sql = readSrc(
      "../supabase/migrations/20261219000100_rutinitas_kanal_tujuan.sql"
    );
    assert.match(sql, /alter table public\.routine_runs enable row level security/i);
    assert.match(sql, /revoke all on public\.routine_runs from public, anon/i);
    assert.match(sql, /check \(routine_kind in \('pesan', 'tugas'\)\)/i);
    assert.match(sql, /check \(status in \('terkirim', 'gagal', 'menunggu'\)\)/i);
  });
});
