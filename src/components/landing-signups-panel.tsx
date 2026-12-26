import {
  formatSignupTimestampWita,
  getLandingInterestLabel,
  type LandingSignupInterest,
  type LandingSignupView,
} from "@/lib/landing/signups";

interface LandingSignupsPanelProps {
  signups: LandingSignupView[];
  error?: string | null;
}

const INTEREST_BADGE_CLASS: Record<LandingSignupInterest, string> = {
  coba_gratis:
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  dibantu_pasang:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200",
  kabari_versi_pro:
    "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200",
  starter_pack:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200",
};

const MAX_PROBLEM_DISPLAY_CHARS = 220;

function clipProblem(text: string): { text: string; clipped: boolean } {
  if (text.length <= MAX_PROBLEM_DISPLAY_CHARS) {
    return { text, clipped: false };
  }
  return {
    text: `${text.slice(0, MAX_PROBLEM_DISPLAY_CHARS).trimEnd()}...`,
    clipped: true,
  };
}

export function LandingSignupsPanel({
  signups,
  error,
}: LandingSignupsPanelProps) {
  return (
    <section
      aria-labelledby="pendaftar-halaman-depan-heading"
      data-testid="landing-signups-panel"
      className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="pendaftar-halaman-depan-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Pendaftar Halaman Depan
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Menampilkan maksimal 20 pendaftar terbaru dari formulir halaman
            depan publik (WITA). Hanya dapat dibaca oleh Owner.
          </p>
        </div>

        {signups.length > 0 ? (
          <span className="inline-flex self-start rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:self-auto">
            {signups.length} pendaftar
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200">
          Daftar pendaftar halaman depan gagal dimuat: {error}
        </p>
      ) : null}

      {!error && signups.length === 0 ? (
        <p
          data-testid="landing-signups-empty"
          className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400"
        >
          Belum ada pendaftar dari halaman depan.
        </p>
      ) : null}

      {signups.length > 0 ? (
        <ul className="mt-4 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/40 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/30">
          {signups.map((signup) => {
            const interestClass =
              INTEREST_BADGE_CLASS[signup.interest] ??
              INTEREST_BADGE_CLASS.coba_gratis;
            const problemDisplay = clipProblem(signup.main_problem);

            return (
              <li
                key={signup.id}
                data-testid={`landing-signup-item-${signup.id}`}
                className="flex flex-col gap-1.5 px-4 py-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                    {signup.name}
                  </span>

                  <span className="font-mono text-[12px] font-medium text-slate-700 dark:text-slate-300">
                    {signup.whatsapp}
                  </span>

                  <span className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[12px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {signup.agent_count} agent
                  </span>

                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[12px] font-semibold ${interestClass}`}
                  >
                    {getLandingInterestLabel(signup.interest)}
                  </span>

                  <time
                    dateTime={signup.created_at}
                    className="text-[12px] text-slate-500 dark:text-slate-400 sm:ml-auto"
                  >
                    {formatSignupTimestampWita(signup.created_at)}
                  </time>
                </div>

                <p
                  title={problemDisplay.clipped ? signup.main_problem : undefined}
                  className="line-clamp-2 break-words text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                >
                  {problemDisplay.text}
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
