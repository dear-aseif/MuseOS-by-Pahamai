"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useLanguage } from "@/components/language-provider";
import type { MessageKey } from "@/lib/i18n";
import {
  allocateProgressWaffle,
  WAFFLE_DOT_COUNT,
  type DashboardTaskStatusCounts,
  type DashboardTodayMovements,
  type ProgressWaffleCategoryKey,
  type ProgressWaffleMovementKey,
} from "@/lib/workspace/progress-waffle";

interface DashboardProgressWaffleProps {
  counts: DashboardTaskStatusCounts;
  movements?: DashboardTodayMovements;
  title?: string;
  zeroMessage?: string;
}

type WaffleDotKind = ProgressWaffleCategoryKey | "empty";

type WaffleSelection =
  | { kind: "category"; category: WaffleDotKind }
  | { kind: "all_movements" };

const CATEGORY_TOOLTIP_LABEL_KEY: Record<ProgressWaffleCategoryKey, MessageKey> = {
  done: "dashboard.waffleStatusDone",
  in_progress: "dashboard.waffleStatusInProgress",
  in_review: "dashboard.waffleStatusInReview",
  todo: "dashboard.waffleStatusTodo",
  overdue: "dashboard.waffleStatusOverdue",
};

const CATEGORY_STAT_LABEL_KEY: Record<ProgressWaffleCategoryKey, MessageKey> = {
  done: "dashboard.waffleStatDone",
  in_progress: "dashboard.waffleStatInProgress",
  in_review: "dashboard.waffleStatInReview",
  todo: "dashboard.waffleStatTodo",
  overdue: "dashboard.waffleStatOverdue",
};

const MOVEMENT_LABEL_KEY: Record<ProgressWaffleMovementKey, MessageKey> = {
  completed: "dashboard.waffleMoveCompleted",
  moved: "dashboard.waffleMoveMoved",
  decision: "dashboard.waffleMoveDecision",
  report: "dashboard.waffleMoveReport",
};

const INDICATOR_DOT_CLASS: Record<WaffleDotKind, string> = {
  done: "bg-[var(--success)]",
  in_progress: "bg-[var(--action)]",
  in_review: "bg-amber-500 dark:bg-amber-400",
  todo: "bg-slate-400 dark:bg-slate-500",
  overdue: "bg-[var(--danger)]",
  empty: "bg-slate-300 dark:bg-[#3A3A40]",
};

