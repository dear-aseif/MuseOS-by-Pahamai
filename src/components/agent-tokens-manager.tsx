"use client";

import { AgentDisplayName } from "@/components/agent-display-name";
import { buttonClasses } from "@/components/ui/button";
import {
  previewDisabledProps,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AGENT_API_SCOPES,
  isAgentTokenExpired,
  isAgentTokenExpiringSoon,
  scopeLabel,
  type AgentApiScope,
  type AgentApiTokenView,
} from "@/lib/agent-api/tokens";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";

interface AgentOption {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
}

interface AgentTokensManagerProps {
  agents: AgentOption[];
  initialTokens: AgentApiTokenView[];
  initialNowIso?: string;
  /** Kunci panel ke satu agent (halaman detail agent): pemilih agent
   * disembunyikan dan daftar hanya memuat token agent itu. */
  fixedAgentId?: string;
  /** Mode halaman penuh (/agents/tokens) atau bagian di dalam halaman detail agent. */
  variant?: "page" | "section";
}

const MAX_INLINE_SCOPES = 2;

function formatWitaTimestamp(iso: string | null): string {
  if (!iso) return "Belum dipakai";
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Makassar",
    }).format(new Date(iso))} WITA`;
  } catch {
    return iso;
  }
}

function formatWitaCompactTimestamp(iso: string | null): string {
  if (!iso) return "Belum dipakai";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatWitaDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function copyTextSafe(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Lanjut ke cadangan execCommand di bawah.
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function AgentTokensManager({
  agents,
  initialTokens,
  initialNowIso,
  fixedAgentId,
  variant = "section",
}: AgentTokensManagerProps) {
  const isPreview = useIsPreview();
  const [tokens, setTokens] = useState<AgentApiTokenView[]>(initialTokens);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const [selectedAgentId, setSelectedAgentId] = useState(fixedAgentId ?? "");
  const [label, setLabel] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<"30" | "90">("90");
  const [selectedScopes, setSelectedScopes] = useState<AgentApiScope[]>(() =>
    AGENT_API_SCOPES.map((s) => s.value)
  );
  const [submitting, setSubmitting] = useState(false);
  const [modalErrorMsg, setModalErrorMsg] = useState<string | null>(null);
  const [pageErrorMsg, setPageErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Token asli hanya disimpan sementara di memori klien satu kali setelah dibuat.
  const [createdOneTimeToken, setCreatedOneTimeToken] = useState<{
    rawToken: string;
    label: string;
    agentName: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const agentSelectRef = useRef<HTMLSelectElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  const referenceNow = useMemo(
    () => (initialNowIso ? new Date(initialNowIso) : new Date()),
    [initialNowIso]
  );

  const fixedAgent = useMemo(
    () => (fixedAgentId ? agents.find((a) => a.id === fixedAgentId) ?? null : null),
    [agents, fixedAgentId]
  );

  const visibleTokens = useMemo(
    () =>
      fixedAgentId
        ? tokens.filter((t) => t.agent_id === fixedAgentId)
        : tokens,
    [fixedAgentId, tokens]
  );

  const activeCount = useMemo(
    () =>
      visibleTokens.filter(
        (t) => t.is_active && !isAgentTokenExpired(t.expires_at, referenceNow)
      ).length,
    [visibleTokens, referenceNow]
  );

  const trimmedSearch = searchQuery.trim().toLowerCase();

  const filteredTokens = useMemo(() => {
    if (!trimmedSearch) return visibleTokens;
    return visibleTokens.filter((item) => {
      const labelMatch = item.label.toLowerCase().includes(trimmedSearch);
      const prefixMatch = item.token_prefix.toLowerCase().includes(trimmedSearch);
      const agentNameMatch = (item.agent?.name ?? "")
        .toLowerCase()
        .includes(trimmedSearch);
      const agentDisplayMatch = item.agent
        ? formatAgentDisplayName(item.agent)
            .toLowerCase()
            .includes(trimmedSearch)
        : false;
      const agentSlugMatch = (item.agent?.slug ?? "")
        .toLowerCase()
        .includes(trimmedSearch);
      const scopeMatch = item.scopes.some(
        (sc) =>
          sc.toLowerCase().includes(trimmedSearch) ||
          scopeLabel(sc).toLowerCase().includes(trimmedSearch)
      );
      return (
        labelMatch ||
        prefixMatch ||
        agentNameMatch ||
        agentDisplayMatch ||
        agentSlugMatch ||
        scopeMatch
      );
    });
  }, [visibleTokens, trimmedSearch]);

  const openCreateModal = useCallback(() => {
    if (isPreview) return;
    setSelectedAgentId(fixedAgentId ?? "");
    setLabel("");
    setExpiresInDays("90");
    setSelectedScopes(AGENT_API_SCOPES.map((s) => s.value));
    setModalErrorMsg(null);
    setCreatedOneTimeToken(null);
    setCopied(false);
    setIsCreateModalOpen(true);
  }, [fixedAgentId, isPreview]);

  const closeCreateModal = useCallback(() => {
    if (submitting) return;
    setIsCreateModalOpen(false);
    setModalErrorMsg(null);
    setCreatedOneTimeToken(null);
    setCopied(false);
  }, [submitting]);

  // Fokus field pertama saat modal dibuka
  useEffect(() => {
    if (!isCreateModalOpen || createdOneTimeToken) return;
    const frame = requestAnimationFrame(() => {
      if (fixedAgentId) {
        labelInputRef.current?.focus();
      } else {
        agentSelectRef.current?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isCreateModalOpen, createdOneTimeToken, fixedAgentId]);

  // Tutup modal dengan tombol Escape
  useEffect(() => {
    if (!isCreateModalOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCreateModal();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCreateModalOpen, closeCreateModal]);

  function toggleScope(scope: AgentApiScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.filter((item) => item !== scope)
        : [...prev, scope]
    );
  }

  function selectAllScopes() {
    setSelectedScopes(AGENT_API_SCOPES.map((s) => s.value));
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (isPreview) return;
    setModalErrorMsg(null);
    setPageErrorMsg(null);
    setFeedback(null);

    const trimmedLabel = label.trim();
    if (!selectedAgentId) {
      setModalErrorMsg("Agent pemilik token wajib dipilih.");
      return;
    }
    if (!trimmedLabel) {
      setModalErrorMsg("Label token wajib diisi.");
      return;
    }
    if (selectedScopes.length === 0) {
      setModalErrorMsg("Pilih minimal satu izin (scope) untuk token.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agent_id: selectedAgentId,
          label: trimmedLabel,
          scopes: selectedScopes,
          expires_in_days: Number(expiresInDays),
        }),
      });
      const data = (await res.json()) as {
        token?: AgentApiTokenView;
        raw_token?: string;
        error?: string;
      };

      if (!res.ok || !data.token || !data.raw_token) {
        setModalErrorMsg(data.error ?? "Gagal membuat token API agent.");
        return;
      }

      setTokens((prev) => [data.token!, ...prev]);
      setCreatedOneTimeToken({
        rawToken: data.raw_token,
        label: data.token.label,
        agentName: data.token.agent
          ? formatAgentDisplayName(data.token.agent)
          : fixedAgent
            ? formatAgentDisplayName(fixedAgent)
            : "Agent",
      });
      setCopied(false);
      setLabel("");
      setExpiresInDays("90");
      setFeedback(`Token "${data.token.label}" berhasil dibuat.`);
    } catch {
      setModalErrorMsg("Gangguan jaringan saat membuat token API agent.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyToken() {
    if (!createdOneTimeToken) return;
    const ok = await copyTextSafe(createdOneTimeToken.rawToken);
    setCopied(ok);
  }

  async function handleRevokeToken(tokenId: string) {
    if (isPreview) return;
    setRevokingId(tokenId);
    setPageErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tokens/${tokenId}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        token?: AgentApiTokenView;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setPageErrorMsg(data.error ?? "Gagal mencabut token.");
        return;
      }

      setTokens((prev) =>
        prev.map((item) => (item.id === tokenId ? data.token! : item))
      );
      setConfirmRevokeId(null);
      setFeedback(
        `Token "${data.token.label}" telah dicabut dan tidak lagi berlaku.`
      );
    } catch {
      setPageErrorMsg("Gangguan jaringan saat mencabut token.");
    } finally {
      setRevokingId(null);
    }
  }

  const isPageVariant = variant === "page";
  const allStandardSelected =
    selectedScopes.length === AGENT_API_SCOPES.length;

  const headerContent = (
    <div
      className={
        isPageVariant
          ? "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
          : "flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-slate-800"
      }
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          {isPageVariant ? (
            <h1
              id="token-api-agent-heading"
              className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50"
            >
              Token API
            </h1>
          ) : (
            <h2
              id="token-api-agent-heading"
              className="text-base font-bold text-slate-950 sm:text-lg dark:text-slate-50"
            >
              Token API
            </h2>
          )}
          <span
            data-testid="tokens-count-badge"
            className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100/80 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300"
          >
            {activeCount} Aktif / {visibleTokens.length} Total
          </span>
        </div>
        <p
          data-testid="tokens-description"
          className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-400"
        >
          {fixedAgent
            ? `Kunci akses terprogram khusus agent ${getAgentDisplayParts(fixedAgent).baseName} pada endpoint `
            : "Kunci akses terprogram untuk agent pada endpoint "}
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
            /api/agent/*
          </span>
          . Hanya hash SHA-256 yang tersimpan di database.
        </p>
      </div>

      <button
        type="button"
        onClick={openCreateModal}
        disabled={agents.length === 0}
        {...previewDisabledProps(isPreview)}
        data-testid="open-create-token-modal-btn"
        className={buttonClasses("primary", "base", "base", "self-start sm:self-auto")}
      >
        <span aria-hidden="true">+</span>
        <span>Buat Token</span>
      </button>
    </div>
  );

  const tableBlock = (
    <div
      className={
        isPageVariant
          ? "mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
          : ""
      }
    >
      {/* Bilah pencarian di atas tabel */}
      <div className="flex flex-col gap-2 border-b border-slate-200/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="relative w-full sm:max-w-sm">
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="6" />
            <path strokeLinecap="round" d="M13.5 13.5L17 17" />
          </svg>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              fixedAgentId
                ? "Cari nama token, awalan, atau izin..."
                : "Cari nama token, agent, atau awalan..."
            }
            aria-label="Cari token API"
            data-testid="tokens-search-input"
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none sm:text-sm dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-600 dark:focus:bg-slate-950"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Hapus pencarian token"
              data-testid="tokens-search-clear"
              className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 6l8 8M14 6l-8 8"
                />
              </svg>
            </button>
          ) : null}
        </div>

        {trimmedSearch ? (
          <span
            data-testid="tokens-search-summary"
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            Menampilkan {filteredTokens.length} dari {visibleTokens.length} token
          </span>
        ) : null}
      </div>

      {/* Tabel Token API */}
      {visibleTokens.length === 0 ? (
        <div
          data-testid="tokens-empty"
          className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
        >
          Belum ada token API agent yang dibuat. Klik{" "}
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            + Buat Token
          </span>{" "}
          untuk membuat kunci baru.
        </div>
      ) : filteredTokens.length === 0 ? (
        <div
          data-testid="tokens-search-empty"
          className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
        >
          Tidak ada token yang cocok dengan pencarian{" "}
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            &ldquo;{searchQuery.trim()}&rdquo;
          </span>
          .
        </div>
      ) : (
        <div className="overflow-x-auto" data-testid="tokens-list">
          <table
            data-testid="tokens-table"
            className="w-full border-collapse text-left"
          >
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th scope="col" className="whitespace-nowrap px-4 py-2.5">
                  Nama token
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Agent
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Awalan
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Izin
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Terakhir dipakai
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Masa berlaku
                </th>
                <th
                  scope="col"
                  className="whitespace-nowrap px-4 py-2.5 text-right"
                >
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
              {filteredTokens.map((item) => {
                const isExpired = isAgentTokenExpired(
                  item.expires_at,
                  referenceNow
                );
                const isExpiringSoon =
                  !isExpired &&
                  isAgentTokenExpiringSoon(item.expires_at, referenceNow);
                const isEffectivelyActive = item.is_active && !isExpired;
                const isLegacyUnlimited =
                  item.is_active && !item.expires_at;
                const expiryWarningState = isExpired
                  ? "expired"
                  : isExpiringSoon
                    ? "soon"
                    : isLegacyUnlimited
                      ? "unlimited"
                      : "none";

                const statusLabel = !item.is_active
                  ? "Dicabut"
                  : isExpired
                    ? "Kedaluwarsa"
                    : "Aktif";
                const statusClass = !item.is_active
                  ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  : isExpired
                    ? "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300"
                    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300";
                const statusDotClass = !item.is_active
                  ? "bg-slate-400 dark:bg-slate-500"
                  : isExpired
                    ? "bg-rose-500"
                    : "bg-emerald-500";

                const expiryBadgeClass = isExpired
                  ? "inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300"
                  : isExpiringSoon || isLegacyUnlimited
                    ? "inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300"
                    : "text-slate-600 dark:text-slate-400";

                const visibleScopes = item.scopes.slice(0, MAX_INLINE_SCOPES);
                const extraScopeCount =
                  item.scopes.length - visibleScopes.length;
                const allScopeLabels = item.scopes.map(scopeLabel).join(", ");

                return (
                  <tr
                    key={item.id}
                    data-testid={`token-row-${item.id}`}
                    data-token-active={isEffectivelyActive ? "true" : "false"}
                    className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                      !item.is_active ? "opacity-65" : ""
                    }`}
                  >
                    {/* Nama token + status ringkas satu baris */}
                    <td className="max-w-[320px] px-4 py-3 align-middle">
                      <div className="flex items-center gap-2">
                        <span
                          title={item.label}
                          className="truncate text-sm font-medium text-slate-950 dark:text-slate-100"
                        >
                          {item.label}
                        </span>
                        <span
                          data-testid={`token-status-${item.id}`}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`}
                            aria-hidden="true"
                          />
                          {statusLabel}
                        </span>
                      </div>
                    </td>

                    {/* Agent */}
                    <td className="whitespace-nowrap px-3 py-3 align-middle">
                      {item.agent ? (
                        <span
                          className="agent-brand-pill inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={
                            {
                              "--agent-color": item.agent.brand_color,
                            } as React.CSSProperties
                          }
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: item.agent.brand_color }}
                            aria-hidden="true"
                          />
                          <AgentDisplayName
                            agent={item.agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Agent
                        </span>
                      )}
                    </td>

                    {/* Awalan */}
                    <td className="whitespace-nowrap px-3 py-3 align-middle">
                      <code
                        data-testid={`token-prefix-${item.id}`}
                        className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800/90 dark:text-slate-300"
                      >
                        {isPreview
                          ? `${item.token_prefix}••••••••`
                          : `${item.token_prefix}...`}
                      </code>
                    </td>

                    {/* Izin ringkas */}
                    <td
                      className="whitespace-nowrap px-3 py-3 align-middle"
                      title={allScopeLabels}
                    >
                      <div className="flex flex-nowrap items-center gap-1">
                        {visibleScopes.map((sc) => (
                          <span
                            key={sc}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
                          >
                            {scopeLabel(sc)}
                          </span>
                        ))}
                        {extraScopeCount > 0 ? (
                          <span
                            data-testid={`token-scopes-extra-${item.id}`}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            +{extraScopeCount}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    {/* Terakhir dipakai */}
                    <td className="whitespace-nowrap px-3 py-3 align-middle text-slate-600 dark:text-slate-400">
                      <span
                        data-testid={`token-last-used-${item.id}`}
                        title={
                          item.last_used_at
                            ? formatWitaTimestamp(item.last_used_at)
                            : "Belum pernah dipakai"
                        }
                      >
                        {formatWitaCompactTimestamp(item.last_used_at)}
                      </span>
                    </td>

                    {/* Masa berlaku */}
                    <td className="whitespace-nowrap px-3 py-3 align-middle">
                      <span
                        data-testid={`token-expiry-${item.id}`}
                        data-expiry-warning={expiryWarningState}
                        title={
                          item.expires_at
                            ? `Kedaluwarsa: ${formatWitaTimestamp(item.expires_at)}`
                            : "Token lama tanpa batas waktu. Buat token pengganti bermasa berlaku, pasang di agent, lalu cabut token ini."
                        }
                        className={expiryBadgeClass}
                      >
                        {item.expires_at
                          ? formatWitaDate(item.expires_at)
                          : "Tanpa batas (lama)"}
                      </span>
                    </td>

                    {/* Aksi Cabut di kanan */}
                    <td className="whitespace-nowrap px-4 py-3 text-right align-middle">
                      {item.is_active ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {confirmRevokeId === item.id && !isPreview ? (
                            <>
                              <button
                                type="button"
                                disabled={revokingId === item.id}
                                onClick={() => handleRevokeToken(item.id)}
                                data-testid={`confirm-revoke-token-${item.id}`}
                                className="inline-flex h-7 items-center justify-center rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
                              >
                                {revokingId === item.id
                                  ? "Mencabut..."
                                  : "Ya, Cabut"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeId(null)}
                                data-testid={`cancel-revoke-token-${item.id}`}
                                className="inline-flex h-7 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (isPreview) return;
                                setConfirmRevokeId(item.id);
                              }}
                              {...previewDisabledProps(isPreview)}
                              data-testid={`revoke-token-${item.id}`}
                              className="inline-flex h-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/80 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/80"
                            >
                              Cabut
                            </button>
                          )}
                        </div>
                      ) : (
                        <span
                          title={
                            item.revoked_at
                              ? `Dicabut pada ${formatWitaTimestamp(item.revoked_at)}`
                              : "Sudah dicabut"
                          }
                          className="text-[11px] text-slate-400 dark:text-slate-500"
                        >
                          Dicabut
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-labelledby="token-api-agent-heading"
      data-testid="agent-tokens-section"
      className={
        isPageVariant
          ? "w-full min-w-0"
          : "min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
      }
    >
      {headerContent}

      {pageErrorMsg ? (
        <div className={isPageVariant ? "mt-4" : "px-5 pt-4 sm:px-6"}>
          <p
            role="alert"
            data-testid="tokens-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 sm:text-sm dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {pageErrorMsg}
          </p>
        </div>
      ) : null}

      {feedback && !isCreateModalOpen ? (
        <div className={isPageVariant ? "mt-4" : "px-5 pt-4 sm:px-6"}>
          <p
            role="status"
            data-testid="tokens-feedback"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 sm:text-sm dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            {feedback}
          </p>
        </div>
      ) : null}

      {tableBlock}

      {/* Pop-up Modal Tengah Layar: Buat Token Baru & Tampilan Token Satu Kali */}
      {isCreateModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-token-modal-title"
          data-testid="create-token-modal"
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              !submitting &&
              !createdOneTimeToken
            ) {
              closeCreateModal();
            }
          }}
        >
          <div className="relative flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            {/* Header Modal */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 sm:px-6 dark:border-slate-800">
              <div className="min-w-0">
                <h3
                  id="create-token-modal-title"
                  className="text-base font-bold text-slate-950 sm:text-lg dark:text-slate-50"
                >
                  {createdOneTimeToken
                    ? "Token API Berhasil Dibuat"
                    : "Buat Token API"}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {createdOneTimeToken
                    ? `${createdOneTimeToken.agentName}: ${createdOneTimeToken.label}`
                    : fixedAgent
                      ? `Token baru akan terhubung langsung ke agent ${formatAgentDisplayName(fixedAgent)}.`
                      : "Pilih agent pemilik, nama token, dan izin akses yang dibutuhkan."}
                </p>
              </div>
              <button
                type="button"
                onClick={closeCreateModal}
                disabled={submitting}
                aria-label="Tutup pop-up buat token"
                data-testid="close-create-token-modal-btn"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  className="h-4 w-4"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {/* Isi Modal */}
            <div className="overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
              {createdOneTimeToken ? (
                <div
                  role="alert"
                  data-testid="one-time-token-banner"
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/70 dark:bg-amber-950/40">
                    <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
                      Salin dan simpan token sekarang
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-200/90">
                      Peringatan keamanan: token asli ini hanya tampil satu
                      kali. Setelah jendela ini ditutup atau halaman dimuat
                      ulang, token tidak dapat dilihat lagi di mana pun.
                    </p>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Token Asli
                    </span>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <code
                        data-testid="one-time-token-value"
                        className="block flex-1 break-all rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 font-mono text-xs font-semibold text-slate-950 select-all dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        {createdOneTimeToken.rawToken}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyToken}
                        data-testid="copy-one-time-token-btn"
                        className={buttonClasses("ghost", "base", "base", "shrink-0 text-xs!")}
                      >
                        {copied ? "Tersalin" : "Salin Token"}
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-slate-200/80 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={closeCreateModal}
                      data-testid="dismiss-one-time-token-btn"
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      Selesai
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleCreateToken}
                  data-testid="create-token-form"
                  className="space-y-4"
                >
                  {modalErrorMsg ? (
                    <p
                      role="alert"
                      data-testid="tokens-error"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                    >
                      {modalErrorMsg}
                    </p>
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {fixedAgentId ? null : (
                      <div className="sm:col-span-2">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label
                            htmlFor="token-agent-select"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                          >
                            Agent Pemilik
                          </label>
                          <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                            Wajib
                          </span>
                        </div>
                        <select
                          ref={agentSelectRef}
                          id="token-agent-select"
                          data-testid="token-agent-select"
                          required
                          value={selectedAgentId}
                          onChange={(e) => setSelectedAgentId(e.target.value)}
                          className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
                        >
                          <option value="">Pilih agent...</option>
                          {agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {formatAgentDisplayName(a)} ({a.slug})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="token-label-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Label Token
                        </label>
                        <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          Wajib
                        </span>
                      </div>
                      <input
                        ref={labelInputRef}
                        id="token-label-input"
                        data-testid="token-label-input"
                        type="text"
                        required
                        maxLength={120}
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        placeholder="Contoh: Worker Rutin Sam"
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor="token-expiry-select"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Masa berlaku
                        </label>
                        <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          Wajib
                        </span>
                      </div>
                      <select
                        id="token-expiry-select"
                        data-testid="token-expiry-select"
                        value={expiresInDays}
                        onChange={(e) =>
                          setExpiresInDays(e.target.value as "30" | "90")
                        }
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
                      >
                        <option value="30">30 hari</option>
                        <option value="90">90 hari (disarankan)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Izin Akses (Wajib)
                      </span>
                      <button
                        type="button"
                        onClick={selectAllScopes}
                        data-testid="token-select-all-scopes"
                        className={`text-xs font-semibold transition-colors ${
                          allStandardSelected
                            ? "text-slate-500 dark:text-slate-400"
                            : "text-slate-700 underline hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        Standar agent (semua izin)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {AGENT_API_SCOPES.map((scope) => {
                        const checked = selectedScopes.includes(scope.value);
                        return (
                          <label
                            key={scope.value}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                              checked
                                ? "border-slate-900 bg-slate-50 text-slate-950 dark:border-slate-200 dark:bg-slate-800/80 dark:text-slate-50"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleScope(scope.value)}
                              data-testid={`token-scope-${scope.value}`}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700"
                            />
                            <span className="min-w-0">
                              <span className="block font-semibold">
                                {scope.label}
                              </span>
                              <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {scope.value}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={closeCreateModal}
                      disabled={submitting}
                      data-testid="cancel-create-token-btn"
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || agents.length === 0}
                      data-testid="create-token-submit"
                      className={buttonClasses("primary", "base", "base")}
                    >
                      {submitting ? "Membuat Token..." : "Buat Token"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
