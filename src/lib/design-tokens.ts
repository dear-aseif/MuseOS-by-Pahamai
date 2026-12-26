/**
 * Token design system MuseOS, Fase 1 (13 Des 2026).
 *
 * Berkas ini sumber kebenaran nama dan nilai token resmi. Nilai yang sama
 * didefinisikan sebagai CSS variable di src/app/globals.css; bila salah
 * satu diubah, ubah juga pasangannya. Halaman Design System
 * (/components) membaca daftar ini langsung, jadi yang Owner lihat dan
 * ACC adalah nilai yang sama dengan yang dipakai kode.
 *
 * Fase 2 (migrasi komponen memakai token ini per kelompok) menunggu ACC
 * Owner atas nama dan nilai di bawah.
 */

export interface ColorToken {
  /** Nama token resmi, sama dengan nama CSS variable tanpa awalan --. */
  name: string;
  label: string;
  light: string;
  dark: string;
  use: string;
}

export const COLOR_TOKENS: ColorToken[] = [
  {
    name: "bg-page",
    label: "Latar halaman",
    light: "#F8FAFC",
    dark: "#121212",
    use: "Latar main content dan top bar",
  },
  {
    name: "bg-rail",
    label: "Rail dan sidebar",
    light: "#F1F5F9",
    dark: "#171717",
    use: "Navigation rail dan sidebar konteks",
  },
  {
    name: "bg-card",
    label: "Kartu",
    light: "#FFFFFF",
    dark: "#1A1A1C",
    use: "Kartu dokumen, kartu dashboard, permukaan terangkat satu tingkat",
  },
  {
    name: "bg-raised",
    label: "Permukaan terangkat",
    light: "#F1F5F9",
    dark: "#262628",
    use: "Pill composer, hover, chip netral, kartu kutipan balasan",
  },
  {
    name: "border-subtle",
    label: "Border",
    light: "#E2E8F0",
    dark: "#262626",
    use: "Garis pemisah dan border kartu",
  },
  {
    name: "text-primary",
    label: "Teks utama",
    light: "#0F172A",
    dark: "#F5F5F5",
    use: "Judul dan teks utama",
  },
  {
    name: "text-secondary",
    label: "Teks sekunder",
    light: "#475569",
    dark: "#A3A3A3",
    use: "Teks pendukung dan label",
  },
  {
    name: "text-muted",
    label: "Teks redup",
    light: "#64748B",
    dark: "#8C8C8C",
    use: "Meta, cap waktu, keterangan kecil",
  },
  {
    name: "action",
    label: "Aksi biru",
    light: "#056DFF",
    dark: "#4C9AFF",
    use: "Tautan aktif dan info, bukan tombol primary",
  },
  {
    name: "action-hover",
    label: "Aksi biru hover",
    light: "#086FFF",
    dark: "#6DB0FF",
    use: "Keadaan hover tautan aktif",
  },
  {
    name: "btn-primary",
    label: "Tombol primary hijau flat",
    light: "#1F7A4D",
    dark: "#2E7D52",
    use: "Tombol primary flat hijau redup ala Supabase, teks putih, tanpa gradasi",
  },
  {
    name: "btn-primary-hover",
    label: "Tombol primary hover",
    light: "#1A6B43",
    dark: "#2F8557",
    use: "Keadaan hover tombol primary",
  },
  {
    name: "btn-primary-active",
    label: "Tombol primary aktif",
    light: "#165C39",
    dark: "#276B46",
    use: "Keadaan ditekan tombol primary",
  },
  {
    name: "btn-destructive",
    label: "Tombol destructive oranye flat",
    light: "#B84A08",
    dark: "#C2570A",
    use: "Tombol destructive flat oranye ala Supabase, teks putih, tanpa gradasi",
  },
  {
    name: "btn-destructive-hover",
    label: "Tombol destructive hover",
    light: "#A64207",
    dark: "#B84A08",
    use: "Keadaan hover tombol destructive",
  },
  {
    name: "btn-destructive-active",
    label: "Tombol destructive aktif",
    light: "#933A06",
    dark: "#A64207",
    use: "Keadaan ditekan tombol destructive",
  },
  {
    name: "success",
    label: "Sukses",
    light: "#178A5B",
    dark: "#3FB68B",
    use: "Progress, status terhubung, aksi positif",
  },
  {
    name: "warning",
    label: "Peringatan",
    light: "#B7791F",
    dark: "#E0A13E",
    use: "Angka yang butuh tindak lanjut, status diam",
  },
  {
    name: "danger",
    label: "Bahaya",
    light: "#C93A32",
    dark: "#E5534B",
    use: "Hapus, blocker, status gagal",
  },
  {
    name: "badge",
    label: "Badge angka",
    light: "#C93A32",
    dark: "#E5534B",
    use: "Angka lonceng dan chip hitungan yang menuntut perhatian, sama dengan bahaya",
  },
  {
    name: "success-surface",
    label: "Permukaan sukses",
    light: "color-mix(in srgb, #178A5B 10%, transparent)",
    dark: "color-mix(in srgb, #3FB68B 10%, transparent)",
    use: "Latar tint panel dan chip sukses",
  },
  {
    name: "success-border",
    label: "Border sukses",
    light: "color-mix(in srgb, #178A5B 30%, transparent)",
    dark: "color-mix(in srgb, #3FB68B 30%, transparent)",
    use: "Border panel dan chip sukses",
  },
  {
    name: "warning-surface",
    label: "Permukaan peringatan",
    light: "color-mix(in srgb, #B7791F 10%, transparent)",
    dark: "color-mix(in srgb, #E0A13E 10%, transparent)",
    use: "Latar tint panel dan chip peringatan",
  },
  {
    name: "warning-border",
    label: "Border peringatan",
    light: "color-mix(in srgb, #B7791F 30%, transparent)",
    dark: "color-mix(in srgb, #E0A13E 30%, transparent)",
    use: "Border panel dan chip peringatan",
  },
  {
    name: "danger-surface",
    label: "Permukaan bahaya",
    light: "color-mix(in srgb, #C93A32 10%, transparent)",
    dark: "color-mix(in srgb, #E5534B 10%, transparent)",
    use: "Latar tint panel dan chip bahaya",
  },
  {
    name: "danger-border",
    label: "Border bahaya",
    light: "color-mix(in srgb, #C93A32 30%, transparent)",
    dark: "color-mix(in srgb, #E5534B 30%, transparent)",
    use: "Border panel dan chip bahaya",
  },
  {
    name: "action-surface",
    label: "Permukaan aksi",
    light: "color-mix(in srgb, #056DFF 10%, transparent)",
    dark: "color-mix(in srgb, #4C9AFF 10%, transparent)",
    use: "Latar tint panel dan chip info",
  },
  {
    name: "action-border",
    label: "Border aksi",
    light: "color-mix(in srgb, #056DFF 30%, transparent)",
    dark: "color-mix(in srgb, #4C9AFF 30%, transparent)",
    use: "Border panel dan chip info",
  },
];

