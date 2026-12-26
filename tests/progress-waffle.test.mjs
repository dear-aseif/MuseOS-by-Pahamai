import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  allocateProgressWaffle,
  computeWaffleBaseTone,
  WAFFLE_CATEGORY_ORDER,
  WAFFLE_DOT_COUNT,
  WAFFLE_MOVEMENT_ORDER,
} from "../src/lib/workspace/progress-waffle.ts";

describe("waffle chart kemajuan hari ini (360 titik piksel data + kecerahan gerak nyata)", () => {
  test("jumlah titik default berada pada rentang rapat 240-360", () => {
    assert.ok(WAFFLE_DOT_COUNT >= 240 && WAFFLE_DOT_COUNT <= 360);
    assert.equal(WAFFLE_DOT_COUNT, 360);
  });

  test("selalu penuh 360 titik saat 0 tugas dan 0 gerak (tanpa titik menyala)", () => {
    const res = allocateProgressWaffle({
      done: 0,
      in_progress: 0,
      in_review: 0,
      todo: 0,
      overdue: 0,
      total: 0,
    });
    assert.equal(res.isEmpty, true);
    assert.equal(res.totalTasks, 0);
    assert.equal(res.completionPercent, 0);
    assert.equal(res.totalMovementsToday, 0);
    assert.equal(res.totalLitDots, 0);
    assert.equal(res.dots.length, WAFFLE_DOT_COUNT);
    assert.ok(res.dots.every((dot) => dot.category === "empty" && !dot.isLit));
  });

  test("selalu penuh 360 titik saat hanya ada 1 tugas", () => {
    const res = allocateProgressWaffle({
      done: 0,
      in_progress: 1,
      in_review: 0,
      todo: 0,
      overdue: 0,
    });
    assert.equal(res.isEmpty, false);
    assert.equal(res.totalTasks, 1);
    assert.equal(res.completionPercent, 0);
    assert.equal(res.dots.length, 360);
    assert.ok(res.dots.every((dot) => dot.category === "in_progress"));
    assert.equal(res.segments.find((s) => s.key === "in_progress")?.dots, 360);
    assert.equal(res.segments.find((s) => s.key === "in_progress")?.percent, 100);
  });

  test("proporsi tepat untuk data pratinjau (2 selesai, 1 review, 2 lewat tenggat = 40% tuntas)", () => {
    const res = allocateProgressWaffle(
      {
        done: 2,
        in_progress: 0,
        in_review: 1,
        todo: 0,
        overdue: 2,
        total: 5,
      },
      360,
      {
        completedToday: 2,
        movedToday: 4,
        decisionsToday: 4,
        reportsToday: 0,
      }
    );
    assert.equal(res.dots.length, 360);
    assert.equal(res.completionPercent, 40);
    assert.equal(res.segments.find((s) => s.key === "done")?.dots, 144);
    assert.equal(res.segments.find((s) => s.key === "in_progress")?.dots, 0);
    assert.equal(res.segments.find((s) => s.key === "in_review")?.dots, 72);
    assert.equal(res.segments.find((s) => s.key === "todo")?.dots, 0);
    assert.equal(res.segments.find((s) => s.key === "overdue")?.dots, 144);

    assert.equal(res.totalMovementsToday, 10);
    assert.equal(res.totalLitDots, 60);
    const litDots = res.dots.filter((d) => d.isLit);
    assert.equal(litDots.length, 60);
    assert.ok(litDots.every((d) => d.tone === "lit" && d.movement !== null));

    const completedLit = litDots.filter((d) => d.movement === "completed");
    assert.equal(completedLit.length, 12);
    assert.ok(completedLit.every((d) => d.category === "done"));

    const movedLit = litDots.filter((d) => d.movement === "moved");
    assert.equal(movedLit.length, 24);
    assert.ok(movedLit.every((d) => d.category !== "done"));

    const decisionLit = litDots.filter((d) => d.movement === "decision");
    assert.equal(decisionLit.length, 24);
  });

  test("kecerahan titik benar-benar bergantung pada pergerakan hari ini", () => {
    const baseCounts = {
      done: 5,
      in_progress: 3,
      in_review: 2,
      todo: 4,
      overdue: 1,
    };
    const quietDay = allocateProgressWaffle(baseCounts, 360, {
      completedToday: 0,
      movedToday: 0,
      decisionsToday: 0,
      reportsToday: 0,
    });
    assert.equal(quietDay.totalLitDots, 0);
    assert.equal(quietDay.dots.filter((d) => d.isLit).length, 0);

    const activeDay = allocateProgressWaffle(baseCounts, 360, {
      completedToday: 2,
      movedToday: 4,
      decisionsToday: 3,
      reportsToday: 1,
    });
    assert.equal(activeDay.totalMovementsToday, 10);
    assert.equal(activeDay.totalLitDots, 60);
    for (const key of WAFFLE_MOVEMENT_ORDER) {
      const m = activeDay.movements.find((item) => item.key === key);
      assert.ok(m && m.litDots >= 1, `${key} harus menyalakan minimal 1 titik`);
    }

    const busyDay = allocateProgressWaffle(baseCounts, 360, {
      completedToday: 40,
      movedToday: 40,
      decisionsToday: 40,
      reportsToday: 10,
    });
    assert.ok(busyDay.totalLitDots <= Math.round(360 * 0.65));
    assert.ok(busyDay.dots.some((d) => !d.isLit));
  });

  test("kategori minor (> 0) tetap mendapat minimal 1 titik dan total tepat 360", () => {
    const res = allocateProgressWaffle({
      done: 500,
      in_progress: 1,
      in_review: 1,
      todo: 1,
      overdue: 1,
    });
    assert.equal(res.dots.length, 360);
    for (const key of WAFFLE_CATEGORY_ORDER) {
      const seg = res.segments.find((s) => s.key === key);
      assert.ok(seg && seg.dots >= 1, `${key} harus minimal 1 titik`);
    }
    const sumDots = res.segments.reduce((acc, s) => acc + s.dots, 0);
    assert.equal(sumDots, 360);
  });

  test("tekstur redup dan posisi titik menyala deterministik antara SSR dan klien", () => {
    const first = allocateProgressWaffle(
      { done: 2, in_progress: 0, in_review: 1, todo: 0, overdue: 2 },
      360,
      { completedToday: 2, movedToday: 4, decisionsToday: 3, reportsToday: 0 }
    );
    const second = allocateProgressWaffle(
      { done: 2, in_progress: 0, in_review: 1, todo: 0, overdue: 2 },
      360,
      { completedToday: 2, movedToday: 4, decisionsToday: 3, reportsToday: 0 }
    );
    assert.deepEqual(first.dots, second.dots);

    const mutedTones = new Set(
      first.dots.filter((d) => !d.isLit).map((d) => d.tone)
    );
    assert.equal(mutedTones.size, 3);
    assert.equal(computeWaffleBaseTone(42), computeWaffleBaseTone(42));
  });
});
