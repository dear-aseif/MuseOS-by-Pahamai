"use client";

import Link from "next/link";
import {
  useAppRouter,
  useAppSearchParams,
} from "@/lib/preview/navigation-context";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import type { ProjectItem } from "@/lib/workspace/projects";
import type {
  GlobalSearchResults,
  SearchTypeFilter,
} from "@/lib/workspace/search";
import { addSearchHistory } from "@/lib/workspace/search-history";
import { buttonClasses } from "@/components/ui/button";

export type ExtendedSearchTypeFilter = SearchTypeFilter | "projects";

interface AgentFilterOption {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
}

interface GlobalSearchProps {
  userId: string;
  agents: AgentFilterOption[];
  initialQuery: string;
  initialType: ExtendedSearchTypeFilter;
  initialAgentSlug: string;
  initialResults: GlobalSearchResults | null;
  initialError: string | null;
}

const VALID_EXTENDED_TYPES = new Set<string>([
  "all",
  "messages",
  "tasks",
  "projects",
  "files",
  "context",
]);

const TYPE_FILTERS: ReadonlyArray<{
  value: ExtendedSearchTypeFilter;
  label: string;
}> = [
  { value: "all", label: "Semua" },
  { value: "messages", label: "Pesan" },
  { value: "tasks", label: "Tugas" },
  { value: "projects", label: "Proyek" },
  { value: "context", label: "Konteks" },
  { value: "files", label: "Berkas" },
];

