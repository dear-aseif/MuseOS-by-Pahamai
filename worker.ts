/* eslint-disable @typescript-eslint/ban-ts-comment -- entry Worker di luar typecheck Next */
// @ts-nocheck entry Worker di luar typecheck Next, dibundel wrangler.
// Entry Worker MuseOS: fetch dari OpenNext, scheduled untuk ronda satpam.
// Ronda hanya mencatat temuan shadow lewat endpoint internal, tidak mengetuk.
// Berkas hasil build OpenNext, ada sesudah build:worker.
import openNextWorker from "./.open-next/worker.js";

interface SatpamEnv {
  WORKER_SELF_REFERENCE: { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  SATPAM_CRON_KEY?: string;
}

const worker = {
  fetch: openNextWorker.fetch,
  async scheduled(
    _event: unknown,
    env: SatpamEnv,
    ctx: { waitUntil: (promise: Promise<unknown>) => void }
  ) {
    const cronKey = (env.SATPAM_CRON_KEY ?? "").trim();
    if (!cronKey) {
      // Tanpa kunci, jangan panggil endpoint sama sekali.
      console.error("satpam-ronda dilewati: SATPAM_CRON_KEY kosong.");
      return;
    }
    ctx.waitUntil(
      // Host generik: service binding mengabaikan host dan meneruskan ke
      // Worker ini sendiri; jangan tanam domain instalasi tertentu.
      env.WORKER_SELF_REFERENCE.fetch(
        "https://museos.internal/api/agent/satpam-ronda",
        {
          method: "POST",
          headers: { "x-satpam-cron": cronKey },
        }
      )
        .then((response) => {
          if (!response.ok) {
            console.error(
              `satpam-ronda gagal: HTTP ${response.status}.`
            );
          }
        })
        .catch((error) => {
          console.error(
            "satpam-ronda gagal:",
            error instanceof Error ? error.message : "kesalahan tidak dikenal"
          );
        })
    );
  },
};

export default worker;
