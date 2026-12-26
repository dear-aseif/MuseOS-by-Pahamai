import type { Metadata } from "next";
import Link from "next/link";
import { LoginParticleDisc } from "@/components/login-particle-disc";
import { MuseOSLogo } from "@/components/museos-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { LoginForm } from "./login-form";
import { getSupabaseServerEnv } from "@/lib/supabase/env";

// Dinamis wajib: CSP nonce per-request tidak bisa dipasang ke HTML statis.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk | MuseOS",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const resetSuccess = params.reset === "1";
  const env = await getSupabaseServerEnv();

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50 dark:bg-slate-950">
      <LoginParticleDisc />
      <div className="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle align="right" />
      </div>
      <main className="relative z-10 mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white/95 p-8 shadow-xs backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
            <MuseOSLogo variant="adaptive" className="h-7 w-7 shrink-0" decorative />
            <span>MuseOS</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Masuk dengan akun yang dibuat oleh Owner.
          </p>
          <LoginForm resetSuccess={resetSuccess} supabaseUrl={env.url} supabaseAnonKey={env.anonKey} />
          <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
            Tidak ada pendaftaran mandiri. Hubungi Owner bila Anda belum memiliki akun.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <Link
              href="/syarat"
              className="underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-slate-200"
            >
              Syarat Layanan
            </Link>
            <Link
              href="/privasi"
              className="underline-offset-4 hover:text-slate-900 hover:underline dark:hover:text-slate-200"
            >
              Kebijakan Privasi
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
