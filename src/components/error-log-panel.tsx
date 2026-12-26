import {
  formatErrorTimestampWita,
  type AppErrorLogRow,
  type AppErrorSource,
} from "@/lib/server/error-log";

interface ErrorLogPanelProps {
  logs: AppErrorLogRow[];
  error?: string | null;
}

const SOURCE_BADGE_CLASS: Record<AppErrorSource, string> = {
  agent_api:
    "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200",
  web_api:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200",
  web_page:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200",
  other:
    "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

const MAX_DISPLAY_MESSAGE_CHARS = 240;
const MAX_DISPLAY_DETAIL_CHARS = 200;

function clipForDisplay(text: string, maxChars: number): {
  text: string;
  clipped: boolean;
} {
  if (text.length <= maxChars) {
    return { text, clipped: false };
  }
  return {
    text: `${text.slice(0, maxChars).trimEnd()}…`,
    clipped: true,
  };
}

export function ErrorLogPanel({ logs, error }: ErrorLogPanelProps) {
  return (
    <section
      aria-labelledby="error-terbaru-heading"
      data-testid="error-log-panel"
      className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="error-terbaru-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Error Terbaru
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Menampilkan maksimal 20 catatan error server terbaru (WITA). Hanya
            error tak terduga dan respons status 5xx yang dicatat.
          </p>
        </div>

        {logs.length > 0 ? (
          <span className="inline-flex self-start rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:self-auto">
            {logs.length} catatan
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200">
          Catatan error server gagal dimuat: {error}
        </p>
      ) : null}

      {!error && logs.length === 0 ? (
        <p
          data-testid="error-log-empty"
          className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400"
        >
          Belum ada error tercatat.
        </p>
      ) : null}

      {logs.length > 0 ? (
        <ul
          data-testid="error-log-list"
          className="mt-4 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/40 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/30"
        >
          {logs.map((log) => {
            const sourceClass =
              SOURCE_BADGE_CLASS[log.source] ?? SOURCE_BADGE_CLASS.other;
            const messageDisplay = clipForDisplay(
              log.message,
              MAX_DISPLAY_MESSAGE_CHARS
            );
            const detailDisplay = log.detail
              ? clipForDisplay(log.detail, MAX_DISPLAY_DETAIL_CHARS)
              : null;

            return (
              <li
                key={log.id}
                data-testid="error-log-item"
                data-error-source={log.source}
                className="flex flex-col gap-1.5 px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    data-testid="error-log-source"
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[12px] font-semibold ${sourceClass}`}
                  >
                    {log.source}
                  </span>

                  {log.status_code !== null ? (
                    <span
                      data-testid="error-log-status"
                      className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[12px] font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                    >
                      {log.status_code}
                    </span>
                  ) : null}

                  <code
                    data-testid="error-log-route"
                    className="break-all font-mono text-[12px] font-medium text-slate-800 dark:text-slate-200"
                  >
                    {log.route}
                  </code>

                  <time
                    dateTime={log.created_at}
                    data-testid="error-log-time"
                    className="text-[12px] text-slate-500 dark:text-slate-400 sm:ml-auto"
                  >
                    {formatErrorTimestampWita(log.created_at)}
                  </time>
                </div>

                <p
                  data-testid="error-log-message"
                  title={messageDisplay.clipped ? log.message : undefined}
                  className="line-clamp-2 break-words text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                >
                  {messageDisplay.text}
                </p>

                {detailDisplay ? (
                  <p
                    title={detailDisplay.clipped ? (log.detail ?? undefined) : undefined}
                    className="line-clamp-1 break-all font-mono text-[12px] text-slate-500 dark:text-slate-400"
                  >
                    {detailDisplay.text}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
