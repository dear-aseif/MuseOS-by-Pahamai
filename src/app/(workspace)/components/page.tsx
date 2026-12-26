import { redirect } from "next/navigation";
import {
  Button,
  type ButtonSize,
  type ButtonVariant,
} from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { StatusChip, TaskStatusChip } from "@/components/ui/status-chip";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CARD_TOKENS,
  COLOR_TOKENS,
  RADIUS_TOKENS,
  TASK_STATUS_TOKENS,
  TYPE_TOKENS,
} from "@/lib/design-tokens";

export const dynamic = "force-dynamic";

const VARIANTS: { variant: ButtonVariant; label: string; use: string }[] = [
  { variant: "primary", label: "Primary", use: "Aksi utama: + Daftarkan Agent, + Buat Token, Kirim laporan" },
  { variant: "secondary", label: "Secondary", use: "Aksi bawaan: Batal, Tutup, aksi pendukung" },
  { variant: "ghost", label: "Ghost", use: "Aksi tersier tanpa latar, hover baru muncul" },
  { variant: "outline", label: "Outline", use: "Border saja, latar transparan" },
  { variant: "destructive", label: "Destructive", use: "Konfirmasi hapus final di pop-up" },
  { variant: "secondary-destructive", label: "Secondary destructive", use: "Aksi berbahaya tidak menonjol: Hapus Agent, Cabut token" },
];

const SIZES: { size: ButtonSize; label: string }[] = [
  { size: "xs", label: "xs, 20px" },
  { size: "sm", label: "sm, 26px" },
  { size: "base", label: "base, 36px" },
  { size: "lg", label: "lg, 40px" },
];

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-10 scroll-mt-16">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      {children}
    </section>
  );
}

const cardClass =
  "rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900";

