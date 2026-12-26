export const WAFFLE_DOT_COUNT = 360;

export type ProgressWaffleCategoryKey =
  | "done"
  | "in_progress"
  | "in_review"
  | "todo"
  | "overdue";

export type ProgressWaffleMovementKey =
  | "completed"
  | "moved"
  | "decision"
  | "report";

export type ProgressWaffleDotTone = "dim" | "mid" | "soft" | "lit";

export interface DashboardTaskStatusCounts {
  done: number;
  in_progress: number;
  in_review: number;
  todo: number;
  overdue: number;
  total: number;
}

export interface DashboardTodayMovements {
  completedToday: number;
  movedToday: number;
  decisionsToday: number;
  reportsToday: number;
}

export interface ProgressWaffleSegment {
  key: ProgressWaffleCategoryKey;
  count: number;
  dots: number;
  percent: number;
}

export interface ProgressWaffleMovementSegment {
  key: ProgressWaffleMovementKey;
  count: number;
  litDots: number;
}

export interface ProgressWaffleDot {
  index: number;
  category: ProgressWaffleCategoryKey | "empty";
  count: number;
  percent: number;
  tone: ProgressWaffleDotTone;
  isLit: boolean;
  movement: ProgressWaffleMovementKey | null;
  movementCount: number;
}

export interface ProgressWaffleAllocation {
  totalTasks: number;
  completionPercent: number;
  isEmpty: boolean;
  totalMovementsToday: number;
  totalLitDots: number;
  segments: ProgressWaffleSegment[];
  movements: ProgressWaffleMovementSegment[];
  dots: ProgressWaffleDot[];
}

export const WAFFLE_CATEGORY_ORDER: ReadonlyArray<ProgressWaffleCategoryKey> = [
  "done",
  "in_progress",
  "in_review",
  "todo",
  "overdue",
];

export const WAFFLE_MOVEMENT_ORDER: ReadonlyArray<ProgressWaffleMovementKey> = [
  "completed",
  "moved",
  "decision",
  "report",
];

const MOVEMENT_PREFERRED_CATEGORIES: Record<
  ProgressWaffleMovementKey,
  ReadonlyArray<ProgressWaffleCategoryKey | "empty">
> = {
  completed: ["done"],
  moved: ["in_progress", "in_review", "todo", "overdue"],
  decision: ["in_review", "done", "in_progress", "overdue", "todo"],
  report: ["done", "in_progress", "in_review", "todo", "overdue"],
};

const MOVEMENT_HASH_SALT: Record<ProgressWaffleMovementKey, number> = {
  completed: 53,
  moved: 97,
  decision: 149,
  report: 211,
};

