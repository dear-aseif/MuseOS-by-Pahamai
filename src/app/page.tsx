import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { LandingPage } from "@/components/landing-page";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentProfile } from "@/lib/auth/profile";
import { LANDING_CONTENT } from "@/lib/landing/content";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import { readRuntimeEnvValue } from "@/lib/server/runtime-env";
import { getWorkspaceShellData } from "@/lib/workspace/data";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${LANDING_CONTENT.productName} | ${LANDING_CONTENT.tagline}`,
  description: LANDING_CONTENT.description,
};

export default async function RootPage() {
  const env = await getSupabaseServerEnv();
  // Site key publik Turnstile dibaca runtime di server lalu diteruskan
  // ke formulir, supaya variable dashboard langsung bekerja tanpa
  // build ulang yang menanamkan nilainya ke bundle klien.
  const turnstileSiteKey = await readRuntimeEnvValue(
    "NEXT_PUBLIC_TURNSTILE_SITE_KEY"
  );
  if (!env.url || !env.anonKey) {
    return <LandingPage turnstileSiteKey={turnstileSiteKey} />;
  }

  const { user, profile } = await getCurrentProfile();

  // Pengunjung belum login melihat halaman depan publik MuseOS.
  if (!user) {
    return <LandingPage turnstileSiteKey={turnstileSiteKey} />;
  }

  // Pengguna login tetapi belum terikat ke profil Owner/Operator.
  if (!profile) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <div className="fixed right-4 top-4 sm:right-6 sm:top-6">
          <ThemeToggle align="right" />
        </div>
        <div className="rounded-2xl border border-amber-200 bg-white p-6 shadow-xs dark:border-amber-800/70 dark:bg-slate-900">
          <h1 className="text-lg font-bold text-slate-950 dark:text-slate-50">
            Akun Belum Terikat
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Akun Anda belum terikat ke peran Owner atau Operator di MuseOS.
            Hubungi Owner untuk menyelesaikan aktivasi akun.
          </p>
          <form action={signOut} className="mt-4">
            <button
              type="submit"
              className={buttonClasses("secondary", "base", "base")}
            >
              Keluar
            </button>
          </form>
        </div>
      </main>
    );
  }

  // Operator dengan kata sandi sementara wajib mengganti kata sandi sebelum masuk workspace.
  if (profile.must_change_password === true) {
    redirect("/reset-password?wajib=1");
  }

  // Perilaku pengguna login tetap sama: Owner ke /dashboard.
  if (profile.role === "owner") {
    redirect("/dashboard");
  }

  // Operator diarahkan ke channel pertamanya sesuai urutan shell workspace.
  const { channels } = await getWorkspaceShellData();
  if (channels.length > 0) {
    redirect(`/channels/${channels[0].slug}`);
  }

  // Kasus tepi: operator login tanpa channel tersedia (dirender mandiri sederhana).
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
      <div className="fixed right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle align="right" />
      </div>
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Belum Ada Channel Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Saat ini belum ada channel yang dapat Anda akses. Hubungi Owner bila
          seharusnya Anda sudah tergabung dalam channel.
        </p>
        <form action={signOut} className="mt-5">
          <button
            type="submit"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Keluar
          </button>
        </form>
      </div>
    </main>
  );
}