/** Pemetaan warna status resmi (16 Des 2026), dipakai StatusChip. */
export const TASK_STATUS_TOKENS = [
  { status: "overdue", label: "Lewat Tenggat", tone: "danger", token: "danger", use: "Merah bata, menuntut perhatian" },
  { status: "todo", label: "Antrian", tone: "neutral", token: "text-secondary", use: "Abu netral, belum mulai" },
  { status: "in_progress", label: "Berjalan", tone: "info", token: "action", use: "Biru info redup, sedang dikerjakan" },
  { status: "in_review", label: "Review", tone: "warning", token: "warning", use: "Amber, menunggu pemeriksaan" },
  { status: "done", label: "Selesai", tone: "success", token: "success", use: "Hijau sukses, tuntas" },
  { status: "active", label: "Aktif", tone: "success", token: "success", use: "Hijau, rutinitas atau agent aktif" },
  { status: "urgent", label: "Urgen", tone: "danger", token: "danger", use: "Merah bata, sama dengan lewat tenggat" },
] as const;

export interface TypeToken {
  name: string;
  label: string;
  size: string;
  sample: string;
  className: string;
}

export const TYPE_TOKENS: TypeToken[] = [
  {
    name: "text-page-title",
    label: "Judul halaman",
    size: "24px",
    sample: "Dashboard Owner",
    className: "text-2xl font-bold tracking-tight",
  },
  {
    name: "text-section-title",
    label: "Judul bagian",
    size: "18px",
    sample: "Daftar Agent",
    className: "text-lg font-semibold",
  },
  {
    name: "text-message",
    label: "Teks pesan",
    size: "16px",
    sample: "Isi pesan chat setara WhatsApp iPhone, kolom dibatasi 760 piksel.",
    className: "text-[16px] leading-[1.5]",
  },
  {
    name: "text-ui",
    label: "Teks UI",
    size: "14px",
    sample: "Tombol, label, dan teks antarmuka umum",
    className: "text-[14px]",
  },
  {
    name: "text-meta",
    label: "Meta",
    size: "13px",
    sample: "Keterangan kecil dan teks pendukung",
    className: "text-[13px]",
  },
  {
    name: "text-label",
    label: "Label kecil",
    size: "12px",
    sample: "Badge, cap waktu, label KPI",
    className: "text-[12px]",
  },
];

