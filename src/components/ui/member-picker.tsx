"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { Avatar } from "@/components/ui/avatar";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";

/**
 * Pemilih anggota resmi design system MuseOS. Dropdown multi-pilih dengan
 * pencarian, Pilih Semua dan Kosongkan, menggantikan chip yang membengkak
 * saat agent banyak. Satu komponen untuk semua tempat memilih anggota atau
 * agent: buat kanal, proyek, divisi, penanggung jawab rutinitas.
 */
export interface MemberPickerOption {
  id: string;
  name: string;
  slug?: string;
  platform?: string | null;
  avatarUrl?: string | null;
  brandColor?: string | null;
  subtitle?: string | null;
}

interface MemberPickerProps {
  options: MemberPickerOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Awalan testid: tombol `${testIdPrefix}-toggle`, baris `${testIdPrefix}-${slug|id}` */
  testIdPrefix?: string;
  emptyText?: string;
}

export function MemberPicker({
  options,
  selectedIds,
  onChange,
  placeholder = "Pilih anggota",
  disabled = false,
  testIdPrefix = "member-picker",
  emptyText = "Belum ada agent.",
}: MemberPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selected = useMemo(
    () => options.filter((o) => selectedIds.includes(o.id)),
    [options, selectedIds]
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const displayName = formatAgentDisplayName({
        name: o.name,
        slug: o.slug,
        platform: o.platform,
      });
      return (
        o.name.toLowerCase().includes(q) ||
        (o.slug ?? "").toLowerCase().includes(q) ||
        displayName.toLowerCase().includes(q)
      );
    });
  }, [options, query]);

  const toggle = (id: string) =>
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id]
    );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={`${testIdPrefix}-toggle`}
        className="flex min-h-10 w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-left text-sm text-slate-900 outline-none transition-colors hover:border-slate-400 focus:border-slate-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:border-slate-600 dark:focus:border-slate-400"
      >
        {selected.length === 0 ? (
          <span className="flex-1 text-slate-400 dark:text-slate-500">
            {placeholder}
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="flex -space-x-1.5">
              {selected.slice(0, 5).map((o) => (
                <Avatar
                  key={o.id}
                  name={
                    getAgentDisplayParts({
                      name: o.name,
                      slug: o.slug,
                      platform: o.platform,
                    }).baseName
                  }
                  avatarUrl={o.avatarUrl}
                  brandColor={o.brandColor}
                  size="xs"
                  className="ring-2 ring-white dark:ring-slate-900"
                />
              ))}
            </span>
            <span className="truncate font-medium">
              {selected.length === options.length
                ? `Semua (${selected.length})`
                : `${selected.length} terpilih: ${selected
                    .map((o) =>
                      formatAgentDisplayName({
                        name: o.name,
                        slug: o.slug,
                        platform: o.platform,
                      })
                    )
                    .join(", ")}`}
            </span>
          </span>
        )}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open ? (
        <div
          role="listbox"
          aria-multiselectable="true"
          data-testid={`${testIdPrefix}-panel`}
          className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 p-2 dark:border-slate-800">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari agent..."
              autoFocus
              data-testid={`${testIdPrefix}-search`}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-slate-400"
            />
            <button
              type="button"
              onClick={() => onChange(options.map((o) => o.id))}
              data-testid={`${testIdPrefix}-select-all`}
              className="shrink-0 text-[11px] font-semibold text-slate-600 hover:text-slate-950 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
            >
              Pilih Semua
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              data-testid={`${testIdPrefix}-clear`}
              className="shrink-0 text-[11px] font-semibold text-slate-600 hover:text-slate-950 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
            >
              Kosongkan
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto p-1.5">
            {options.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
                {emptyText}
              </p>
            ) : filtered.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
                Tidak ada agent cocok dengan pencarian.
              </p>
            ) : (
              filtered.map((o) => {
                const checked = selectedIds.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    data-selected={checked ? "true" : "false"}
                    data-testid={`${testIdPrefix}-${o.slug ?? o.id}`}
                    onClick={() => toggle(o.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                      checked
                        ? "bg-slate-100 text-slate-950 dark:bg-slate-800 dark:text-slate-50"
                        : "text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                          : "border-slate-300 dark:border-slate-600"
                      }`}
                      aria-hidden="true"
                    >
                      {checked ? (
                        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3 w-3">
                          <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 010 1.42l-7.25 7.25a1 1 0 01-1.415 0l-3.25-3.25a1 1 0 111.414-1.42l2.543 2.543 6.543-6.543a1 1 0 011.415 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      ) : null}
                    </span>
                    <Avatar
                      name={
                    getAgentDisplayParts({
                      name: o.name,
                      slug: o.slug,
                      platform: o.platform,
                    }).baseName
                  }
                      avatarUrl={o.avatarUrl}
                      brandColor={o.brandColor}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        <AgentDisplayName
                          agent={{
                            name: o.name,
                            slug: o.slug,
                            platform: o.platform,
                          }}
                        />
                      </span>
                      {o.subtitle ? (
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {o.subtitle}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {selected.length} dari {options.length} terpilih
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              data-testid={`${testIdPrefix}-done`}
              className="text-[11px] font-semibold text-slate-700 hover:text-slate-950 hover:underline dark:text-slate-300 dark:hover:text-slate-100"
            >
              Selesai
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