export default async function DesignSystemPage() {
  const { profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  return (
    <div className="mx-auto w-full max-w-4xl pb-12">
      <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
        Design System MuseOS
      </h1>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
        Dokumentasi desain MuseOS, khusus Owner dan developer. Semua komponen
        dan token visual yang dipakai workspace dicatat di sini. Kalau ada
        gaya baru, tambahkan ke halaman ini supaya tidak ada gaya liar.
      </p>

      <nav className="mt-5 flex flex-wrap gap-2 text-[13px]">
        {[
          ["warna", "Warna"],
          ["tipografi", "Tipografi"],
          ["radius", "Radius"],
          ["tombol", "Tombol"],
          ["permukaan", "Kartu dan permukaan"],
          ["input", "Input"],
          ["aturan", "Aturan pakai"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="rounded-full border border-slate-300 px-3 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {label}
          </a>
        ))}
      </nav>

      <Section id="warna" title="Warna">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Token Fase 1: nama dan nilai resmi di bawah ini menunggu ACC
          Owner. Sesudah ACC, Fase 2 memigrasi komponen memakai token ini
          per kelompok. Sumber kebenarannya src/lib/design-tokens.ts,
          nilainya sama dengan CSS variable di globals.css.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {COLOR_TOKENS.map((token) => (
            <div key={token.name} className={`${cardClass} flex items-center gap-3`}>
              <span className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                <span
                  aria-hidden="true"
                  className="h-10 w-5"
                  style={{ backgroundColor: token.light }}
                />
                <span
                  aria-hidden="true"
                  className="h-10 w-5"
                  style={{ backgroundColor: token.dark }}
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {token.label}{" "}
                  <code className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    --{token.name}
                  </code>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Terang {token.light} · Gelap {token.dark}
                </p>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{token.use}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Mode gelap netral, bukan biru. Warna aksen hanya empat: biru untuk
          aksi, hijau untuk sukses, kuning untuk peringatan, merah untuk
          bahaya dan badge. Jangan menambah warna dekoratif.
        </p>
      </Section>

      <Section id="tipografi" title="Tipografi">
        <div className={`mt-4 space-y-4 ${cardClass}`}>
          {TYPE_TOKENS.map((row) => (
            <div key={row.name} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="w-44 shrink-0 text-xs text-slate-500 dark:text-slate-400">
                {row.label}, {row.size}{" "}
                <code className="text-[11px]">--{row.name}</code>
              </span>
              <span className={`${row.className} text-slate-900 dark:text-slate-100`}>{row.sample}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Font mengikuti font sistem perangkat. Dashboard memakai Inter
          Regular khusus halaman itu. Lebar kolom teks pesan dibatasi sekitar
          720 sampai 800 piksel supaya mata tidak lelah membaca ujung ke ujung.
        </p>
      </Section>

      <Section id="radius" title="Radius">
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {RADIUS_TOKENS.map((token) => (
            <div key={token.name} className={`${cardClass} flex items-center gap-3`}>
              <span
                aria-hidden="true"
                className="h-10 w-10 shrink-0 border border-slate-300 bg-slate-100 dark:border-slate-600 dark:bg-slate-800"
                style={{ borderRadius: token.value }}
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {token.label}{" "}
                  <code className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    --{token.name}
                  </code>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {token.value} · {token.use}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section id="tombol" title="Tombol">
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Satu komponen di src/components/ui/button.tsx, gaya ala Cloudflare.
          Enam varian, empat ukuran, tiga bentuk.
        </p>
        <div className="mt-4 space-y-4">
          {VARIANTS.map(({ variant, label, use }) => (
            <div key={variant} className={`${cardClass} flex flex-wrap items-center gap-4`}>
              <div className="w-48 shrink-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{use}</p>
              </div>
              <Button variant={variant} size="lg">
                <span aria-hidden="true">+</span>
                <span>{label}</span>
              </Button>
              <Button variant={variant}>Base</Button>
              <Button variant={variant} disabled>
                Disabled
              </Button>
              <Button variant={variant} loading>
                Loading
              </Button>
            </div>
          ))}
        </div>

        <div className={`mt-4 flex flex-wrap items-end gap-4 ${cardClass}`}>
          {SIZES.map(({ size, label }) => (
            <div key={size} className="flex flex-col items-start gap-2">
              <Button variant="primary" size={size}>
                {label}
              </Button>
              <Button variant="secondary" size={size}>
                {label}
              </Button>
            </div>
          ))}
        </div>

        <div className={`mt-4 flex flex-wrap items-center gap-4 ${cardClass}`}>
          <Button variant="primary" shape="square" aria-label="Tambah persegi">
            +
          </Button>
          <Button variant="secondary" shape="square" aria-label="Tambah persegi secondary">
            +
          </Button>
          <Button variant="primary" shape="circle" aria-label="Tambah bulat">
            +
          </Button>
          <Button variant="ghost" shape="circle" aria-label="Tambah bulat ghost">
            +
          </Button>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Square dan circle untuk tombol ikon saja, wajib aria-label.
          </p>
        </div>
      </Section>


      <Section id="avatar" title="Avatar">
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Satu komponen di src/components/ui/avatar.tsx, selalu bundar di semua
          tempat: chat, DM, papan tugas, rutinitas, laporan. Gambar asli bila
          ada, jatuh balik ke inisial warna merek. Ukuran xs 20, sm 24, base
          28, lg 36, xl 44.
        </p>
        <div className={`mt-4 flex flex-wrap items-end gap-4 ${cardClass}`}>
          <Avatar name="Sam" size="xs" brandColor="#2563eb" />
          <Avatar name="Elsa" size="sm" brandColor="#7c3aed" />
          <Avatar name="Deva" size="base" brandColor="#db2777" />
          <Avatar name="Hermes" size="lg" brandColor="#059669" />
          <Avatar name="Owner" size="xl" brandColor="#d97706" />
        </div>
      </Section>


      <Section id="status" title="Chip status">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Satu pemetaan warna status di src/components/ui/status-chip.tsx,
          gaya Supabase: teks redup, latar tint tipis, border tipis, bukan
          balok jenuh. Lewat Tenggat merah bata, Antrian abu netral,
          Berjalan biru info, Review amber, Selesai hijau. Aktif hijau,
          Urgen merah bata.
        </p>
        <div className={`mt-4 flex flex-wrap gap-2 ${cardClass}`}>
          {TASK_STATUS_TOKENS.map((s) => (
            <StatusChip key={s.status} tone={s.tone}>{s.label}</StatusChip>
          ))}
          <TaskStatusChip status="todo" />
        </div>
      </Section>

      <Section id="member-picker" title="Pemilih anggota">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Satu komponen di src/components/ui/member-picker.tsx untuk semua
          tempat memilih anggota atau agent: dropdown multi-pilih dengan
          pencarian, Pilih Semua, dan Kosongkan, ringkasan avatar terpilih
          di field-nya. Chip per agent tidak dipakai lagi karena membengkak
          saat agent banyak. Dipakai di Buat Kanal Umum, buat proyek cepat,
          dan penanggung jawab rutinitas.
        </p>
      </Section>

      <Section id="judul" title="Aturan judul dan breadcrumb">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Satu judul halaman di main content. Top bar breadcrumb hanya muncul
          bila ada induk yang bisa diklik pulang, formatnya Induk / Halaman.
          Halaman akar seperti Dashboard, Agent, Aktivitas, Rutinitas,
          Kalender, dan Kelola Divisi tidak menampilkan judul di top bar,
          karena judul main content sudah mewakilinya. Kanal dan DM tetap
          judul di top bar karena main content-nya percakapan.
        </p>
      </Section>

      <Section id="lebar" title="Aturan lebar main content">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Satu aturan untuk workspace: halaman daftar, papan, dan kalender
          memakai lebar penuh rata kiri kanan mengikuti padding shell, tanpa
          max-w rata tengah dan tanpa batas lebar bertumpuk di komponen
          dalamnya. Halaman baca dan form panjang boleh dibatasi demi
          keterbacaan, satu angka resmi per halaman, bukan angka berbeda
          per komponen. Rutinitas dan Kalender Bersama adalah contoh
          lebar penuhnya.
        </p>
      </Section>

      <Section id="permukaan" title="Kartu dan permukaan">
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Empat varian kartu resmi. Semua kartu baru wajib mengikuti salah
          satu varian ini supaya desainnya sama di seluruh workspace.
          Spesifikasinya hidup di src/lib/design-tokens.ts dan menyebut
          token warna serta radius, bukan hex baru.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CARD_TOKENS.map((card) => (
            <div key={card.name} className={cardClass}>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {card.label}{" "}
                <code className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  {card.name}
                </code>
              </p>
              <dl className="mt-2 space-y-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                <div>Radius: {card.radius}</div>
                <div>Latar: {card.background}</div>
                <div>Border: {card.border}</div>
                <div>Padding: {card.padding}</div>
                <div>Hover: {card.hover}</div>
                <div>Judul: {card.title}</div>
                <div>Meta: {card.meta}</div>
              </dl>
              <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Dipakai untuk: {card.use}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Pop-up selalu di tengah layar, bukan menempel di tombol, supaya
          pengguna tidak perlu scroll. Hapus berarti arsip dari papan, data
          tetap tersimpan, dan pop-up wajib menjelaskan itu.
        </p>
      </Section>

      <Section id="input" title="Input">
        <div className={`mt-4 space-y-4 ${cardClass}`}>
          <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
            Input teks
            <input
              placeholder="Contoh isian"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
            Pilihan
            <select className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              <option>Kendala</option>
              <option>Laporan bug</option>
            </select>
          </label>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Label di atas field, radius 8px, teks 14px. Field wajib dan
            opsional ditandai jelas.
          </p>
        </div>
      </Section>

      <Section id="aturan" title="Aturan pakai">
        <ul className={`mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300 ${cardClass}`}>
          <li>Satu aksi primary per layar. Sisanya secondary atau ghost.</li>
          <li>Tombol tambah utama di kanan atas main content, seperti + Daftarkan Agent dan + Buat Token, bukan di sidebar.</li>
          <li>Sidebar hanya navigasi. Rail ikon saja dengan tooltip, menu rata tengah.</li>
          <li>Judul halaman ada di main content, top bar tidak mengulang judul kecuali halaman kanal dan DM.</li>
          <li>Semua gaya harus jalan di mode terang dan gelap, tidak ada yang nyangkut gelap.</li>
          <li>Komponen baru dicatat di halaman ini sebelum dipakai luas.</li>
        </ul>
      </Section>
    </div>
  );
}
