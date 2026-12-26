// Ambil snapshot DOM SSR Hero landing sebagai baseline (Requirement 1.1, 18.5).
//
// Pakai: node tests/e2e/capture-hero-fixture.mjs [--out <path>]
//
// Skrip ini spawn `next dev` di port kosong dengan env Supabase kosong
// (supaya `/` selalu merender LandingPage), mengambil HTML SSR `/`, mem-parse
// dengan jsdom, lalu menyimpan `outerHTML` `[data-testid="landing-hero"]` ke
// `tests/fixtures/landing-hero-4152e43.html` (bawaan) atau ke `--out <path>`
// (relatif terhadap direktori kerja). Rantai fixture:
//   - `landing-hero-4152e43.html` (`HERO_FIXTURE_PATH`): Hero asli, bawaan skrip.
//   - `landing-hero-baseline-2.html` (`HERO_BASELINE_2_PATH`): sesudah
//     Hero_Subtitle_Exception, diambil dengan
//     `--out tests/fixtures/landing-hero-baseline-2.html`. Riwayat sejak task 6.8.
//   - `landing-hero-baseline-3.html` (`HERO_BASELINE_3_PATH`): sesudah
//     Hero_Nav_Exception (task 6.8), diambil dengan
//     `--out tests/fixtures/landing-hero-baseline-3.html`. Riwayat sejak task 6.13.
//   - `landing-hero-baseline-4.html` (`HERO_BASELINE_4_PATH`): sesudah padding
//     nav pill HP dikecilkan (task 6.13), diambil dengan
//     `--out tests/fixtures/landing-hero-baseline-4.html`. Riwayat sejak task 18.1.
//   - `landing-hero-baseline-5.html` (`HERO_BASELINE_PATH`): Hero_Baseline
//     sesudah Hero_CTA_Exception (task 18.1: CTA nav dan baris CTA Hero ke repo
//     GitHub, plus CTA sekunder tester Pro), diambil dengan
//     `--out tests/fixtures/landing-hero-baseline-5.html`. Hero terkunci ke sini.
// Fixture lama jangan ditimpa: selalu pakai `--out` ke berkas baru.
//
// Normalisasi (dipakai juga oleh uji pembanding di task 8.1, impor
// `normalizeHeroHtml` dari berkas ini supaya aturannya identik):
//   1. Whitespace di antara dua tag (`>` diikuti spasi/baris baru lalu `<`)
//      diringkas menjadi `><`.
//   2. Whitespace di awal dan akhir string dibuang (trim).
// Teks di dalam elemen dan nilai atribut tidak diubah.
//
// Fixture ditulis dengan satu baris baru di akhir berkas. Pembanding sebaiknya
// membaca fixture lalu memanggil `normalizeHeroHtml` pada kedua sisi.

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HERO_SELECTOR = '[data-testid="landing-hero"]';
export const HERO_FIXTURE_PATH = fileURLToPath(
  new URL("../fixtures/landing-hero-4152e43.html", import.meta.url)
);
export const HERO_BASELINE_2_PATH = fileURLToPath(
  new URL("../fixtures/landing-hero-baseline-2.html", import.meta.url)
);
export const HERO_BASELINE_3_PATH = fileURLToPath(
  new URL("../fixtures/landing-hero-baseline-3.html", import.meta.url)
);
export const HERO_BASELINE_4_PATH = fileURLToPath(
  new URL("../fixtures/landing-hero-baseline-4.html", import.meta.url)
);
export const HERO_BASELINE_PATH = fileURLToPath(
  new URL("../fixtures/landing-hero-baseline-5.html", import.meta.url)
);

/** Baca `--out <path>` atau `--out=<path>`; tanpa argumen hasilnya fixture 4152e43. */
export function resolveOutPath(argv, cwd = process.cwd()) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    let value;
    if (arg === "--out") {
      value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("Argumen --out butuh path berkas.");
      }
    } else if (arg.startsWith("--out=")) {
      value = arg.slice("--out=".length);
      if (!value) throw new Error("Argumen --out butuh path berkas.");
    }
    if (value) return path.resolve(cwd, value);
  }
  return HERO_FIXTURE_PATH;
}

export function normalizeHeroHtml(html) {
  return html.replace(/>\s+</g, "><").trim();
}

export async function extractHeroHtml(pageHtml) {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM(pageHtml);
  const hero = dom.window.document.querySelector(HERO_SELECTOR);
  if (!hero) {
    throw new Error(`Elemen ${HERO_SELECTOR} tidak ditemukan di HTML SSR.`);
  }
  const html = normalizeHeroHtml(hero.outerHTML);
  dom.window.close();
  return html;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Gagal mendapatkan port kosong."));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(baseUrl, timeoutMs = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      // Permintaan pertama ke `next dev` memicu kompilasi, jadi timeout per
      // permintaan dibuat longgar.
      const res = await fetch(`${baseUrl}/`, {
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status < 500) return;
    } catch {
      // Tunggu server siap.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server Next.js tidak siap di ${baseUrl} dalam ${timeoutMs}ms.`);
}

function stopServer(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    // Proses dijalankan detached, jadi bunuh seluruh grup (npx, next, worker).
    process.kill(-proc.pid, "SIGTERM");
  } catch {
    try {
      proc.kill("SIGTERM");
    } catch {
      // Proses sudah berhenti.
    }
  }
}

async function main() {
  const outPath = resolveOutPath(process.argv.slice(2));
  const repoRoot = path.resolve(path.dirname(HERO_FIXTURE_PATH), "..", "..");
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn(
    "npx",
    ["next", "dev", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    }
  );
  let serverLog = "";
  serverProc.stdout.on("data", (chunk) => (serverLog += chunk));
  serverProc.stderr.on("data", (chunk) => (serverLog += chunk));

  const onSignal = () => {
    stopServer(serverProc);
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    await waitForServer(baseUrl);
    const res = await fetch(`${baseUrl}/`, {
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status !== 200) {
      throw new Error(`GET / mengembalikan status ${res.status}.`);
    }
    const heroHtml = await extractHeroHtml(await res.text());
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, `${heroHtml}\n`, "utf8");
    console.log(
      `Fixture hero ditulis ke ${path.relative(repoRoot, outPath)} (${Buffer.byteLength(heroHtml)} byte).`
    );
  } catch (error) {
    console.error(serverLog.slice(-4000));
    throw error;
  } finally {
    stopServer(serverProc);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
