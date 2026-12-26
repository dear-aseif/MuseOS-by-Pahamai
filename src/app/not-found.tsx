import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
          404
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
          Halaman Tidak Ditemukan
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Alamat yang Anda buka tidak tersedia atau sudah dipindahkan. Periksa
          kembali tautannya atau kembali ke beranda.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <Link
            href="/dashboard"
            className={buttonClasses("primary", "lg", "base")}
          >
            Ke Dashboard
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </main>
  );
}