function formatDateTimeWita(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function GlobalSearch({
  userId,
  agents,
  initialQuery,
  initialType,
  initialAgentSlug,
  initialResults,
  initialError,
}: GlobalSearchProps) {
  const router = useAppRouter();
  const searchParams = useAppSearchParams();
  const urlQ = searchParams.get("q");
  const urlRawType = searchParams.get("type");
  const urlAgent = searchParams.get("agent");

  const resolvedType: ExtendedSearchTypeFilter =
    urlRawType !== null
      ? VALID_EXTENDED_TYPES.has(urlRawType)
        ? (urlRawType as ExtendedSearchTypeFilter)
        : "all"
      : initialType;
  const resolvedAgent =
    urlAgent !== null ? urlAgent.trim() || "all" : initialAgentSlug;

  const [query, setQuery] = useState(urlQ ?? initialQuery);
  const [prevUrlQ, setPrevUrlQ] = useState<string | null>(urlQ);
  if (urlQ !== prevUrlQ) {
    setPrevUrlQ(urlQ);
    if (urlQ !== null) {
      setQuery(urlQ);
    }
  }

  const typeFilter = resolvedType;
  const agentSlug = resolvedAgent;
  const [results, setResults] = useState<GlobalSearchResults | null>(
    initialResults
  );
  const [projectResults, setProjectResults] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const lastExecutedKeyRef = useRef<string>(
    initialQuery.trim().length >= 2 && initialType !== "projects"
      ? `${initialQuery.trim()}|${initialType}|${initialAgentSlug}`
      : ""
  );

  const syncUrlParams = useCallback(
    (
      nextQuery: string,
      nextType: ExtendedSearchTypeFilter,
      nextAgent: string
    ) => {
      const qs = new URLSearchParams();
      const trimmed = nextQuery.trim();
      if (trimmed) qs.set("q", trimmed);
      if (nextType && nextType !== "all") qs.set("type", nextType);
      if (nextAgent && nextAgent !== "all") qs.set("agent", nextAgent);
      const str = qs.toString();
      router.replace(str ? `/search?${str}` : "/search", { scroll: false });
    },
    [router]
  );

  const runSearch = useCallback(
    async (
      nextQuery: string,
      nextType: ExtendedSearchTypeFilter,
      nextAgent: string,
      options?: { recordHistory?: boolean }
    ) => {
      const trimmed = nextQuery.trim();
      if (trimmed.length < 2) {
        setErrorMsg("Masukkan minimal 2 karakter untuk mencari.");
        setResults(null);
        setProjectResults([]);
        return;
      }

      const execKey = `${trimmed}|${nextType}|${nextAgent}`;
      lastExecutedKeyRef.current = execKey;

      if (options?.recordHistory !== false) {
        addSearchHistory(userId, trimmed);
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        if (nextType === "projects") {
          const res = await fetch("/api/projects", { cache: "no-store" });
          const data = (await res.json()) as {
            projects?: ProjectItem[];
            error?: string;
          };
          if (!res.ok) {
            setErrorMsg(data.error ?? "Gagal menjalankan pencarian proyek.");
            setResults(null);
            setProjectResults([]);
            return;
          }
          const lower = trimmed.toLowerCase();
          const matched = (data.projects ?? []).filter((p) => {
            const matchesText =
              p.name.toLowerCase().includes(lower) ||
              p.code.toLowerCase().includes(lower) ||
              (p.description ?? "").toLowerCase().includes(lower);
            if (!matchesText) return false;
            if (nextAgent !== "all") {
              return p.member_agents.some((a) => a.slug === nextAgent);
            }
            return true;
          });
          setProjectResults(matched);
          setResults({
            query: trimmed,
            type: "all",
            agentSlug: nextAgent,
            totalCount: matched.length,
            messages: [],
            tasks: [],
            files: [],
            contexts: [],
          });
          return;
        }

        const qs = new URLSearchParams({
          q: trimmed,
          type: nextType,
          agent: nextAgent,
        });
        const res = await fetch(`/api/search?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as GlobalSearchResults & {
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(data.error ?? "Gagal menjalankan pencarian.");
          setResults(null);
          setProjectResults([]);
          return;
        }
        setProjectResults([]);
        setResults(data);
      } catch {
        setErrorMsg("Koneksi terputus saat mencari.");
      } finally {
        setLoading(false);
      }
    },
    [userId]
  );

  // Jalankan pencarian otomatis saat query param (?q=, ?type=, ?agent=) berubah dari sidebar
  const effectiveQueryFromUrl = (urlQ ?? query).trim();
  useEffect(() => {
    if (effectiveQueryFromUrl.length < 2) return;
    const execKey = `${effectiveQueryFromUrl}|${typeFilter}|${agentSlug}`;
    if (lastExecutedKeyRef.current === execKey) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        void runSearch(effectiveQueryFromUrl, typeFilter, agentSlug, {
          recordHistory: false,
        });
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [effectiveQueryFromUrl, typeFilter, agentSlug, runSearch]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    syncUrlParams(query, typeFilter, agentSlug);
    void runSearch(query, typeFilter, agentSlug);
  }

  function handleTypeChange(nextType: ExtendedSearchTypeFilter) {
    syncUrlParams(query, nextType, agentSlug);
    if (query.trim().length >= 2) {
      void runSearch(query, nextType, agentSlug, { recordHistory: false });
    }
  }

  function handleAgentChange(nextAgent: string) {
    syncUrlParams(query, typeFilter, nextAgent);
    if (query.trim().length >= 2) {
      void runSearch(query, typeFilter, nextAgent, { recordHistory: false });
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="global-search">
      {/* Header & Form Pencarian */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
          Pencarian Global
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Cari pesan channel, DM Anda, tugas proyek, file, dan Konteks Bersama
          sesuai hak akses akun Anda.
        </p>

        <form
          onSubmit={handleSubmit}
          data-testid="search-form"
          className="mt-4 flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik kata kunci (minimal 2 karakter)..."
            data-testid="search-query-input"
            aria-label="Kata kunci pencarian"
            className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
          />
          <button
            type="submit"
            disabled={loading}
            data-testid="search-submit-btn"
            className={buttonClasses("secondary", "base", "base", "shrink-0 px-5")}
          >
            {loading ? "Mencari..." : "Cari"}
          </button>
        </form>

        {/* Saringan jenis & divisi */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Saring jenis hasil"
          >
            {TYPE_FILTERS.map((f) => {
              const active = typeFilter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => handleTypeChange(f.value)}
                  data-testid={`search-type-filter-${f.value}`}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Divisi:</span>
            <select
              value={agentSlug}
              onChange={(e) => handleAgentChange(e.target.value)}
              data-testid="search-agent-select"
              className="min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-slate-400"
            >
              <option value="all">Semua Divisi</option>
              {agents.map((a) => (
                <option key={a.id} value={a.slug}>
                  {formatAgentDisplayName(a)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          data-testid="search-error"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Hasil Pencarian */}
      {results ? (
        results.totalCount === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900"
            data-testid="search-empty-state"
          >
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tidak ada hasil untuk kata kunci &quot;{results.query}&quot;.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Coba kata kunci lain atau ubah saringan jenis dan divisi di atas.
            </p>
          </div>
        ) : (
          <div className="space-y-5" data-testid="search-results">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Ditemukan{" "}
              <span
                className="font-bold text-slate-900 dark:text-slate-100"
                data-testid="search-total-count"
              >
                {results.totalCount}
              </span>{" "}
              hasil untuk &quot;{results.query}&quot;
            </p>

            {/* Kelompok Proyek (saat saringan Proyek aktif) */}
            {projectResults.length > 0 ? (
              <section
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="search-group-projects"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                    Proyek
                  </h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {projectResults.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {projectResults.map((p) => (
                    <li
                      key={p.id}
                      data-testid="search-result-project"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-600"
                    >
                      <Link href={`/projects/${p.id}/board`} className="block">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[12px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {p.code}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {p.status === "archived" ? "Terarsip" : "Aktif"}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-slate-950 hover:underline dark:text-slate-50">
                          {p.name}
                        </p>
                        {p.description ? (
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            {p.description}
                          </p>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Kelompok 1: Pesan */}
            {results.messages.length > 0 ? (
              <section
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="search-group-messages"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">Pesan</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {results.messages.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {results.messages.map((m) => (
                    <li
                      key={m.id}
                      data-testid="search-result-message"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-600"
                    >
                      <Link href={m.href} className="block">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {m.senderIsOwner ? (
                            <>
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {m.senderName}
                              </span>
                              <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                                Owner
                              </span>
                            </>
                          ) : m.senderAgent ? (
                            <span
                              className="agent-brand-pill rounded-full px-2 py-0.5 text-[12px] font-semibold"
                              style={{ "--agent-color": m.senderAgent.brand_color } as React.CSSProperties}
                            >
                              <AgentDisplayName
                                agent={m.senderAgent}
                                platformClassName="font-normal opacity-75"
                              />
                            </span>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {m.senderName}
                            </span>
                          )}
                          <span className="rounded-full bg-white px-2 py-0.5 text-[12px] font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                            {m.channelName}
                          </span>
                          <span className="text-[12px] text-slate-400 sm:ml-auto dark:text-slate-400">
                            {formatDateTimeWita(m.createdAt)} WITA
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200">
                          {m.snippet}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Kelompok 2: Tugas */}
            {results.tasks.length > 0 ? (
              <section
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="search-group-tasks"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">Tugas</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {results.tasks.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {results.tasks.map((t) => (
                    <li
                      key={t.id}
                      data-testid="search-result-task"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-600"
                    >
                      <Link href={t.href} className="block">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[12px] font-semibold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                            {t.statusLabel}
                          </span>
                          <span className="font-medium text-slate-600 dark:text-slate-400">
                            Proyek: {t.projectName}
                          </span>
                          {t.agent ? (
                            <span
                              className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold"
                              style={{ "--agent-color": t.agent.brand_color } as React.CSSProperties}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: t.agent.brand_color }}
                                aria-hidden="true"
                              />
                              <AgentDisplayName
                                agent={t.agent}
                                platformClassName="font-normal opacity-75"
                              />
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-slate-950 hover:underline dark:text-slate-50">
                          {t.title}
                        </p>
                        {t.descriptionSnippet ? (
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            {t.descriptionSnippet}
                          </p>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Kelompok 3: File */}
            {results.files.length > 0 ? (
              <section
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="search-group-files"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">File</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {results.files.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {results.files.map((f) => (
                    <li
                      key={f.id}
                      data-testid="search-result-file"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-600"
                    >
                      <Link href={f.href} className="block">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-slate-950 hover:underline dark:text-slate-50">
                            {f.fileName}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">{f.sizeLabel}</span>
                          {f.taskTitle ? (
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[12px] font-semibold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                              Tugas: {f.taskTitle}
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[12px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              File Proyek
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          Proyek: {f.projectName} / Diunggah oleh{" "}
                          {f.uploaderName}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Kelompok 4: Konteks Bersama */}
            {results.contexts.length > 0 ? (
              <section
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="search-group-context"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
                    Konteks Bersama
                  </h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {results.contexts.length}
                  </span>
                </div>
                <ul className="mt-3 space-y-2.5">
                  {results.contexts.map((c) => (
                    <li
                      key={c.id}
                      data-testid="search-result-context"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-600"
                    >
                      <Link href={c.href} className="block">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[12px] font-semibold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                            {c.categoryLabel}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            oleh {c.authorName}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-slate-950 hover:underline dark:text-slate-50">
                          {c.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                          {c.snippet}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
