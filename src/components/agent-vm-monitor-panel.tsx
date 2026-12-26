"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  previewDisabledProps,
  useIsPreview,
} from "@/lib/preview/navigation-context";

export type VmMonitorStatus = "luang" | "padat" | "full" | "basi";

interface VmMonitorSummary {
  agent?: string;
  status?: string | null;
  label?: string | null;
  score?: number | null;
  age_sec?: number | null;
  t?: number | null;
  time_wita?: string | null;
  cpu?: number | null;
  load_core?: number | null;
  local_pct?: number | null;
  disk_pct?: number | null;
}

interface VmMonitorRefreshResponse {
  state?: "segar" | "basi" | string;
  age_sec?: number | null;
  woke?: boolean;
  error?: string;
}

export interface AgentVmMonitorPanelProps {
  agentSlug: string;
  agentName: string;
}

const NORMAL_POLL_MS = 10_000;
const FAST_POLL_MS = 5_000;
const FAST_POLL_MAX_MS = 120_000;
const GAUGE_RADIUS = 76;
const GAUGE_ARC_LENGTH = Math.PI * GAUGE_RADIUS;

const STATUS_META: Record<
  VmMonitorStatus,
  {
    label: string;
    stroke: string;
    needle: string;
    textClass: string;
    badgeClass: string;
  }
