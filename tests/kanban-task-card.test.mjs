import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_COLUMNS,
  formatTaskCompletedAt,
  formatTaskRelativeUpdatedAt,
  getBoardColumnMeta,
  getBoardStatusLabel,
  getTaskPrimaryAction,
  getTaskPriorityLabel,
  normalizeBoardStatus,
  normalizeTaskRow,
  TASK_PRIMARY_ACTION_BY_STATUS,
} from "../src/lib/workspace/tasks.ts";

describe("Pemetaan status kolom Kanban dan kartu tugas", () => {
  test("normalizeBoardStatus menjaga sinkronisasi status termasuk Selesai (done)", () => {
    assert.equal(normalizeBoardStatus("todo"), "todo");
    assert.equal(normalizeBoardStatus("backlog"), "todo");
    assert.equal(normalizeBoardStatus("in_progress"), "in_progress");
    assert.equal(normalizeBoardStatus("running"), "in_progress");
    assert.equal(normalizeBoardStatus("in_review"), "in_review");
    assert.equal(normalizeBoardStatus("review"), "in_review");
    assert.equal(normalizeBoardStatus("done"), "done");
    assert.equal(normalizeBoardStatus(" DONE "), "done");
    assert.equal(normalizeBoardStatus(null), "todo");
    assert.equal(normalizeBoardStatus(undefined), "todo");
  });

  test("label kolom selalu sinkron dengan status data (done = Selesai, bukan Dikerjakan)", () => {
    assert.deepEqual(
      BOARD_COLUMNS.map((c) => [c.status, c.label]),
      [
        ["todo", "Antrian"],
        ["in_progress", "Dikerjakan"],
        ["in_review", "Review"],
        ["done", "Selesai"],
      ]
    );
    assert.equal(getBoardStatusLabel("todo"), "Antrian");
    assert.equal(getBoardStatusLabel("in_progress"), "Dikerjakan");
    assert.equal(getBoardStatusLabel("in_review"), "Review");
    assert.equal(getBoardStatusLabel("done"), "Selesai");
    assert.deepEqual(getBoardColumnMeta("done"), {
      status: "done",
      label: "Selesai",
    });
  });

  test("pemetaan tombol utama per kolom mengikuti alur data MuseOS dan Selesai tanpa tombol pindah status", () => {
    assert.deepEqual(TASK_PRIMARY_ACTION_BY_STATUS, {
      todo: { label: "Mulai Kerjakan", nextStatus: "in_progress" },
      in_progress: { label: "Kirim ke Review", nextStatus: "in_review" },
      in_review: { label: "Tandai Selesai", nextStatus: "done" },
    });

    assert.deepEqual(getTaskPrimaryAction("todo"), {
      label: "Mulai Kerjakan",
      nextStatus: "in_progress",
    });
    assert.deepEqual(getTaskPrimaryAction("backlog"), {
      label: "Mulai Kerjakan",
      nextStatus: "in_progress",
    });
    assert.deepEqual(getTaskPrimaryAction("in_progress"), {
      label: "Kirim ke Review",
      nextStatus: "in_review",
    });
    assert.deepEqual(getTaskPrimaryAction("in_review"), {
      label: "Tandai Selesai",
      nextStatus: "done",
    });
    // Kolom Selesai memakai "Lihat Hasil", tidak ada aksi pindah status maju.
    assert.equal(getTaskPrimaryAction("done"), null);
  });

  test("normalizeTaskRow mempertahankan status done, completed_at, priority, dan updated_at", () => {
    const normalized = normalizeTaskRow({
      id: "task-done-1",
      project_id: "proj-1",
      agent_id: "agent-sam",
      title: "Laporan Harian Final",
      description: "Sudah selesai direview dan dikirim.",
      status: "done",
      priority: "urgent",
      risk_category: null,
      due_at: null,
      completed_at: "2026-12-23T13:15:00.000Z",
      archived_at: null,
      created_at: "2026-12-23T10:00:00.000Z",
      updated_at: "2026-12-23T13:15:00.000Z",
      agent: {
        id: "agent-sam",
        slug: "sam",
        name: "Sam",
        brand_color: "#2563EB",
      },
    });

    assert.equal(normalized.status, "done");
    assert.equal(getBoardStatusLabel(normalized.status), "Selesai");
    assert.equal(getTaskPrimaryAction(normalized.status), null);
    assert.equal(normalized.priority, "urgent");
    assert.equal(normalized.completed_at, "2026-12-23T13:15:00.000Z");
  });

  test("label prioritas dan waktu meta relatif/selesai diformat dengan tepat", () => {
    assert.equal(getTaskPriorityLabel("medium"), "Normal");
    assert.equal(getTaskPriorityLabel("urgent"), "Urgen");

    const nowMs = Date.parse("2026-12-23T14:00:00.000Z");
    assert.equal(
      formatTaskRelativeUpdatedAt("2026-12-23T13:59:30.000Z", nowMs),
      "Diubah baru saja"
    );
    assert.equal(
      formatTaskRelativeUpdatedAt("2026-12-23T13:48:00.000Z", nowMs),
      "Diubah 12 mnt lalu"
    );
    assert.equal(
      formatTaskRelativeUpdatedAt("2026-12-23T11:00:00.000Z", nowMs),
      "Diubah 3 jam lalu"
    );
    assert.equal(
      formatTaskRelativeUpdatedAt("2026-12-21T14:00:00.000Z", nowMs),
      "Diubah 2 hari lalu"
    );
    assert.equal(formatTaskRelativeUpdatedAt(null, nowMs), null);
    assert.equal(formatTaskRelativeUpdatedAt("not-a-date", nowMs), null);

    const completed = formatTaskCompletedAt("2026-12-23T13:15:00.000Z");
    assert.ok(completed && completed.includes("23") && completed.includes("21"));
    assert.equal(formatTaskCompletedAt(null), null);
    assert.equal(formatTaskCompletedAt("invalid"), null);
  });
});
