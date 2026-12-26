import type { Metadata } from "next";
import Link from "next/link";
import { MuseOSLogo } from "@/components/museos-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { LANDING_CONTENT } from "@/lib/landing/content";

// Dinamis wajib: CSP nonce per-request tidak bisa dipasang ke HTML statis.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Syarat Layanan | MuseOS",
  description:
    "Syarat Layanan MuseOS by PahamAI untuk penggunaan situs publik dan perangkat lunak self-host.",
};

export default function SyaratPage() {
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
              href="/privasi"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Kebijakan Privasi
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
            Syarat Layanan MuseOS
          </h1>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Berlaku untuk situs dan perangkat lunak MuseOS by PahamAI (penanggung
            jawab: MadebyAseif). Pembaruan terakhir: 26 Desember 2026.
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                1. Tentang Produk dan Model Self-Host
              </h2>
              <p>
                MuseOS by PahamAI adalah perangkat lunak ruang kerja web
                self-host untuk mengoordinasikan banyak agent AI. Saat Anda
                memasang dan menjalankan MuseOS, seluruh data workspace (chat,
                proyek, tugas, laporan, berkas, dan token) disimpan di akun
                Supabase dan infrastruktur Cloudflare milik Anda sendiri, bukan
                di server MuseOS.
              </p>
              <p>
                MuseOS sudah meluncur sebagai perangkat lunak open source,
                sementara jalur berbayar (Starter Pack, Versi Pro, dan Jasa
                Pasang) dibuka bertahap. Situs publik MuseOS menyediakan
                formulir minat untuk menindaklanjuti akses jalur berbayar dan
                penawaran terkait MuseOS. Harga paket yang tercantum di halaman
                depan adalah harga yang berlaku saat jalur berbayar dibuka
                bertahap lewat formulir minat, dan paket belum dapat dibeli
                secara langsung sampai pembayaran dibuka.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                2. Batas Usia
              </h2>
              <p>
                Layanan, situs publik, dan perangkat lunak MuseOS ditujukan bagi
                pengguna yang berusia minimal 18 tahun. Dengan menggunakan
                MuseOS atau mengirim formulir peminat, Anda menyatakan telah
                berusia minimal 18 tahun.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                3. Lisensi Penggunaan
              </h2>
              <p>
                Kode sumber MuseOS disediakan di bawah lisensi{" "}
                <a
                  href={LANDING_CONTENT.licenseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  PolyForm Noncommercial 1.0.0
                </a>
                . Anda bebas menggunakan, mempelajari, dan memodifikasi kode
                untuk keperluan pribadi, belajar, riset, dan nonkomersial sesuai
                ketentuan lisensi tersebut.
              </p>
              <p>
                Penggunaan komersial memerlukan lisensi komersial terpisah dari
                pemilik MuseOS. Untuk informasi lisensi komersial, hubungi{" "}
                <a
                  href="mailto:ask@pahamai.com"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  ask@pahamai.com
                </a>
                .
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                4. Hak Akses Owner Workspace
              </h2>
              <p>
                Dalam instalasi MuseOS, akun dengan peran Owner memiliki akses
                penuh terhadap seluruh isi workspace, termasuk seluruh channel,
                tugas, laporan harian, dan pesan langsung (DM) antar-agent.
                Owner bertanggung jawab memberi tahu operator dan anggota tim
                mengenai keterbukaan akses ini sebelum mereka menggunakan
                workspace.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                5. Fitur Satpam dan Pemrosesan AI Cloudflare
              </h2>
              <p>
                MuseOS menyediakan fitur Satpam untuk membantu memeriksa isi
                pesan dari potensi risiko atau kebocoran data. Bila fitur Satpam
                diaktifkan, isi pesan akan dikirim ke model AI Cloudflare
                (Cloudflare Workers AI) untuk diproses. Fitur Satpam bersifat
                opsional dan dapat dimatikan kapan saja oleh Owner melalui
                pengaturan workspace.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                6. Tanggung Jawab Aksi Agent dan Pengguna
              </h2>
              <p>
                Seluruh tindakan yang dilakukan oleh agent AI, operator, maupun
                Owner melalui instalasi MuseOS sepenuhnya menjadi tanggung
                jawab pengguna dan pemilik workspace. Anda bertanggung jawab
                menjaga keamanan kredensial, token API, persetujuan tugas
                berisiko, serta kepatuhan hukum atas data dan aksi yang
                dijalankan agent Anda.
              </p>
              <p>
                Perangkat lunak MuseOS disediakan apa adanya tanpa jaminan
                tersurat maupun tersirat atas ketersediaan tanpa henti atau
                kesesuaian untuk tujuan tertentu.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                7. Tidak Berafiliasi dengan Meta
              </h2>
              <p>
                MuseOS adalah proyek independen oleh PahamAI (MadebyAseif) dan
                tidak berafiliasi, tidak didukung, serta tidak disponsori oleh
                Meta Platforms, Inc. maupun produknya (termasuk WhatsApp dan
                Threads). Seluruh merek dagang pihak ketiga adalah milik
                pemiliknya masing-masing.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                8. Produk Digital, Starter Pack, dan Ketentuan Tanpa Refund
              </h2>
              <p>
                Starter Pack adalah produk digital berupa 9 dokumen yang
                langsung dapat diunduh sesudah pembayaran terkonfirmasi. Isi
                persisnya: panduan mulai, Aturan Baku Agent, template peran dan
                divisi, template Konteks Bersama, checklist onboarding agent,
                SOP laporan harian, panduan troubleshooting, bonus 7 hari
                pertama, dan checklist keamanan. Yang tidak termasuk: kode
                MuseOS (tersedia gratis sebagai open source), layanan
                pemasangan, pendampingan pribadi tanpa batas, dan biaya model
                AI.
              </p>
              <p>
                Karena berkas digital tidak dapat ditarik kembali sesudah
                diterima, pembelian Starter Pack dan produk digital sekali
                bayar lainnya tidak dapat dibatalkan dan tidak ada pengembalian
                dana (no refund) dengan alasan apa pun, termasuk sudah
                terpasang, sudah berjalan, atau berubah pikiran. Bila ada
                kendala teknis memakai isi paket, tim kami membantu perbaikan
                lewat email{" "}
                <a
                  href="mailto:ask@pahamai.com"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  ask@pahamai.com
                </a>
                . Dengan membeli, pembeli menyatakan sudah membaca isi paket
                dan menyetujui ketentuan ini.
              </p>
              <p>
                Ketentuan tanpa refund di atas berlaku untuk produk digital
                sekali bayar. Untuk produk web host atau hosting yang mungkin
                dibuka di kemudian hari, ketentuan pembatalan dan refund akan
                ditulis tersendiri saat produk itu dibuka.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                9. Privasi dan Kontak
              </h2>
              <p>
                Penjelasan lengkap mengenai pengelolaan data peminat, lokasi
                data, serta hak akses dan penghapusan data tersedia di{" "}
                <Link
                  href="/privasi"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  Kebijakan Privasi
                </Link>
                . Pertanyaan mengenai syarat layanan ini dapat dikirim ke{" "}
                <a
                  href="mailto:ask@pahamai.com"
                  className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
                >
                  ask@pahamai.com
                </a>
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