export function DashboardProgressWaffle({
  counts,
  movements,
  title,
  zeroMessage,
}: DashboardProgressWaffleProps) {
  const { t } = useLanguage();
  const [hoveredSelection, setHoveredSelection] =
    useState<WaffleSelection | null>(null);
  const [hoveredDotIndex, setHoveredDotIndex] = useState<number | null>(null);
  const [pinnedSelection, setPinnedSelection] =
    useState<WaffleSelection | null>(null);

  const allocation = useMemo(
    () => allocateProgressWaffle(counts, WAFFLE_DOT_COUNT, movements),
    [counts, movements]
  );

  const visibleMovements = useMemo(
    () => allocation.movements.filter((move) => move.count > 0),
    [allocation.movements]
  );

  const activeSelection: WaffleSelection | null =
    hoveredSelection ?? pinnedSelection;

  const hoveredDot = useMemo(() => {
    if (hoveredDotIndex === null) return null;
    return allocation.dots[hoveredDotIndex] ?? null;
  }, [allocation.dots, hoveredDotIndex]);

  const tooltipAlignClass = useMemo(() => {
    if (hoveredDotIndex === null) {
      return activeSelection?.kind === "all_movements" ? "right-0" : "left-0";
    }
    const ratio = hoveredDotIndex / Math.max(1, WAFFLE_DOT_COUNT - 1);
    if (ratio < 0.25) return "left-0";
    if (ratio > 0.75) return "right-0";
    return "left-1/2 -translate-x-1/2";
  }, [activeSelection, hoveredDotIndex]);

  const activeTooltip = useMemo((): {
    text: string;
    dotKind: WaffleDotKind | "lit";
  } | null => {
    if (!activeSelection) return null;

    if (activeSelection.kind === "all_movements") {
      if (allocation.totalMovementsToday <= 0) {
        return {
          dotKind: "lit",
          text: `0 ${t("dashboard.waffleMovesTodayTotal")} — ${t("dashboard.waffleMovesQuiet")}`,
        };
      }
      const breakdown = visibleMovements
        .map((move) => `${move.count} ${t(MOVEMENT_LABEL_KEY[move.key])}`)
        .join(" · ");
      const head = `${allocation.totalMovementsToday} ${t("dashboard.waffleMovesTodayTotal")}`;
      return {
        dotKind: "lit",
        text: breakdown ? `${head} — ${breakdown}` : head,
      };
    }

    if (activeSelection.category === "empty") {
      const base = t("dashboard.waffleEmptyTooltip");
      if (hoveredDot?.isLit && hoveredDot.movement) {
        const moveNote = t("dashboard.waffleDotMovementNote", {
          count: hoveredDot.movementCount,
          label: t(MOVEMENT_LABEL_KEY[hoveredDot.movement]),
        });
        return { dotKind: "lit", text: `${base} · ${moveNote}` };
      }
      return { dotKind: "empty", text: base };
    }

    const seg = allocation.segments.find(
      (segment) => segment.key === activeSelection.category
    );
    if (!seg) return null;

    const base = t("dashboard.waffleDotTooltip", {
      label: t(CATEGORY_TOOLTIP_LABEL_KEY[seg.key]),
      count: seg.count,
      percent: seg.percent,
    });

    if (hoveredDot?.isLit && hoveredDot.movement) {
      const moveNote = t("dashboard.waffleDotMovementNote", {
        count: hoveredDot.movementCount,
        label: t(MOVEMENT_LABEL_KEY[hoveredDot.movement]),
      });
      return {
        dotKind: seg.key,
        text: `${base} · ${moveNote}`,
      };
    }

    return { dotKind: seg.key, text: base };
  }, [
    activeSelection,
    allocation.segments,
    allocation.totalMovementsToday,
    hoveredDot,
    t,
    visibleMovements,
  ]);

  function toggleCategoryPin(category: ProgressWaffleCategoryKey) {
    setPinnedSelection((prev) =>
      prev?.kind === "category" && prev.category === category
        ? null
        : { kind: "category", category }
    );
  }

  function toggleAllMovementsPin() {
    setPinnedSelection((prev) =>
      prev?.kind === "all_movements" ? null : { kind: "all_movements" }
    );
  }

  const isAllMovementsActive = activeSelection?.kind === "all_movements";

  return (
    <div
      data-testid="dashboard-progress-waffle"
      onMouseLeave={() => {
        setHoveredSelection(null);
        setHoveredDotIndex(null);
      }}
    >
      <div className="flex flex-col gap-y-[6px] md:flex-row md:items-center md:justify-between md:gap-x-[16px]">
        {title ? (
          <p className="shrink-0 text-[10px] leading-[14px] font-normal uppercase tracking-[0.8px] text-[var(--text-muted)] lg:text-[11px]">
            {title}
          </p>
        ) : null}

        {allocation.isEmpty ? (
          <div
            data-testid="dashboard-progress-waffle-legend"
            className="inline-flex items-center gap-[5px] text-[10px] leading-[14px] font-normal text-[var(--text-muted)] sm:text-[11px] sm:leading-[15px]"
          >
            <span
              aria-hidden="true"
              className={`h-[5.5px] w-[5.5px] shrink-0 rounded-full sm:h-[6px] sm:w-[6px] ${INDICATOR_DOT_CLASS.empty}`}
            />
            <span>{t("dashboard.waffleStatEmpty")}</span>
          </div>
        ) : (
          <ul
            aria-label={t("dashboard.waffleLegendAria")}
            data-testid="dashboard-progress-waffle-legend"
            className="grid grid-cols-3 gap-x-[8px] gap-y-[4px] text-[10px] leading-[14px] font-normal text-[var(--text-muted)] sm:flex sm:flex-wrap sm:items-center sm:gap-x-[12px] sm:gap-y-[4px] sm:text-[11px] sm:leading-[15px] lg:gap-x-[14px]"
          >
            {allocation.segments.map((segment) => {
              const statLabel = t(CATEGORY_STAT_LABEL_KEY[segment.key]);
              const ariaText = t("dashboard.waffleDotTooltip", {
                label: t(CATEGORY_TOOLTIP_LABEL_KEY[segment.key]),
                count: segment.count,
                percent: segment.percent,
              });
              const isActive =
                activeSelection?.kind === "category" &&
                activeSelection.category === segment.key;
              const isDimmed =
                activeSelection !== null &&
                (activeSelection.kind === "all_movements" ||
                  (activeSelection.kind === "category" &&
                    activeSelection.category !== "empty" &&
                    !isActive));

              return (
                <li
                  key={segment.key}
                  data-waffle-legend={segment.key}
                  className="inline-flex min-w-0 items-center"
                >
                  <button
                    type="button"
                    aria-label={ariaText}
                    aria-pressed={
                      pinnedSelection?.kind === "category" &&
                      pinnedSelection.category === segment.key
                    }
                    onMouseEnter={() => {
                      setHoveredSelection({
                        kind: "category",
                        category: segment.key,
                      });
                      setHoveredDotIndex(null);
                    }}
                    onMouseLeave={() => {
                      setHoveredSelection(null);
                    }}
                    onFocus={() => {
                      setHoveredSelection({
                        kind: "category",
                        category: segment.key,
                      });
                      setHoveredDotIndex(null);
                    }}
                    onBlur={() => {
                      setHoveredSelection(null);
                    }}
                    onClick={() => toggleCategoryPin(segment.key)}
                    className={`inline-flex items-center gap-[5px] whitespace-nowrap rounded-[4px] transition-opacity duration-150 hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--action)] motion-reduce:transition-none ${
                      isDimmed ? "opacity-35" : "opacity-100"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-[5.5px] w-[5.5px] shrink-0 rounded-full sm:h-[6px] sm:w-[6px] ${INDICATOR_DOT_CLASS[segment.key]}`}
                    />
                    <span>{statLabel}</span>
                  </button>
                </li>
              );
            })}

            <li
              data-waffle-legend="movement"
              className="inline-flex min-w-0 items-center sm:gap-[12px] lg:gap-[14px]"
            >
              <span
                aria-hidden="true"
                className="hidden h-[10px] w-px shrink-0 bg-[var(--border-subtle)] dark:bg-[#2E2E32] sm:inline-block"
              />
              <button
                type="button"
                data-testid="dashboard-waffle-movements-legend"
                aria-label={t("dashboard.waffleMovesAria")}
                aria-pressed={pinnedSelection?.kind === "all_movements"}
                onMouseEnter={() => {
                  setHoveredSelection({ kind: "all_movements" });
                  setHoveredDotIndex(null);
                }}
                onMouseLeave={() => {
                  setHoveredSelection(null);
                }}
                onFocus={() => {
                  setHoveredSelection({ kind: "all_movements" });
                  setHoveredDotIndex(null);
                }}
                onBlur={() => {
                  setHoveredSelection(null);
                }}
                onClick={toggleAllMovementsPin}
                className={`inline-flex items-center gap-[5px] whitespace-nowrap rounded-[4px] transition-opacity duration-150 hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--action)] motion-reduce:transition-none ${
                  activeSelection !== null && !isAllMovementsActive
                    ? "opacity-35"
                    : "opacity-100"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="progress-waffle-lit-badge inline-block h-[5.5px] w-[5.5px] shrink-0 rounded-full sm:h-[6px] sm:w-[6px]"
                />
                <span>{t("dashboard.waffleLegendMovement")}</span>
              </button>
            </li>
          </ul>
        )}
      </div>

      {zeroMessage ? (
        <p className="mt-[4px] text-[12px] leading-[1.45] font-normal text-[var(--text-secondary)]">
          {zeroMessage}
        </p>
      ) : null}

      {/* Strip piksel data 360 titik lebar penuh kartu */}
      <div className="relative mt-[8px] w-full lg:mt-[9px]">
        {activeTooltip ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="dashboard-progress-waffle-tooltip"
            className={`pointer-events-none absolute bottom-full z-20 mb-[6px] flex w-max max-w-[min(560px,calc(100vw-48px))] items-center gap-[6px] rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-[8px] py-[3px] font-mono text-[11px] leading-[16px] font-normal text-[var(--text-primary)] shadow-md dark:border-[#343438] dark:bg-[#222225] dark:text-[#F5F5F5] ${tooltipAlignClass}`}
          >
            <span
              aria-hidden="true"
              className={`h-[6px] w-[6px] shrink-0 rounded-full ${
                activeTooltip.dotKind === "lit"
                  ? "progress-waffle-lit-badge"
                  : INDICATOR_DOT_CLASS[activeTooltip.dotKind]
              }`}
            />
            <span className="truncate tabular-nums">{activeTooltip.text}</span>
          </div>
        ) : null}

        <div
          role="img"
          aria-label={t("dashboard.waffleAria", { count: WAFFLE_DOT_COUNT })}
          data-testid="dashboard-progress-waffle-grid"
          className="grid w-full grid-flow-col grid-cols-[repeat(60,minmax(0,1fr))] grid-rows-6 lg:grid-cols-[repeat(72,minmax(0,1fr))] lg:grid-rows-5"
        >
          {allocation.dots.map((dot) => {
            const statusText =
              dot.category === "empty"
                ? t("dashboard.waffleEmptyTooltip")
                : t("dashboard.waffleDotTooltip", {
                    label: t(CATEGORY_TOOLTIP_LABEL_KEY[dot.category]),
                    count: dot.count,
                    percent: dot.percent,
                  });
            const label =
              dot.isLit && dot.movement
                ? `${statusText} · ${t("dashboard.waffleDotMovementNote", {
                    count: dot.movementCount,
                    label: t(MOVEMENT_LABEL_KEY[dot.movement]),
                  })}`
                : statusText;

            const isActive =
              activeSelection !== null &&
              (activeSelection.kind === "category"
                ? activeSelection.category === dot.category
                : dot.isLit);

            const isDimmed =
              activeSelection !== null &&
              (activeSelection.kind === "category"
                ? activeSelection.category !== dot.category
                : !dot.isLit);

            const isHoveredDot = hoveredDotIndex === dot.index;
            const sweep = (
              dot.index / Math.max(1, WAFFLE_DOT_COUNT - 1)
            ).toFixed(3);

            return (
              <button
                key={dot.index}
                type="button"
                title={label}
                aria-label={label}
                data-testid="dashboard-progress-waffle-dot"
                data-waffle-category={dot.category}
                data-waffle-count={dot.count}
                data-waffle-lit={dot.isLit ? "true" : "false"}
                data-waffle-movement={dot.movement ?? undefined}
                data-waffle-active={isActive ? "true" : "false"}
                style={{ "--waffle-sweep": sweep } as CSSProperties}
                onMouseEnter={() => {
                  setHoveredSelection({
                    kind: "category",
                    category: dot.category,
                  });
                  setHoveredDotIndex(dot.index);
                }}
                onFocus={() => {
                  setHoveredSelection({
                    kind: "category",
                    category: dot.category,
                  });
                  setHoveredDotIndex(dot.index);
                }}
                onBlur={() => {
                  setHoveredSelection(null);
                  setHoveredDotIndex(null);
                }}
                onClick={() => {
                  if (dot.category !== "empty") {
                    toggleCategoryPin(dot.category);
                  }
                }}
                className={`progress-waffle-cell flex h-[6px] w-full items-center justify-center p-0 transition-opacity duration-150 focus-visible:z-10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--action)] motion-reduce:transition-none sm:h-[7px] lg:h-[8px] ${
                  isDimmed ? "opacity-20" : "opacity-100"
                }`}
              >
                <span
                  aria-hidden="true"
                  data-waffle-tone={dot.tone}
                  className={`progress-waffle-pixel block shrink-0 rounded-full transition-transform duration-150 motion-reduce:transition-none ${
                    dot.isLit
                      ? "h-[4px] w-[4px] sm:h-[4px] sm:w-[4px] lg:h-[4.5px] lg:w-[4.5px]"
                      : "h-[3px] w-[3px] sm:h-[3.5px] sm:w-[3.5px] lg:h-[4px] lg:w-[4px]"
                  } ${
                    isHoveredDot
                      ? "scale-[1.45] motion-reduce:scale-100"
                      : "scale-100"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
