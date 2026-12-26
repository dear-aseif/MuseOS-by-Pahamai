const MAX_SEARCH_HISTORY = 8;

export function searchHistoryStorageKey(userId: string): string {
  return `museos-search-history:${userId}`;
}

export function readSearchHistory(userId: string): string[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = window.localStorage.getItem(searchHistoryStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

export function addSearchHistory(userId: string, query: string): string[] {
  if (typeof window === "undefined" || !userId) return [];
  const trimmed = query.trim();
  if (trimmed.length < 2) return readSearchHistory(userId);

  const existing = readSearchHistory(userId);
  const lower = trimmed.toLowerCase();
  const next = [
    trimmed,
    ...existing.filter(
      (item) =>
        item.toLowerCase() !== lower && !lower.startsWith(item.toLowerCase())
    ),
  ].slice(0, MAX_SEARCH_HISTORY);

  try {
    window.localStorage.setItem(
      searchHistoryStorageKey(userId),
      JSON.stringify(next)
    );
  } catch {
    // Abaikan kuota penyimpanan penuh
  }

  window.dispatchEvent(
    new CustomEvent("museos:search-history-updated", {
      detail: { userId, history: next },
    })
  );

  return next;
}

export function clearSearchHistory(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.removeItem(searchHistoryStorageKey(userId));
  } catch {
    // Abaikan kegagalan storage
  }
  window.dispatchEvent(
    new CustomEvent("museos:search-history-updated", {
      detail: { userId, history: [] },
    })
  );
}
