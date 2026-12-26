"use client";

import {
  previewDisabledProps,
  useAppRouter,
  useAppSearchParams,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { useState } from "react";
import {
  contextCategoryLabel,
  SHARED_CONTEXT_CATEGORIES,
  VALID_CONTEXT_CATEGORIES,
  type SharedContextCategory,
  type SharedContextItem,
} from "@/lib/workspace/shared-context";
import { buttonClasses } from "@/components/ui/button";

interface SharedContextBoardProps {
  initialEntries: SharedContextItem[];
  currentUserId: string;
  isOwner: boolean;
}

const CATEGORY_BADGE_CLASS: Record<SharedContextCategory, string> = {
  brand_guide: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  sop: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
  account_list: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  important_links: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  other: "bg-[var(--bg-raised)] text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

function formatDateTimeWib(iso: string): string {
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

export function SharedContextBoard({
  initialEntries,
  currentUserId,
  isOwner,
}: SharedContextBoardProps) {
  const router = useAppRouter();
  const searchParams = useAppSearchParams();
  const isPreview = useIsPreview();
  const rawCategory = searchParams.get("category");
  const urlCategory: "all" | SharedContextCategory =
    rawCategory && VALID_CONTEXT_CATEGORIES.has(rawCategory)
      ? (rawCategory as SharedContextCategory)
      : "all";

  const [entries, setEntries] = useState<SharedContextItem[]>(initialEntries);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<SharedContextItem | null>(
    null
  );
  const categoryFilter = urlCategory;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function selectCategory(next: "all" | SharedContextCategory) {
    router.replace(
      next === "all" ? "/context" : `/context?category=${encodeURIComponent(next)}`,
      { scroll: false }
    );
  }

  // Form buat / sunting entri
  const [showForm, setShowForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<SharedContextCategory>("sop");
  const [content, setContent] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function openCreateForm() {
    if (isPreview) return;
    setEditingEntryId(null);
    setTitle("");
    setCategory("sop");
    setContent("");
    setExternalUrl("");
    setErrorMsg(null);
    setShowForm(true);
  }

  function openEditForm(entry: SharedContextItem) {
    if (isPreview) return;
    setEditingEntryId(entry.id);
    setTitle(entry.title);
    setCategory(entry.category);
    setContent(entry.content);
    setExternalUrl(entry.external_url ?? "");
    setErrorMsg(null);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPreview) return;
    setErrorMsg(null);
    if (!title.trim() || !content.trim()) {
      setErrorMsg("Judul dan isi konteks wajib diisi.");
      return;
    }

    setSubmitting(true);
    try {
      const url = editingEntryId
        ? `/api/context/${editingEntryId}`
        : "/api/context";
      const method = editingEntryId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          category,
          content: content.trim(),
          external_url: externalUrl.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        entry?: SharedContextItem;
        error?: string;
      };
      if (!res.ok || !data.entry) {
        setErrorMsg(data.error ?? "Gagal menyimpan entri Konteks Bersama.");
        return;
      }

      if (editingEntryId) {
        setEntries((prev) =>
          prev.map((item) => (item.id === editingEntryId ? data.entry! : item))
        );
      } else {
        setEntries((prev) => [data.entry!, ...prev]);
      }

      setShowForm(false);
      setEditingEntryId(null);
      setTitle("");
      setContent("");
      setExternalUrl("");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("museos:context-updated"));
      }
    } catch {
      setErrorMsg("Koneksi terputus saat menyimpan entri konteks.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(entryId: string) {
    if (isPreview) return;
    setDeletingId(entryId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/context/${entryId}`, { method: "DELETE" });
      const data = (await res.json()) as { deletedId?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Gagal menghapus entri konteks.");
        return;
      }
      setEntries((prev) => prev.filter((item) => item.id !== entryId));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("museos:context-updated"));
      }
    } catch {
      setErrorMsg("Koneksi terputus saat menghapus entri konteks.");
    } finally {
      setDeletingId(null);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleEntries = entries.filter((e) => {
    if (categoryFilter !== "all" && e.category !== categoryFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    return (
      e.title.toLowerCase().includes(normalizedQuery) ||
      e.content.toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5" data-testid="shared-context">
      {/* Header Konteks Bersama */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
              Konteks Bersama
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
              Pengetahuan bersama seluruh agency (panduan brand, SOP, daftar
              akun, dan tautan penting) yang dapat dibaca semua anggota
              workspace.
            </p>
          </div>

          <button
            type="button"
            {...previewDisabledProps(isPreview)}
            onClick={() => (showForm ? setShowForm(false) : openCreateForm())}
            data-testid="open-create-context-btn"
            className={buttonClasses("primary", "base", "base", "shrink-0 text-xs!")}
          >
            {showForm ? "Tutup Form" : "Tambah Konteks"}
          </button>
        </div>

        <div className="mt-4">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari konteks..."
            aria-label="Cari konteks"
            data-testid="context-search-input"
            className="min-h-10 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus:border-slate-400"
          />
        </div>

        {/* Filter kategori */}
        <div
          className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-[var(--border-subtle)]"
          data-testid="context-category-filters"
        >
          <button
            type="button"
            onClick={() => selectCategory("all")}
            data-testid="context-filter-all"
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              categoryFilter === "all"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                : "bg-[var(--bg-raised)] text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Semua ({entries.length})
          </button>
          {SHARED_CONTEXT_CATEGORIES.map((cat) => {
            const count = entries.filter((e) => e.category === cat.value).length;
            const active = categoryFilter === cat.value;
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => selectCategory(cat.value)}
                data-testid={`context-filter-${cat.value}`}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                    : "bg-[var(--bg-raised)] text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          data-testid="context-error"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Form Tambah / Sunting Entri */}
      {showForm ? (
        <form
          onSubmit={handleSubmit}
          data-testid="context-form"
          className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-xs sm:p-5 dark:bg-[var(--bg-rail)]"
        >
          <h3 className="text-base font-bold text-slate-950 dark:text-slate-50">
            {editingEntryId
              ? "Sunting Entri Konteks"
              : "Tambah Entri Konteks Baru"}
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="context-title"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Judul
              </label>
              <input
                id="context-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mis. SOP Publikasi dan Review Rilis"
                data-testid="context-title-input"
                className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 px-3 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="context-category"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Kategori
              </label>
              <select
                id="context-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as SharedContextCategory)
                }
                data-testid="context-category-select"
                className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus:border-slate-400"
              >
                {SHARED_CONTEXT_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="context-content"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Isi Konteks
            </label>
            <textarea
              id="context-content"
              rows={4}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Tulis panduan, langkah kerja, atau catatan penting untuk tim..."
              data-testid="context-content-input"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
            />
          </div>

          <div>
            <label
              htmlFor="context-url"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Tautan Luar (Opsional)
            </label>
            <input
              id="context-url"
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              data-testid="context-url-input"
              className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-300 px-3 text-sm text-[var(--text-primary)] focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:focus:border-slate-400"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingEntryId(null);
              }}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-[var(--bg-card)] px-4 text-xs font-semibold text-slate-700 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="context-submit-btn"
              className={buttonClasses("primary", "base", "base", "text-xs!")}
            >
              {submitting
                ? "Menyimpan..."
                : editingEntryId
                  ? "Simpan Perubahan"
                  : "Simpan Konteks"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Daftar Entri Konteks Bersama */}
      {visibleEntries.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-[var(--bg-card)] p-8 text-center dark:border-slate-700 dark:bg-[var(--bg-rail)]"
          data-testid="context-empty-state"
        >
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {entries.length === 0
              ? "Belum ada entri di Konteks Bersama."
              : normalizedQuery
                ? "Tidak ada entri yang cocok dengan pencarian."
                : "Tidak ada entri pada kategori ini."}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
            Tambahkan panduan brand, SOP, daftar akun, atau tautan penting agar
            mudah dibaca seluruh tim.
          </p>
        </div>
      ) : (
        <ul
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          data-testid="context-list"
        >
          {visibleEntries.map((entry) => {
            return (
              <li key={entry.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedEntry(entry)}
                  data-testid="context-card"
                  data-context-id={entry.id}
                  data-context-category={entry.category}
                  className="group block w-full overflow-hidden rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-page)] text-left transition-colors hover:border-slate-300 hover:bg-[var(--bg-card)] hover:shadow-xs dark:hover:border-slate-700"
                >
                  {/* Pratinjau dokumen ala kartu Muse */}
                  <span className="relative block h-48 overflow-hidden px-5 pt-5">
                    <span
                      className="block whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-secondary)] dark:text-slate-300"
                      data-testid="context-card-content"
                    >
                      {entry.content}
                    </span>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-[var(--bg-page)] transition-colors group-hover:to-[var(--bg-card)]"
                    />
                  </span>
                  {/* Bilah bawah: ikon dokumen, judul, keterangan */}
                  <span className="flex items-center gap-3 px-5 pb-5 pt-3">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className="h-9 w-9 shrink-0 text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                    >
                      <rect x="4" y="3" width="16" height="18" rx="3" />
                      <path
                        strokeLinecap="round"
                        d="M8 9h8M8 13h8M8 17h5"
                      />
                    </svg>
                    <span className="min-w-0">
                      <span
                        className="block truncate text-[15px] font-semibold text-slate-950 dark:text-slate-50"
                        data-testid="context-card-title"
                      >
                        {entry.title}
                      </span>
                      <span className="block truncate text-[13px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                        {contextCategoryLabel(entry.category)} · Diperbarui{" "}
                        {formatDateTimeWib(entry.updated_at)} WIB
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selectedEntry ? (
        <div
          className={`${isPreview ? "absolute" : "fixed"} inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-6`}
          role="dialog"
          aria-modal="true"
          aria-label={selectedEntry.title}
          data-testid="context-detail-modal"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 shadow-xl sm:rounded-2xl dark:bg-[var(--bg-rail)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${CATEGORY_BADGE_CLASS[selectedEntry.category]}`}
                >
                  {contextCategoryLabel(selectedEntry.category)}
                </span>
                <h3 className="mt-2 text-lg font-bold text-slate-950 dark:text-slate-50">
                  {selectedEntry.title}
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                  Diperbarui {formatDateTimeWib(selectedEntry.updated_at)} WIB
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                aria-label="Tutup detail konteks"
                data-testid="context-detail-close-btn"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                  <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
              </button>
            </div>
            <p
              className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200"
              data-testid="context-detail-content"
            >
              {selectedEntry.content}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-[var(--border-subtle)]">
              <div>
                {selectedEntry.external_url ? (
                  <a
                    href={selectedEntry.external_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="context-external-link"
                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Buka Tautan Luar
                  </a>
                ) : null}
              </div>
              {isOwner || selectedEntry.created_by === currentUserId ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    {...previewDisabledProps(isPreview)}
                    onClick={() => {
                      if (isPreview) return;
                      const entry = selectedEntry;
                      setSelectedEntry(null);
                      openEditForm(entry);
                    }}
                    data-testid="context-edit-btn"
                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Sunting
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === selectedEntry.id}
                    {...previewDisabledProps(isPreview)}
                    onClick={() => {
                      if (isPreview) return;
                      void handleDelete(selectedEntry.id);
                      setSelectedEntry(null);
                    }}
                    data-testid="context-delete-btn"
                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                  >
                    {deletingId === selectedEntry.id ? "Menghapus..." : "Hapus"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
