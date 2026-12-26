export const SIDEBAR_ORDER_SECTIONS = [
  "general",
  "division",
  "project",
  "routines",
] as const;

export type SidebarOrderSection = (typeof SIDEBAR_ORDER_SECTIONS)[number];

export const SIDEBAR_ORDER_MAX_ITEMS = 500;
export const SIDEBAR_ORDER_STEP = 10;

/**
 * Daftar slug kanal bawaan sistem yang tidak boleh dihapus atau diarsipkan.
 * Mencakup slug asli di database (umum, pengumuman) serta alias nama tampilan
 * sistem agar aman terhadap kanal sistem lain.
 */
export const SYSTEM_CHANNEL_SLUGS = new Set<string>([
  "umum",
  "pengumuman",
  "ruang-umum",
  "pengumuman-resmi",
  "otak-bersama",
  "shared-context",
  "rutinitas",
  "laporan-harian",
]);

export function isSidebarOrderSection(
  value: unknown
): value is SidebarOrderSection {
  return (
    typeof value === "string" &&
    (SIDEBAR_ORDER_SECTIONS as readonly string[]).includes(value)
  );
}

export function isSystemChannelSlug(slug: string): boolean {
  return SYSTEM_CHANNEL_SLUGS.has(slug.trim().toLowerCase());
}

export function canArchiveGeneralChannel(channel: {
  kind: string;
  slug: string;
}): boolean {
  return channel.kind === "general" && !isSystemChannelSlug(channel.slug);
}

/**
 * Membandingkan dua nilai sort_order nullable.
 * - Jika keduanya angka: urut menaik (kecil di atas).
 * - Jika keduanya null/undefined: 0 (lanjut ke urutan bawaan).
 * - Jika hanya satu yang punya angka: yang null dianggap lebih dulu
 *   sehingga item baru yang diberi sort_order besar masuk ke paling bawah.
 */
export function compareSortOrder(
  a: number | null | undefined,
  b: number | null | undefined
): number {
  const hasA = typeof a === "number" && Number.isFinite(a);
  const hasB = typeof b === "number" && Number.isFinite(b);
  if (hasA && hasB) {
    if (a !== b) return a - b;
    return 0;
  }
  if (hasA && !hasB) return 1;
  if (!hasA && hasB) return -1;
  return 0;
}

/**
 * Menghitung sort_order berikutnya agar kanal/item baru selalu masuk
 * di paling bawah bagiannya.
 */
export function computeNextSortOrder(
  existingSortOrders: ReadonlyArray<number | null | undefined>,
  existingCount = existingSortOrders.length
): number {
  let maxOrder = -1;
  for (const val of existingSortOrders) {
    if (typeof val === "number" && Number.isFinite(val) && val > maxOrder) {
      maxOrder = val;
    }
  }
  if (maxOrder >= 0) {
    return maxOrder + SIDEBAR_ORDER_STEP;
  }
  return Math.max(0, existingCount) * SIDEBAR_ORDER_STEP;
}

/**
 * Menyusun ulang array ID saat sourceId dijatuhkan sebelum atau sesudah targetId
 * di dalam bagian yang sama. Mengembalikan array baru, atau array asal bila tidak berubah.
 */
export function reorderIdsByTarget(
  ids: readonly string[],
  sourceId: string,
  targetId: string,
  position: "before" | "after"
): string[] {
  if (sourceId === targetId) return [...ids];
  const sourceIndex = ids.indexOf(sourceId);
  const targetIndex = ids.indexOf(targetId);
  if (sourceIndex === -1 || targetIndex === -1) return [...ids];

  const next = ids.filter((id) => id !== sourceId);
  const adjustedTargetIndex = next.indexOf(targetId);
  const insertAt =
    position === "before" ? adjustedTargetIndex : adjustedTargetIndex + 1;
  next.splice(insertAt, 0, sourceId);
  return next;
}

/**
 * Memvalidasi apakah daftar ID yang dikirim ke server seluruhnya milik bagian
 * yang diminta dan tidak ada perpindahan antar bagian.
 */
export function validateChannelSectionOrder(
  section: Exclude<SidebarOrderSection, "routines">,
  orderedIds: readonly string[],
  dbRows: ReadonlyArray<{ id: string; kind: string; is_archived: boolean }>
): { ok: true } | { ok: false; error: string } {
  if (orderedIds.length === 0) {
    return { ok: false, error: "Daftar urutan kanal tidak boleh kosong." };
  }
  if (orderedIds.length > SIDEBAR_ORDER_MAX_ITEMS) {
    return { ok: false, error: "Jumlah kanal melampaui batas urutan." };
  }
  const uniqueIds = new Set(orderedIds);
  if (uniqueIds.size !== orderedIds.length) {
    return { ok: false, error: "Daftar urutan kanal mengandung ID ganda." };
  }

  const rowById = new Map(dbRows.map((r) => [r.id, r]));
  for (const id of orderedIds) {
    const row = rowById.get(id);
    if (!row) {
      return { ok: false, error: "Sebagian kanal tidak ditemukan." };
    }
    if (row.kind !== section) {
      return {
        ok: false,
        error: "Kanal tidak boleh dipindahkan ke bagian lain.",
      };
    }
    if (row.is_archived) {
      return {
        ok: false,
        error: "Kanal yang sudah diarsipkan tidak dapat diurutkan.",
      };
    }
  }

  return { ok: true };
}

/**
 * Memvalidasi daftar ID rutinitas yang dikirim ke server agar tidak ada ID
 * kosong, ganda, atau ID yang tidak termasuk tabel recurring_task_templates.
 */
export function validateRoutinesSectionOrder(
  orderedIds: readonly string[],
  dbRows: ReadonlyArray<{ id: string }>
): { ok: true } | { ok: false; error: string } {
  if (orderedIds.length === 0) {
    return { ok: false, error: "Daftar urutan rutinitas tidak boleh kosong." };
  }
  if (orderedIds.length > SIDEBAR_ORDER_MAX_ITEMS) {
    return { ok: false, error: "Jumlah rutinitas melampaui batas urutan." };
  }
  const uniqueIds = new Set(orderedIds);
  if (uniqueIds.size !== orderedIds.length) {
    return { ok: false, error: "Daftar urutan rutinitas mengandung ID ganda." };
  }

  const knownIds = new Set(dbRows.map((r) => r.id));
  for (const id of orderedIds) {
    if (!knownIds.has(id)) {
      return {
        ok: false,
        error: "Sebagian rutinitas tidak ditemukan atau bukan milik bagian Rutinitas.",
      };
    }
  }

  return { ok: true };
}

/**
 * Memeriksa apakah error Postgres/PostgREST disebabkan kolom aditif belum ada
 * (sebelum migrasi SQL dijalankan).
 */
export function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") {
    return true;
  }
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes(columnName.toLowerCase()) &&
    (msg.includes("does not exist") ||
      msg.includes("could not find") ||
      msg.includes("schema cache"))
  );
}