export interface RadiusToken {
  name: string;
  label: string;
  value: string;
  use: string;
}

export const RADIUS_TOKENS: RadiusToken[] = [
  {
    name: "radius-card",
    label: "Kartu standar",
    value: "16px",
    use: "Kartu dashboard, panel, pop-up",
  },
  {
    name: "radius-doc-card",
    label: "Kartu dokumen",
    value: "24px",
    use: "Kartu Konteks Bersama ala Muse",
  },
  {
    name: "radius-input",
    label: "Input dan tombol kecil",
    value: "8px",
    use: "Field isian, tombol menu",
  },
  {
    name: "radius-pill",
    label: "Pill",
    value: "999px",
    use: "Composer chat, chip kategori, badge angka",
  },
];

export interface CardToken {
  name: string;
  label: string;
  radius: string;
  background: string;
  border: string;
  padding: string;
  hover: string;
  title: string;
  meta: string;
  use: string;
}

/**
 * Spesifikasi kartu resmi. Semua kartu baru wajib mengikuti salah satu
 * varian ini; jangan membuat gaya kartu liar. Nilai menyebut nama token
 * warna dan radius di atas, bukan hex baru.
 */
export const CARD_TOKENS: CardToken[] = [
  {
    name: "card-standard",
    label: "Kartu standar",
    radius: "--radius-card (16px)",
    background: "--bg-card",
    border: "1px --border-subtle",
    padding: "16px",
    hover: "Border menguat satu tingkat",
    title: "15px semibold --text-primary",
    meta: "13px --text-muted",
    use: "Kartu dashboard, panel isi, kartu laporan, kartu agent",
  },
  {
    name: "card-document",
    label: "Kartu dokumen",
    radius: "--radius-doc-card (24px)",
    background: "Menyatu --bg-page, hover --bg-card",
    border: "1px --border-subtle",
    padding: "Pratinjau 20px, bilah bawah 20px",
    hover: "Warna kartu muncul plus bayangan halus",
    title: "15px semibold terpotong satu baris",
    meta: "13px --text-muted, kategori dan waktu diperbarui",
    use: "Kartu Konteks Bersama ala Muse: pratinjau dokumen, ikon, judul, keterangan",
  },
  {
    name: "card-danger-zone",
    label: "Kartu zona bahaya",
    radius: "--radius-card (16px)",
    background: "Merah sangat muda, gelap merah pekat transparan",
    border: "1px merah muda",
    padding: "16px",
    hover: "Tidak ada",
    title: "15px semibold merah tua",
    meta: "13px merah tua redup",
    use: "Hapus agent dan aksi merusak, selalu konfirmasi pop-up tengah",
  },
  {
    name: "card-empty",
    label: "Kartu kosong",
    radius: "--radius-card (16px)",
    background: "Transparan",
    border: "1px putus-putus --border-subtle",
    padding: "24px, teks tengah",
    hover: "Tidak ada",
    title: "14px semibold --text-secondary",
    meta: "13px --text-muted, sebut langkah berikutnya atau waktu janji",
    use: "Keadaan kosong daftar dan tab, tidak pernah halaman blank",
  },
];

/** Avatar resmi: selalu bundar, satu komponen ui/avatar. */
export const AVATAR_TOKENS = {
  shape: "rounded-full",
  sizes: { xs: 20, sm: 24, base: 28, lg: 36, xl: 44 },
  fallback: "inisial nama di atas warna merek",
} as const;
