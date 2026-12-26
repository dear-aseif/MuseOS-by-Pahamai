"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import type { DashboardGettingStarted } from "@/lib/workspace/dashboard";
import { useLanguage } from "@/components/language-provider";

export const GETTING_STARTED_DISMISS_KEY = "museos.gettingStarted.dismissed";
const DISMISS_CHANGE_EVENT = "museos:getting-started-dismissed";

function subscribeDismissed(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(DISMISS_CHANGE_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(DISMISS_CHANGE_EVENT, handler);
  };
}

function getDismissedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(GETTING_STARTED_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerDismissedSnapshot(): boolean {
  return true;
}

interface GettingStartedCardProps {
  gettingStarted: DashboardGettingStarted;
  firstProjectId: string | null;
}

interface GettingStartedStepItem {
  key: "project" | "task" | "token" | "agent";
  number: number;
  title: string;
  description?: string;
  done: boolean;
  href: string | null;
  linkLabel?: string;
  lockedHint?: string;
}

export function GettingStartedCard({
  gettingStarted,
  firstProjectId,
}: GettingStartedCardProps) {
  const { t } = useLanguage();
  const storedDismissed = useSyncExternalStore(
    subscribeDismissed,
    getDismissedSnapshot,
    getServerDismissedSnapshot
  );
  const [fallbackDismissed, setFallbackDismissed] = useState(false);

  if (gettingStarted.all_done || storedDismissed || fallbackDismissed) {
    return null;
  }

  function handleDismiss() {
    try {
      window.localStorage.setItem(GETTING_STARTED_DISMISS_KEY, "1");
      window.dispatchEvent(new Event(DISMISS_CHANGE_EVENT));
    } catch {
      setFallbackDismissed(true);
    }
  }

  const taskHref = gettingStarted.has_project
    ? firstProjectId
      ? `/projects/${firstProjectId}/board`
      : "/projects"
    : null;

  const steps: GettingStartedStepItem[] = [
    {
      key: "project",
      number: 1,
      title: t("gettingStarted.stepProject"),
      done: gettingStarted.has_project,
      href: "/projects",
      linkLabel: t("gettingStarted.openProject"),
    },
    {
      key: "task",
      number: 2,
      title: t("gettingStarted.stepTask"),
      done: gettingStarted.has_task,
      href: taskHref,
      linkLabel: t("gettingStarted.openProjectBoard"),
      lockedHint: t("gettingStarted.lockedHint"),
    },
    {
      key: "token",
      number: 3,
      title: t("gettingStarted.stepToken"),
      done: gettingStarted.has_active_token,
      href: "/status",
      linkLabel: t("gettingStarted.openStatus"),
    },
    {
      key: "agent",
      number: 4,
      title: t("gettingStarted.stepAgent"),
      description:
        t("gettingStarted.stepAgentBody"),
      done: gettingStarted.has_connected_agent,
      href: "/status",
      linkLabel: t("gettingStarted.viewHealth"),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <section
      aria-labelledby="getting-started-heading"
      data-testid="getting-started-card"
      className="rounded-2xl border border-sky-200 bg-[var(--bg-card)] p-3 shadow-xs sm:p-4 dark:border-sky-900/70 dark:bg-[var(--bg-rail)]"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="getting-started-heading"
              className="text-sm font-bold text-slate-950 dark:text-slate-50"
            >
              {t("gettingStarted.title")}
            </h3>
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[12px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
              {t("gettingStarted.doneCount", { done: completedCount, total: steps.length })}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {t("gettingStarted.body")}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          data-testid="getting-started-dismiss"
          className="inline-flex min-h-8 shrink-0 items-center justify-center self-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-slate-300 hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
        >
          {t("gettingStarted.dismiss")}
        </button>
      </div>

      <ol className="mt-3 space-y-2">
        {steps.map((step) => (
          <li
            key={step.key}
            data-testid={`getting-started-step-${step.key}`}
            data-done={step.done ? "true" : "false"}
            className={`flex flex-col gap-2 rounded-lg border p-2.5 sm:flex-row sm:items-center sm:justify-between ${
              step.done
                ? "border-slate-200/80 bg-slate-50/60 dark:border-[var(--border-subtle)] dark:bg-slate-800/35"
                : "border-[var(--border-subtle)] bg-[var(--bg-card)] dark:bg-slate-800/60"
            }`}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              {step.done ? (
                <span
                  aria-label={t("gettingStarted.completedAria")}
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                >
                  <svg
                    viewBox="0 0 16 16"
                    fill="none"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.5 8.25 6.5 11.25 12.5 4.75"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-rail)] text-xs font-bold text-slate-700 ring-1 ring-slate-200 dark:text-slate-200 dark:ring-slate-700"
                >
                  {step.number}
                </span>
              )}

              <div className="min-w-0">
                <p
                  className={`text-[14px] font-semibold ${
                    step.done
                      ? "text-slate-400 line-through dark:text-slate-500"
                      : "text-slate-950 dark:text-slate-50"
                  }`}
                >
                  {step.title}
                </p>
                {step.description ? (
                  <p
                    className={`mt-0.5 text-xs ${
                      step.done
                        ? "text-slate-400 dark:text-slate-500"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {step.description}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="shrink-0 pl-8 sm:pl-0">
              {step.done ? (
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  {t("gettingStarted.done")}
                </span>
              ) : step.href ? (
                <Link
                  href={step.href}
                  className="inline-flex min-h-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-950/80"
                >
                  {step.linkLabel}
                </Link>
              ) : (
                <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                  {step.lockedHint}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
