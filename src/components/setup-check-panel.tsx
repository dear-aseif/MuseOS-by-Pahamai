import type { SetupCheckItem, SetupCheckReport } from "@/lib/workspace/setup-check";

interface SetupCheckPanelProps {
  report: SetupCheckReport;
}

function SetupCheckList({ items }: { items: SetupCheckItem[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {items.map((item) => {
        const rowClass = item.ok
          ? "border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40"
          : "border-rose-300 bg-rose-50/80 dark:border-rose-800/80 dark:bg-rose-950/40";
        const badgeClass = item.ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
          : "border-rose-200 bg-rose-100 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/70 dark:text-rose-200";
        const dotClass = item.ok ? "bg-emerald-500" : "bg-rose-500";

        return (
          <li
            key={item.key}
            data-testid={`setup-check-${item.key}`}
            data-status={item.ok ? "ok" : "problem"}
            className={`flex flex-col gap-2 rounded-xl border px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 ${rowClass}`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {item.label}
              </p>
              <p
                className={`mt-1 text-xs leading-relaxed ${
                  item.ok
                    ? "text-slate-600 dark:text-slate-400"
                    : "font-medium text-rose-900 dark:text-rose-200"
                }`}
              >
                {item.hint}
              </p>
            </div>

            <span
              className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3 py-1 text-xs font-semibold ${badgeClass}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${dotClass}`}
                aria-hidden="true"
              />
              <span>{item.ok ? "Beres" : "Bermasalah"}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function SetupCheckPanel({ report }: SetupCheckPanelProps) {
  if (report.allPassed) {
    return (
      <section
        aria-labelledby="pemeriksaan-penyiapan-heading"
        data-testid="setup-check-panel"
        data-mode="compact"
        className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 shadow-xs dark:border-emerald-800/70 dark:bg-emerald-950/30"
      >
        <details data-testid="setup-check-details" className="group">
          <summary className="flex cursor-pointer list-none flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
              <h2
                id="pemeriksaan-penyiapan-heading"
                className="text-sm font-semibold text-emerald-900 dark:text-emerald-200"
              >
                Penyiapan lengkap. MuseOS siap dipakai.
              </h2>
            </div>

            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 underline-offset-2 group-hover:underline dark:text-emerald-300">
              <span>
                Lihat rincian ({report.passedCount}/{report.items.length} beres)
              </span>
            </span>
          </summary>

          <div className="mt-3 border-t border-emerald-200/80 pt-1 dark:border-emerald-800/60">
            <SetupCheckList items={report.items} />
          </div>
        </details>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="pemeriksaan-penyiapan-heading"
      data-testid="setup-check-panel"
      data-mode="setup"
      className="mt-8 rounded-2xl border-2 border-rose-300 bg-white p-6 shadow-sm dark:border-rose-800/80 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">
            Pemeriksaan Penyiapan
          </p>
          <h2
            id="pemeriksaan-penyiapan-heading"
            className="mt-1 text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50"
          >
            Mode Penyiapan
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {report.problemCount} dari {report.items.length} pemeriksaan masih
            bermasalah. Ikuti petunjuk pada baris berwarna merah untuk
            menyelesaikan penyiapan.
          </p>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200">
          <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
          <span>{report.problemCount} perlu diperbaiki</span>
        </span>
      </div>

      <SetupCheckList items={report.items} />
    </section>
  );
}
