import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  canArchiveGeneralChannel,
  compareSortOrder,
  computeNextSortOrder,
  isMissingColumnError,
  isSidebarOrderSection,
  isSystemChannelSlug,
  reorderIdsByTarget,
  validateChannelSectionOrder,
  validateRoutinesSectionOrder,
} from "../src/lib/workspace/sidebar-order.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) =>
  fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Sidebar homepage rapi, hapus kanal jadi arsip, dan drag susun ulang", () => {
  test("kanal bawaan sistem tidak boleh diarsipkan, kanal buatan di UMUM boleh", () => {
    for (const slug of [
      "umum",
      "pengumuman",
      "ruang-umum",
      "pengumuman-resmi",
      "otak-bersama",
      "shared-context",
      "rutinitas",
      "laporan-harian",
    ]) {
      assert.equal(isSystemChannelSlug(slug), true, `${slug} harus dikenali sebagai kanal sistem`);
      assert.equal(
        canArchiveGeneralChannel({ kind: "general", slug }),
        false,
        `kanal sistem ${slug} tidak boleh bisa diarsipkan`
      );
    }

    assert.equal(
      canArchiveGeneralChannel({ kind: "general", slug: "panduan-tim" }),
      true
    );
    assert.equal(
      canArchiveGeneralChannel({ kind: "division", slug: "panduan-tim" }),
      false
    );
    assert.equal(
      canArchiveGeneralChannel({ kind: "project", slug: "panduan-tim" }),
      false
    );
  });

  test("compareSortOrder dan computeNextSortOrder menempatkan item baru di paling bawah", () => {
    // Sebelum migrasi / sebelum pernah disusun ulang (semua null)
    assert.equal(compareSortOrder(null, null), 0);
    // Item baru diberi sort_order angka -> di bawah item null lama
    assert.equal(compareSortOrder(30, null), 1);
    assert.equal(compareSortOrder(null, 30), -1);
    // Dua item yang sudah tersusun
    assert.ok(compareSortOrder(0, 10) < 0);
    assert.ok(compareSortOrder(20, 10) > 0);
    assert.equal(compareSortOrder(10, 10), 0);

    // computeNextSortOrder pada daftar belum bernomor vs sudah bernomor
    assert.equal(computeNextSortOrder([null, null, null]), 30);
    assert.equal(computeNextSortOrder([0, 10, 20]), 30);
    assert.equal(computeNextSortOrder([]), 0);
  });

  test("reorderIdsByTarget menyusun ulang item before/after dalam satu bagian", () => {
    const ids = ["a", "b", "c", "d"];
    assert.deepEqual(reorderIdsByTarget(ids, "d", "a", "before"), [
      "d",
      "a",
      "b",
      "c",
    ]);
    assert.deepEqual(reorderIdsByTarget(ids, "a", "c", "after"), [
      "b",
      "c",
      "a",
      "d",
    ]);
    assert.deepEqual(reorderIdsByTarget(ids, "b", "b", "before"), ids);
    assert.deepEqual(reorderIdsByTarget(ids, "x", "a", "before"), ids);
  });

  test("validateChannelSectionOrder mencegah perpindahan antar bagian, arsip, dan ID ganda", () => {
    const dbRows = [
      { id: "g1", kind: "general", is_archived: false },
      { id: "g2", kind: "general", is_archived: false },
      { id: "d1", kind: "division", is_archived: false },
      { id: "g3", kind: "general", is_archived: true },
    ];

    assert.deepEqual(
      validateChannelSectionOrder("general", ["g2", "g1"], dbRows),
      { ok: true }
    );

    // Menolak perpindahan kanal divisi ke bagian general
    const crossSection = validateChannelSectionOrder(
      "general",
      ["g1", "d1"],
      dbRows
    );
    assert.equal(crossSection.ok, false);

    // Menolak kanal terarsip
    const archived = validateChannelSectionOrder(
      "general",
      ["g1", "g3"],
      dbRows
    );
    assert.equal(archived.ok, false);

    // Menolak ID ganda dan daftar kosong
    assert.equal(
      validateChannelSectionOrder("general", ["g1", "g1"], dbRows).ok,
      false
    );
    assert.equal(validateChannelSectionOrder("general", [], dbRows).ok, false);
  });

  test("validateRoutinesSectionOrder memvalidasi daftar ID rutinitas", () => {
    const rows = [{ id: "r1" }, { id: "r2" }];
    assert.deepEqual(validateRoutinesSectionOrder(["r2", "r1"], rows), {
      ok: true,
    });
    assert.equal(
      validateRoutinesSectionOrder(["r1", "other-channel-id"], rows).ok,
      false
    );
    assert.equal(validateRoutinesSectionOrder(["r1", "r1"], rows).ok, false);
    assert.equal(validateRoutinesSectionOrder([], rows).ok, false);

    assert.equal(isSidebarOrderSection("general"), true);
    assert.equal(isSidebarOrderSection("division"), true);
    assert.equal(isSidebarOrderSection("project"), true);
    assert.equal(isSidebarOrderSection("routines"), true);
    assert.equal(isSidebarOrderSection("dm"), false);
  });

  test("isMissingColumnError mengenali error sebelum migrasi SQL dijalankan", () => {
    assert.equal(
      isMissingColumnError({ code: "42703", message: "column sort_order does not exist" }, "sort_order"),
      true
    );
    assert.equal(
      isMissingColumnError({ code: "PGRST204", message: "Could not find the 'archived_at' column in the schema cache" }, "archived_at"),
      true
    );
    assert.equal(
      isMissingColumnError({ code: "23505", message: "duplicate key" }, "sort_order"),
      false
    );
  });

  test("label sidebar DIVISI/RUTINITAS/PROYEK tanpa angka hitungan dan Kelola muncul saat hover baris label", () => {
    const shell = readSrc("src/components/workspace-shell.tsx");
    const sidebars = readSrc("src/components/contextual-sidebars.tsx");

    // Tidak ada angka hitungan visibleDivisionChannels.length di header DIVISI
    assert.equal(shell.includes("{visibleDivisionChannels.length}"), false);

    // Header accordion memakai group/header dengan latar hover lembut membulat
    assert.match(sidebars, /group\/header[\s\S]*?rounded-lg[\s\S]*?hover:bg-slate-100\/80/);

    // Tombol Kelola di UMUM, DIVISI, RUTINITAS, PROYEK memakai headerManageHoverClass
    assert.ok(shell.includes("headerManageHoverClass"));
    assert.match(shell, /sidebar-general-manage-btn[\s\S]*?headerManageHoverClass/);
    assert.match(shell, /sidebar-division-manage-link[\s\S]*?headerManageHoverClass/);
    assert.match(shell, /sidebar-routines-manage-link[\s\S]*?headerManageHoverClass/);
    assert.match(shell, /sidebar-projects-manage-link[\s\S]*?headerManageHoverClass/);
  });

  test("kotak konfirmasi hapus kanal menyebut arsip, riwayat tidak hilang selamanya, dan bisa dikembalikan", () => {
    const dialogs = readSrc("src/components/general-channels-dialogs.tsx");
    assert.ok(dialogs.includes("diarsipkan"));
    assert.ok(dialogs.includes("tidak hilang selamanya"));
    assert.ok(dialogs.includes("bisa dikembalikan"));
    assert.ok(dialogs.includes("Pulihkan"));
  });

  test("otorisasi Owner-only dan filter arsip untuk agent dan doorbell terjaga", () => {
    const patchChannel = readSrc("src/app/api/channels/[slug]/route.ts");
    const orderRoute = readSrc("src/app/api/sidebar/order/route.ts");
    const agentAuth = readSrc("src/lib/agent-api/auth.ts");
    const doorbell = readSrc("src/app/api/agent/doorbell/route.ts");

    assert.match(patchChannel, /profile\.role !== "owner"/);
    assert.match(patchChannel, /isSystemChannelSlug\(existingChannel\.slug\)/);
    assert.match(orderRoute, /profile\.role !== "owner"/);
    assert.match(orderRoute, /validateChannelSectionOrder/);
    assert.match(orderRoute, /validateRoutinesSectionOrder/);

    // Agent dan doorbell tetap menyaring is_archived = false
    assert.match(agentAuth, /\.eq\("is_archived", false\)/);
    assert.match(doorbell, /\.eq\("is_archived", false\)/);
  });

  test("migrasi SQL idempoten dan tidak ada em dash atau en dash pada file tugas", () => {
    const migration = readSrc(
      "supabase/migrations/20261224000300_channels_archive_and_sidebar_sort_order.sql"
    );
    assert.match(migration, /add column if not exists archived_at timestamptz/i);
    assert.match(migration, /add column if not exists sort_order integer/i);
    assert.match(migration, /alter table public\.recurring_task_templates/i);

    const files = [
      "supabase/migrations/20261224000300_channels_archive_and_sidebar_sort_order.sql",
      "src/lib/workspace/sidebar-order.ts",
      "src/lib/agent-api/doorbell-cache.ts",
      "src/components/general-channels-dialogs.tsx",
      "src/app/api/sidebar/order/route.ts",
      "src/app/api/channels/route.ts",
      "src/app/api/channels/[slug]/route.ts",
    ];
    for (const rel of files) {
      const content = readSrc(rel);
      assert.equal(
        /[\u2013\u2014]/.test(content),
        false,
        `${rel} tidak boleh mengandung em dash atau en dash`
      );
    }
  });
});