> = {
  luang: {
    label: "Luang",
    stroke: "#10b981",
    needle: "#059669",
    textClass: "text-emerald-700 dark:text-emerald-300",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  padat: {
    label: "Padat",
    stroke: "#f59e0b",
    needle: "#d97706",
    textClass: "text-amber-700 dark:text-amber-300",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300",
  },
  full: {
    label: "Full",
    stroke: "#ef4444",
    needle: "#dc2626",
    textClass: "text-red-700 dark:text-red-300",
    badgeClass:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300",
  },
  basi: {
    label: "Basi",
    stroke: "#94a3b8",
    needle: "#64748b",
    textClass: "text-slate-600 dark:text-slate-400",
    badgeClass:
      "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
};

function normalizeStatus(raw: string | null | undefined): VmMonitorStatus {
  if (raw === "luang" || raw === "padat" || raw === "full" || raw === "basi") {
    return raw;
  }
  return "basi";
}

function formatAgeSeconds(ageSec: number | null | undefined): string | null {
  if (typeof ageSec !== "number" || !Number.isFinite(ageSec) || ageSec < 0) {
    return null;
  }
  if (ageSec < 60) {
    return `${Math.round(ageSec)} detik lalu`;
  }
  if (ageSec < 3600) {
    return `${Math.floor(ageSec / 60)} menit lalu`;
  }
  if (ageSec < 86_400) {
    return `${Math.floor(ageSec / 3600)} jam lalu`;
  }
  return `${Math.floor(ageSec / 86_400)} hari lalu`;
}

function formatPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`;
}

function formatLoadCore(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(2);
}

function hasAnyMetric(summary: VmMonitorSummary | null): boolean {
  if (!summary) return false;
  return (
    typeof summary.score === "number" ||
    typeof summary.age_sec === "number" ||
    typeof summary.t === "number" ||
    typeof summary.cpu === "number" ||
    typeof summary.load_core === "number" ||
    typeof summary.local_pct === "number" ||
    typeof summary.disk_pct === "number"
  );
}

export function AgentVmMonitorPanel({
  agentSlug,
  agentName,
}: AgentVmMonitorPanelProps) {
  const isPreview = useIsPreview();
  const [summary, setSummary] = useState<VmMonitorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unconfigured, setUnconfigured] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [fastPollUntil, setFastPollUntil] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const fastPollUntilRef = useRef<number | null>(null);

  const updateFastPollUntil = useCallback((value: number | null) => {
    fastPollUntilRef.current = value;
    setFastPollUntil(value);
  }, []);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/vm-monitor/agent/${encodeURIComponent(agentSlug)}?action=summary`,
        { cache: "no-store" }
      );
      const body = (await res.json().catch(() => null)) as
        | (VmMonitorSummary & { error?: string })
        | null;

      if (!mountedRef.current) return;

      if (res.status === 503) {
        setUnconfigured(true);
        setError(body?.error ?? "Monitor VM belum terkonfigurasi.");
        setSummary(null);
        setLoading(false);
        return;
      }

      if (!res.ok || !body) {
        setUnconfigured(false);
        setError(body?.error ?? "Gagal memuat data monitor VM.");
        setLoading(false);
        return;
      }

      setUnconfigured(false);
      setError(null);
      setSummary(body);
      setLoading(false);

      const nextStatus = normalizeStatus(body.status);
      const isFresh =
        nextStatus !== "basi" &&
        typeof body.score === "number" &&
        Number.isFinite(body.score);

      if (fastPollUntilRef.current !== null) {
        if (isFresh) {
          updateFastPollUntil(null);
          setNotice(null);
        } else if (Date.now() >= fastPollUntilRef.current) {
          updateFastPollUntil(null);
          setNotice(
            "Belum menerima data segar setelah 2 menit. Coba segarkan lagi nanti."
          );
        }
      }
    } catch {
      if (!mountedRef.current) return;
      setError("Gagal menghubungi server monitor VM.");
      setLoading(false);
    }
  }, [agentSlug, updateFastPollUntil]);

  useEffect(() => {
    mountedRef.current = true;
    const initialTimer = window.setTimeout(() => {
      void fetchSummary();
    }, 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(initialTimer);
    };
  }, [fetchSummary]);

  useEffect(() => {
    if (isPreview) return;
    const isFast = fastPollUntil !== null;
    const intervalMs = isFast ? FAST_POLL_MS : NORMAL_POLL_MS;
    const timer = window.setInterval(() => {
      if (isFast && fastPollUntil !== null && Date.now() >= fastPollUntil) {
        updateFastPollUntil(null);
        setNotice(
          "Belum menerima data segar setelah 2 menit. Coba segarkan lagi nanti."
        );
        return;
      }
      void fetchSummary();
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [fetchSummary, fastPollUntil, updateFastPollUntil, isPreview]);

  const handleRefresh = useCallback(async () => {
    if (refreshing || isPreview) return;
    setRefreshing(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/vm-monitor/agent/${encodeURIComponent(agentSlug)}?action=refresh`,
        {
          method: "POST",
          cache: "no-store",
        }
      );
      const body = (await res.json().catch(() => null)) as
        | VmMonitorRefreshResponse
        | null;

      if (!mountedRef.current) return;

      if (res.status === 503) {
        setUnconfigured(true);
        setError(body?.error ?? "Monitor VM belum terkonfigurasi.");
        setRefreshing(false);
        return;
      }

      if (!res.ok || !body) {
        setError(body?.error ?? "Gagal menyegarkan data monitor VM.");
        setRefreshing(false);
        return;
      }

      if (body.state === "basi" && body.woke) {
        setNotice("Data basi, agent dibangunkan. Menunggu data segar...");
        updateFastPollUntil(Date.now() + FAST_POLL_MAX_MS);
      } else if (body.state === "basi") {
        setNotice(
          "Data masih basi. Menunggu laporan berikutnya dari VM agent."
        );
      } else {
        updateFastPollUntil(null);
        setNotice(null);
      }

      await fetchSummary();
    } catch {
      if (!mountedRef.current) return;
      setError("Gagal mengirim permintaan segarkan ke monitor VM.");
    } finally {
      if (mountedRef.current) {
        setRefreshing(false);
      }
    }
  }, [agentSlug, fetchSummary, isPreview, refreshing, updateFastPollUntil]);

  const status = normalizeStatus(summary?.status);
  const statusMeta = STATUS_META[status];
  const displayLabel =
    summary?.label && summary.label.trim().length > 0
      ? summary.label.trim()
      : statusMeta.label;
  const hasScore =
    status !== "basi" &&
    typeof summary?.score === "number" &&
    Number.isFinite(summary.score);
  const clampedScore = hasScore
    ? Math.max(0, Math.min(100, summary!.score as number))
    : null;
  const ageLabel = formatAgeSeconds(summary?.age_sec);
  const timeWita =
    typeof summary?.time_wita === "string" && summary.time_wita.trim().length > 0
      ? summary.time_wita.trim()
      : null;
  const hasData = hasAnyMetric(summary);

  const dashOffset =
    clampedScore !== null
      ? GAUGE_ARC_LENGTH * (1 - clampedScore / 100)
      : GAUGE_ARC_LENGTH;
  const needleAngleRad =
    clampedScore !== null ? Math.PI * (1 - clampedScore / 100) : null;
  const needleX =
    needleAngleRad !== null ? 100 + 58 * Math.cos(needleAngleRad) : 100;
  const needleY =
    needleAngleRad !== null ? 100 - 58 * Math.sin(needleAngleRad) : 100;

  return (
    <div data-testid="agent-vm-monitor-panel" className="mt-4 min-w-0">
      {loading && !summary && !error ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
          Memuat data monitor VM {agentName}...
        </div>
      ) : unconfigured ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-800/40">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Monitor VM belum terkonfigurasi.
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Pasang variabel lingkungan{" "}
            <code className="font-mono">VM_MONITOR_URL</code> di server agar
            data VM {agentName} dapat ditampilkan di sini.
          </p>
        </div>
      ) : error && !summary ? (
        <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-5 text-center dark:border-red-900/60 dark:bg-red-950/30">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            data-testid="agent-vm-monitor-refresh"
            className="mt-3 inline-flex h-9 min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {refreshing ? "Menyegarkan..." : "Coba Lagi"}
          </button>
        </div>
      ) : !hasData ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-800/40">
          <p
            data-testid="agent-vm-monitor-status"
            className="text-base font-bold text-slate-700 dark:text-slate-200"
          >
            Belum ada data
          </p>
          <p
            data-testid="agent-vm-monitor-score"
            className="mt-1 text-xs text-slate-500 dark:text-slate-400"
          >
            Skor: —
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            VM {agentName} belum pernah mengirim laporan beban resource ke
            monitor.
          </p>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            data-testid="agent-vm-monitor-refresh"
            className="mt-3 inline-flex h-9 min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {refreshing ? "Menyegarkan..." : "Refresh"}
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col items-center">
              <svg
                viewBox="0 0 200 112"
                className="h-28 w-48 max-w-full overflow-visible"
                role="img"
                aria-label={
                  clampedScore !== null
                    ? `Skor beban VM ${agentName} ${Math.round(clampedScore)} dari 100, status ${displayLabel}`
                    : `Status beban VM ${agentName} ${displayLabel}, tanpa skor`
                }
              >
                <path
                  d={`M ${100 - GAUGE_RADIUS} 100 A ${GAUGE_RADIUS} ${GAUGE_RADIUS} 0 0 1 ${100 + GAUGE_RADIUS} 100`}
                  fill="none"
                  strokeWidth={14}
                  strokeLinecap="round"
                  className="stroke-slate-200 dark:stroke-slate-800"
                />
                {clampedScore !== null ? (
                  <>
                    <path
                      d={`M ${100 - GAUGE_RADIUS} 100 A ${GAUGE_RADIUS} ${GAUGE_RADIUS} 0 0 1 ${100 + GAUGE_RADIUS} 100`}
                      fill="none"
                      stroke={statusMeta.stroke}
                      strokeWidth={14}
                      strokeLinecap="round"
                      strokeDasharray={GAUGE_ARC_LENGTH}
                      strokeDashoffset={dashOffset}
                    />
                    <line
                      x1={100}
                      y1={100}
                      x2={needleX}
                      y2={needleY}
                      stroke={statusMeta.needle}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                    <circle
                      cx={100}
                      cy={100}
                      r={5}
                      fill={statusMeta.needle}
                    />
                  </>
                ) : (
                  <circle
                    cx={100}
                    cy={100}
                    r={4}
                    className="fill-slate-400 dark:fill-slate-600"
                  />
                )}
              </svg>
              <div className="-mt-1 flex w-44 items-baseline justify-between">
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  0
                </span>
                <span
                  data-testid="agent-vm-monitor-score"
                  className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50"
                >
                  {clampedScore !== null ? Math.round(clampedScore) : "—"}
                </span>
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  100
                </span>
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center text-center sm:items-start sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <span
                  data-testid="agent-vm-monitor-status"
                  className={`text-2xl font-bold tracking-tight ${statusMeta.textClass}`}
                >
                  {displayLabel}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
                >
                  {clampedScore !== null
                    ? `Skor ${Math.round(clampedScore)}/100`
                    : "Tanpa skor"}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs text-slate-600 sm:justify-start dark:text-slate-400">
                <span>{ageLabel ?? "Umur data tidak tersedia"}</span>
                {timeWita ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{timeWita}</span>
                  </>
                ) : null}
              </div>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing}
                  {...previewDisabledProps(isPreview)}
                  data-testid="agent-vm-monitor-refresh"
                  className="inline-flex h-9 min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  >
                    <path
                      d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.75v2.75h-2.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{refreshing ? "Menyegarkan..." : "Refresh"}</span>
                </button>
              </div>
            </div>
          </div>

          {notice ? (
            <p
              role="status"
              className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              {notice}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}

          <dl className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-200 pt-3.5 sm:grid-cols-4 dark:border-slate-800">
            <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                CPU
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatPercent(summary?.cpu)}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Load / Core
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatLoadCore(summary?.load_core)}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Memori Lokal
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatPercent(summary?.local_pct)}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Disk
              </dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatPercent(summary?.disk_pct)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