function sanitizeCount(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Hash deterministik stabil per posisi titik (identik di SSR & klien)
 * untuk menghasilkan tekstur piksel redup alami serta menaruh titik-titik
 * paling terang menyala bagi pergerakan produktif hari ini.
 */
function dotHash(index: number, salt: number): number {
  let h =
    Math.imul(index + 374761393, 668265263) ^
    Math.imul(salt + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function computeWaffleBaseTone(
  index: number
): Exclude<ProgressWaffleDotTone, "lit"> {
  const sample = dotHash(index, 17);
  if (sample < 0.34) return "dim";
  if (sample < 0.72) return "mid";
  return "soft";
}

function allocateByLargestRemainder<K extends string>(
  entries: ReadonlyArray<{ key: K; count: number }>,
  targetTotal: number
): Map<K, number> {
  const result = new Map<K, number>();
  const totalCount = entries.reduce((sum, entry) => sum + entry.count, 0);
  if (totalCount === 0 || targetTotal <= 0) {
    for (const entry of entries) result.set(entry.key, 0);
    return result;
  }

  const raw = entries.map((entry, orderIndex) => {
    const exact = (entry.count / totalCount) * targetTotal;
    const base = entry.count > 0 ? Math.max(1, Math.floor(exact)) : 0;
    const remainder = exact - Math.floor(exact);
    return {
      key: entry.key,
      orderIndex,
      count: entry.count,
      exact,
      allocated: base,
      remainder,
    };
  });

  let sumAllocated = raw.reduce((sum, item) => sum + item.allocated, 0);

  if (sumAllocated < targetTotal) {
    const candidates = raw
      .filter((item) => item.count > 0)
      .sort((a, b) => {
        if (b.remainder !== a.remainder) return b.remainder - a.remainder;
        if (b.count !== a.count) return b.count - a.count;
        return a.orderIndex - b.orderIndex;
      });
    let cursor = 0;
    while (sumAllocated < targetTotal && candidates.length > 0) {
      candidates[cursor % candidates.length].allocated += 1;
      sumAllocated += 1;
      cursor += 1;
    }
  } else if (sumAllocated > targetTotal) {
    while (sumAllocated > targetTotal) {
      const reducible = raw
        .filter((item) => item.allocated > 1)
        .sort((a, b) => {
          const aExcess = a.allocated - a.exact;
          const bExcess = b.allocated - b.exact;
          if (bExcess !== aExcess) return bExcess - aExcess;
          if (b.allocated !== a.allocated) return b.allocated - a.allocated;
          return b.orderIndex - a.orderIndex;
        });
      if (reducible.length === 0) break;
      reducible[0].allocated -= 1;
      sumAllocated -= 1;
    }
  }

  for (const item of raw) {
    result.set(item.key, item.allocated);
  }
  return result;
}

/**
 * Membagi tepat `dotCount` (bawaan 360) titik menurut persentase 5 status tugas
 * memakai Largest Remainder Method (Hamilton), lalu menyalakan titik-titik
 * PALING TERANG sesuai pergerakan produktif nyata hari ini (tugas selesai,
 * kartu berpindah, keputusan dijalankan, laporan masuk). Sisa titik tampil
 * sebagai tekstur piksel redup agar kontras kecerahan mewakili kerja hari ini.
 */
export function allocateProgressWaffle(
  counts: Partial<DashboardTaskStatusCounts> | null | undefined,
  dotCount: number = WAFFLE_DOT_COUNT,
  todayMovements?: Partial<DashboardTodayMovements> | null
): ProgressWaffleAllocation {
  const safeCounts: Record<ProgressWaffleCategoryKey, number> = {
    done: sanitizeCount(counts?.done),
    in_progress: sanitizeCount(counts?.in_progress),
    in_review: sanitizeCount(counts?.in_review),
    todo: sanitizeCount(counts?.todo),
    overdue: sanitizeCount(counts?.overdue),
  };

  const totalTasks = WAFFLE_CATEGORY_ORDER.reduce(
    (sum, key) => sum + safeCounts[key],
    0
  );

  const safeMovements: Record<ProgressWaffleMovementKey, number> = {
    completed: sanitizeCount(todayMovements?.completedToday),
    moved: sanitizeCount(todayMovements?.movedToday),
    decision: sanitizeCount(todayMovements?.decisionsToday),
    report: sanitizeCount(todayMovements?.reportsToday),
  };

  const totalMovementsToday = WAFFLE_MOVEMENT_ORDER.reduce(
    (sum, key) => sum + safeMovements[key],
    0
  );

  let segments: ProgressWaffleSegment[];
  let dots: ProgressWaffleDot[];

  if (totalTasks === 0) {
    segments = WAFFLE_CATEGORY_ORDER.map((key) => ({
      key,
      count: 0,
      dots: 0,
      percent: 0,
    }));
    dots = Array.from({ length: dotCount }, (_, index) => ({
      index,
      category: "empty",
      count: 0,
      percent: 0,
      tone: computeWaffleBaseTone(index),
      isLit: false,
      movement: null,
      movementCount: 0,
    }));
  } else {
    const allocatedByCategory = allocateByLargestRemainder(
      WAFFLE_CATEGORY_ORDER.map((key) => ({ key, count: safeCounts[key] })),
      dotCount
    );

    segments = WAFFLE_CATEGORY_ORDER.map((key) => ({
      key,
      count: safeCounts[key],
      dots: allocatedByCategory.get(key) ?? 0,
      percent: Math.round((safeCounts[key] / totalTasks) * 100),
    }));

    dots = [];
    for (const segment of segments) {
      for (let i = 0; i < segment.dots; i += 1) {
        const index = dots.length;
        dots.push({
          index,
          category: segment.key,
          count: segment.count,
          percent: segment.percent,
          tone: computeWaffleBaseTone(index),
          isLit: false,
          movement: null,
          movementCount: 0,
        });
      }
    }
  }

  // Kecerahan titik = pergerakan produktif nyata hari ini.
  // Setiap pergerakan produktif menyalakan ~6 titik terang (skala proporsional
  // terhadap dotCount, dibatasi maks 65% agar tekstur redup tetap berkontras).
  const activeMovementKinds = WAFFLE_MOVEMENT_ORDER.filter(
    (key) => safeMovements[key] > 0
  );
  const dotsPerMovement = Math.max(1, Math.round(dotCount / 60));
  const maxLitDots = Math.max(
    activeMovementKinds.length,
    Math.round(dotCount * 0.65)
  );
  const totalLitDots =
    totalMovementsToday === 0
      ? 0
      : Math.min(
          dotCount,
          maxLitDots,
          Math.max(
            activeMovementKinds.length,
            totalMovementsToday * dotsPerMovement
          )
        );

  const litByMovement = allocateByLargestRemainder(
    WAFFLE_MOVEMENT_ORDER.map((key) => ({ key, count: safeMovements[key] })),
    totalLitDots
  );

  const movements: ProgressWaffleMovementSegment[] = WAFFLE_MOVEMENT_ORDER.map(
    (key) => ({
      key,
      count: safeMovements[key],
      litDots: litByMovement.get(key) ?? 0,
    })
  );

  if (totalLitDots > 0) {
    const used = new Set<number>();
    for (const move of movements) {
      if (move.litDots <= 0) continue;
      const preferredSet = new Set(MOVEMENT_PREFERRED_CATEGORIES[move.key]);
      const salt = MOVEMENT_HASH_SALT[move.key];
      const preferred: number[] = [];
      const fallback: number[] = [];
      for (let i = 0; i < dots.length; i += 1) {
        if (used.has(i)) continue;
        if (preferredSet.has(dots[i].category)) {
          preferred.push(i);
        } else {
          fallback.push(i);
        }
      }
      preferred.sort((a, b) => dotHash(a, salt) - dotHash(b, salt));
      fallback.sort((a, b) => dotHash(a, salt + 31) - dotHash(b, salt + 31));
      const picked = [...preferred, ...fallback].slice(0, move.litDots);
      for (const idx of picked) {
        used.add(idx);
        dots[idx] = {
          ...dots[idx],
          tone: "lit",
          isLit: true,
          movement: move.key,
          movementCount: move.count,
        };
      }
    }
  }

  const completionPercent =
    totalTasks > 0 ? Math.round((safeCounts.done / totalTasks) * 100) : 0;

  return {
    totalTasks,
    completionPercent,
    isEmpty: totalTasks === 0,
    totalMovementsToday,
    totalLitDots,
    segments,
    movements,
    dots,
  };
}
