import type { Metadata } from "next";
import { LoginParticleDisc } from "@/components/login-particle-disc";
import { MuseOSLockup } from "@/components/museos-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentProfile } from "@/lib/auth/profile";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import { ResetPasswordForm } from "./reset-password-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Atur Ulang Kata Sandi | MuseOS",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const forcedParam = params.wajib === "1";

  let initialAuthenticated = false;
  let initialUserId: string | null = null;
  let initialMustChangePassword = false;

  const env = await getSupabaseServerEnv();
  if (env.url && env.anonKey) {
    const { user, profile } = await getCurrentProfile();
    if (user) {
      initialAuthenticated = true;
      initialUserId = user.id;
      initialMustChangePassword = profile?.must_change_password === true;
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50 dark:bg-slate-950">
      <LoginParticleDisc />
      <div className="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle align="right" />
      </div>
      <main className="relative z-10 mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white/95 p-8 shadow-xs backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-4">
            <MuseOSLockup
              variant="adaptive"
              markClassName="h-7 w-7 shrink-0"
              textClassName="text-xl font-bold tracking-tight"
            />
          </div>
          <ResetPasswordForm
            initialAuthenticated={initialAuthenticated}
            initialUserId={initialUserId}
            initialMustChangePassword={initialMustChangePassword || (initialAuthenticated && forcedParam)}
            supabaseUrl={env.url}
            supabaseAnonKey={env.anonKey}
          />
        </div>
      </main>
    </div>
  );
}
