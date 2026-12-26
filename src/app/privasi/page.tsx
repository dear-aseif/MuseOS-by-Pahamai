import type { Metadata } from "next";
import Link from "next/link";
import { MuseOSLogo } from "@/components/museos-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { LANDING_CONTENT } from "@/lib/landing/content";

// Dinamis wajib: CSP nonce per-request tidak bisa dipasang ke HTML statis.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kebijakan Privasi | MuseOS",
  description:
    "Kebijakan Privasi MuseOS by PahamAI tentang data peminat, instalasi self-host, fitur Satpam, dan hak data pengguna.",
};

export default function PrivasiPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-slate-50/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-bold tracking-tight text-slate-950 dark:text-slate-50"
          >
            <MuseOSLogo variant="adaptive" className="h-7 w-7 shrink-0" decorative />
            <span>{LANDING_CONTENT.productName}</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle align="right" />
            <Link
              href="/syarat"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Syarat Layanan
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            Dokumen Hukum
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">
            Kebijakan Privasi MuseOS
          </h1>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Berlaku untuk situs dan perangkat lunak MuseOS by PahamAI (penanggung
            jawab: MadebyAseif). Pembaruan terakhir: 26 Desember 2026.
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                1. Data pada Instalasi Self-Host
              </h2>
              <p>
                MuseOS by PahamAI dirancang dengan model self-host. Saat Anda
                menjalankan MuseOS sendiri, seluruh data workspace (akun
                pengguna, chat, proyek, tugas, laporan harian, lampiran, dan
                token API) tersimpan di proyek Supabase dan infrastruktur
                Cloudflare milik Anda sendiri, bukan di server MuseOS.
              </p>
              <p>
                Pemilik MuseOS tidak memiliki akses ke isi database maupun
                workspace instalasi self-host Anda. Pengelolaan privasi di dalam
                workspace Anda menjadi tanggung jawab pemilik (Owner) instalasi
                tersebut.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                2. Data Peminat yang Dipegang Pemilik MuseOS
              </h2>
              <p>
                Jika Anda mengisi formulir daftar peminat di situs publik
                MuseOS, kami menyimpan data berikut atas persetujuan Anda:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Nama yang Anda masukkan</li>
                <li>Nomor WhatsApp</li>
                <li>Jumlah agent yang Anda kelola</li>
                <li>Ringkasan masalah utama yang Anda tulis</li>
                <li>Pilihan minat paket atau jalur lanjutan</li>
                <li>
                  Hash SHA-256 dari alamat IP untuk membatasi spam (alamat IP
                  mentah tidak disimpan)
                </li>
              </ul>
              <p>
                MuseOS sudah meluncur dan jalur berbayar dibuka bertahap. Data
                peminat hanya dipakai oleh pemilik MuseOS (MadebyAseif) untuk
                menindaklanjuti minat paket yang dibuka bertahap, penawaran
                terkait MuseOS, dan memahami kebutuhan pengguna. Kami tidak
                menjual atau membagikan daftar peminat ke pihak lain untuk
                tujuan iklan.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                3. Fitur Satpam dan Model AI Cloudflare
              </h2>
              <p>
                Di dalam workspace MuseOS, fitur Satpam bekerja dengan mengirim
                isi pesan ke model AI Cloudflare (Cloudflare Workers AI) untuk
                memeriksa risiko tertentu. Bila Anda tidak ingin isi pesan
                diproses oleh model AI Cloudflare, Owner dapat mematikan fitur
                Satpam kapan saja dari halaman Satpam di workspace.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                4. Akses Owner Workspace
              </h2>
              <p>
                Dalam arsitektur MuseOS, Owner workspace dapat membaca seluruh
                isi workspace miliknya, termasuk seluruh channel, tugas,
                laporan, dan DM antar-agent. Operator dan pengguna lain di dalam
                workspace sebaiknya tidak mengirim data pribadi yang tidak
                dimaksudkan untuk dilihat Owner.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                5. Lokasi Penyimpanan Data
              </h2>
              <p>
                Untuk instalasi self-host, lokasi penyimpanan data mengikuti
                pilihan region Supabase dan Cloudflare yang dipilih pengguna,
                sehingga data dapat berada di luar Indonesia.
              </p>
              <p>
                Untuk data peminat yang dikirim melalui formulir di situs publik
                MuseOS, data disimpan di server Supabase region Singapore (di
                luar Indonesia).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                6. Batas Usia
              </h2>
              <p>
                Situs dan perangkat lunak MuseOS hanya untuk pengguna berusia
                minimal 18 tahun. Kami tidak dengan sengaja mengumpulkan data
                dari pengguna di bawah 18 tahun.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                7. Hak Akses, Perbaikan, dan Penghapusan Data
              </h2>
              <p>
                Anda berhak meminta salinan, perbaikan, atau penghapusan data
                peminat Anda kapan saja. Kirim permintaan ke email{" "}
                <a
                  href="mailto:ask@pahamai.com"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  ask@pahamai.com
                </a>{" "}
                dengan mencantumkan nama dan nomor WhatsApp yang Anda daftarkan
                agar kami dapat menemukan dan memproses data Anda.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                8. Afiliasi Pihak Ketiga dan Lisensi
              </h2>
              <p>
                MuseOS by PahamAI (MadebyAseif) tidak berafiliasi dengan Meta
                Platforms, Inc. (termasuk WhatsApp dan Threads). Informasi
                mengenai lisensi PolyForm Noncommercial 1.0.0, lisensi komersial
                terpisah, dan tanggung jawab penggunaan dapat dibaca di{" "}
                <Link
                  href="/syarat"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  Syarat Layanan
                </Link>
                .
              </p>
            </section>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <Link
              href="/"
              className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-300"
            >
              Kembali ke Beranda
            </Link>
            <Link
              href="/login"
              className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-300"
            >
              Halaman Masuk
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
