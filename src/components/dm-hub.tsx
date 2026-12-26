"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AgentDisplayName } from "@/components/agent-display-name";
import { UserAvatar } from "@/components/user-avatar";
import { useLanguage } from "@/components/language-provider";
import type { Locale } from "@/lib/i18n";
import { getAgentDisplayParts } from "@/lib/workspace/agent-display-name";
import type {
  EnrichedAgentDmItem,
  EnrichedDmTarget,
} from "@/lib/workspace/dm-list";
import type { AgentPresenceItem } from "@/lib/workspace/presence";

interface DmHubProps {
  dmTargets: EnrichedDmTarget[];
  agentDmChannels: EnrichedAgentDmItem[];
  agentPresence: AgentPresenceItem[];
  isOwner: boolean;
}

function formatDmTimestampWita(iso: string | null, locale: Locale): string {
  if (!iso) return "";
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "";
    const now = new Date();
    const ymdFmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Makassar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    if (ymdFmt.format(dt) === ymdFmt.format(now)) {
      return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Makassar",
      }).format(dt);
    }
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Makassar",
    }).format(dt);
  } catch {
    return "";
  }
}

export function DmHub({
  dmTargets,
  agentDmChannels,
  agentPresence,
  isOwner,
}: DmHubProps) {
  const { locale, t } = useLanguage();
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const filteredTargets = useMemo(() => {
    if (!normalized) return dmTargets;
    return dmTargets.filter((item) => {
      const haystack = [
        item.display_name,
        item.target_key,
        item.subtitle,
        item.summary.last_message_preview ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [dmTargets, normalized]);

  const filteredAgentDms = useMemo(() => {
    if (!normalized) return agentDmChannels;
    return agentDmChannels.filter((item) => {
      const haystack = [
        item.label,
        ...item.participants.flatMap((p) => [p.name, p.slug]),
        item.summary.last_message_preview ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [agentDmChannels, normalized]);

  const totalUnread = useMemo(
    () => dmTargets.reduce((acc, item) => acc + item.summary.unread_count, 0),
    [dmTargets]
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="dm-hub">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50">
              {t("sidebar.directMessages")}
            </h2>
            {totalUnread > 0 ? (
              <span
                data-testid="dm-hub-total-unread"
                className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white"
              >
                {t("dmHub.unread", { count: totalUnread })}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {t("dmHub.subtitle")}
          </p>
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"
          />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("");
          }}
          placeholder={t("sidebar.searchDm")}
          aria-label={t("dmHub.searchAria")}
          data-testid="dm-hub-search-input"
          className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-2.5 pl-9 pr-4 text-[14px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-300 focus:bg-white dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-700 dark:focus:bg-slate-900"
        />
      </div>

      <section aria-labelledby="dm-hub-list-heading">
        <div className="mb-2 flex items-center justify-between">
          <h3
            id="dm-hub-list-heading"
            className="text-xs font-semibold text-slate-500 dark:text-slate-400"
          >
            {t("dmHub.yourConversations", { count: filteredTargets.length })}
          </h3>
        </div>

        {filteredTargets.length === 0 ? (
          <p
            data-testid="dm-hub-empty"
            className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400"
          >
            {normalized
              ? t("dmHub.noMatch", { query: query.trim() })
              : t("sidebar.noDmTargets")}
          </p>
        ) : (
          <ul
            data-testid="dm-hub-list"
            className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900"
          >
            {filteredTargets.map((item) => {
              const presence = !item.is_owner
                ? (agentPresence.find((p) => p.agent_slug === item.target_key) ??
                  null)
                : null;
              const presenceDotClass =
                presence?.state === "active"
                  ? "bg-emerald-500"
                  : presence?.state === "recent"
                    ? "bg-amber-400"
                    : "bg-slate-300 dark:bg-slate-600";
              const hasUnread = item.summary.unread_count > 0;
              const timeLabel = formatDmTimestampWita(item.summary.last_message_at, locale);
              const previewText = item.summary.last_message_preview
                ? item.summary.last_sender_is_self
                  ? t("sidebar.youPreview", { preview: item.summary.last_message_preview })
                  : item.summary.last_message_preview
                : t("sidebar.noMessageYet");

              return (
                <li key={item.target_key}>
                  <Link
                    href={`/dm/${item.dm_slug}`}
                    data-testid={`dm-hub-item-${item.target_key}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <span className="relative shrink-0">
                      <UserAvatar
                        name={
                          item.is_owner
                            ? item.display_name
                            : getAgentDisplayParts({
                                name: item.display_name,
                                slug: item.target_key,
                                platform: item.platform,
                              }).baseName
                        }
                        avatarUrl={item.avatar_url}
                        brandColor={item.brand_color}
                        sizeClassName="h-10 w-10 text-sm"
                        roundedClassName="rounded-full"
                        testId={`dm-hub-avatar-${item.target_key}`}
                      />
                      {!item.is_owner ? (
                        <span
                          aria-hidden="true"
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${presenceDotClass}`}
                        />
                      ) : null}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`truncate text-[15px] ${
                              hasUnread
                                ? "font-bold text-slate-950 dark:text-white"
                                : "font-semibold text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            {item.is_owner ? (
                              item.display_name
                            ) : (
                              <AgentDisplayName
                                agent={{
                                  name: item.display_name,
                                  slug: item.target_key,
                                  platform: item.platform,
                                }}
                              />
                            )}
                          </span>
                          {item.is_owner ? (
                            <span className="shrink-0 rounded-full bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold text-white dark:bg-slate-700 dark:text-slate-100">
                              Owner
                            </span>
                          ) : (
                            <span className="hidden truncate text-xs text-slate-500 sm:inline dark:text-slate-400">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                        {timeLabel ? (
                          <time
                            dateTime={item.summary.last_message_at ?? undefined}
                            data-testid={`dm-hub-time-${item.target_key}`}
                            className={`shrink-0 text-xs ${
                              hasUnread
                                ? "font-semibold text-slate-900 dark:text-slate-100"
                                : "text-slate-400 dark:text-slate-500"
                            }`}
                          >
                            {timeLabel}
                          </time>
                        ) : null}
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-3">
                        <p
                          data-testid={`dm-hub-preview-${item.target_key}`}
                          className={`truncate text-[13px] ${
                            hasUnread
                              ? "font-medium text-slate-800 dark:text-slate-200"
                              : item.summary.last_message_preview
                                ? "text-slate-500 dark:text-slate-400"
                                : "text-slate-400 dark:text-slate-500"
                          }`}
                        >
                          {previewText}
                        </p>

                        {hasUnread ? (
                          <span
                            data-testid={`dm-hub-unread-${item.target_key}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold leading-none text-white"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-white"
                              aria-hidden="true"
                            />
                            {item.summary.unread_count}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isOwner ? (
        <section
          aria-labelledby="dm-hub-agent-dm-heading"
          data-testid="dm-hub-agent-dm-section"
        >
          <div className="mb-2 flex items-center justify-between">
            <h3
              id="dm-hub-agent-dm-heading"
              className="text-xs font-semibold text-slate-500 dark:text-slate-400"
            >
              {t("dmHub.agentDmCount", { count: filteredAgentDms.length })}
            </h3>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {t("header.readOnly")}
            </span>
          </div>

          {filteredAgentDms.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {normalized
                ? t("dmHub.noAgentDmMatch", { query: query.trim() })
                : t("sidebar.noAgentDms")}
            </p>
          ) : (
            <ul
              data-testid="dm-hub-agent-dm-list"
              className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900"
            >
              {filteredAgentDms.map((item) => {
                const timeLabel = formatDmTimestampWita(item.summary.last_message_at, locale);
                const previewText = item.summary.last_message_preview
                  ? item.summary.last_sender_name
                    ? `${item.summary.last_sender_name}: ${item.summary.last_message_preview}`
                    : item.summary.last_message_preview
                  : t("sidebar.noMessageYet");

                return (
                  <li key={item.id}>
                    <Link
                      href={`/dm/${item.slug}`}
                      data-testid={`dm-hub-agent-dm-${item.slug}`}
                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <span className="flex shrink-0 -space-x-2">
                        {item.participants.slice(0, 2).map((participant) => (
                          <UserAvatar
                            key={participant.id}
                            name={participant.name}
                            avatarUrl={participant.avatar_url}
                            brandColor={participant.brand_color}
                            sizeClassName="h-8 w-8 text-xs"
                            roundedClassName="rounded-full"
                            className="ring-2 ring-white dark:ring-slate-900"
                          />
                        ))}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                              {item.label}
                            </span>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {t("sidebar.view")}
                            </span>
                          </div>
                          {timeLabel ? (
                            <time
                              dateTime={
                                item.summary.last_message_at ?? undefined
                              }
                              className="shrink-0 text-xs text-slate-400 dark:text-slate-500"
                            >
                              {timeLabel}
                            </time>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[13px] text-slate-500 dark:text-slate-400">
                          {previewText}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
