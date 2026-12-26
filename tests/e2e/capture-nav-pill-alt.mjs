// Screenshot Nav_Pill_Alternative untuk keputusan Owner (Requirement 27).
//
// Pakai: node tests/e2e/capture-nav-pill-alt.mjs
//
// Skrip ini spawn `next dev` di port kosong dengan env Supabase kosong (pola
// sama dengan `capture-hero-fixture.mjs`), lalu untuk viewport 1440x1000 dan
// 390x844:
//   1. Buka `/` di konteks Playwright `bypassCSP: true` (opsi konteks uji,
//      bukan perubahan header) dan screenshot Hero apa adanya ke
//      `hero-asli-{lebar}.png`.
//   2. Sisipkan `tests/fixtures/nav-pill-alt.html`, sembunyikan isi
//      `[data-testid="landing-nav"]` dengan `visibility: hidden` supaya tata
//      letak tetap, salin lockup dan label tautan dari nav asli ke slot di
//      fixture, lalu screenshot ke `nav-pill-alt-{lebar}.png`.
// Hasil disimpan ke `test-results/landing-evidence/contoh-rasa/`.
//
// Pill hanya ada di sesi browser ini. Tidak ada komponen, route, maupun
// parameter query di `src/` yang ikut ter-build (Requirement 27.2, 27.4).

import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FIXTURE_PATH = fileURLToPath(
  new URL("../fixtures/nav-pill-alt.html", import.meta.url)
);
const OUT_DIR = path.join(REPO_ROOT, "test-results", "landing-evidence", "contoh-rasa");
const VIEWPORTS = [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
];
const EXPECTED_CTA_LABEL = "Minta akses";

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

async function settle(page) {
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  // Beri waktu hidrasi dan frame pertama video/poster.
  await page.waitForTimeout(1_500);
  await page.evaluate(() => {
    // Bekukan video Hero supaya screenshot asli dan alternatif memakai frame
    // yang sama, lalu sembunyikan indikator `next dev` yang tidak ada di
    // produksi. Keduanya hanya berlaku di sesi browser ini.
    for (const video of document.querySelectorAll("video")) video.pause();
    const style = document.createElement("style");
    style.textContent = "nextjs-portal { display: none !important; }";
    document.head.append(style);
  });
}

/**
 * Dijalankan di browser. Menyisipkan fixture, menyembunyikan isi nav asli,
 * dan menyalin lockup serta label tautan dari DOM nav asli.
 */
function injectNavPill({ fixtureHtml }) {
  const nav = document.querySelector('[data-testid="landing-nav"]');
  if (!nav) throw new Error('[data-testid="landing-nav"] tidak ditemukan.');

  const lockup = nav.querySelector(':scope > a[href="#atas"]');
  const links = [...nav.querySelectorAll('nav[aria-label="Navigasi utama"] a')];
  const login = nav.querySelector('a[href="/login"]');
  const cta = nav.querySelector('a[href="#daftar"]');
  if (!lockup || links.length === 0 || !login || !cta) {
    throw new Error("Lockup, tautan, Masuk, atau CTA tidak ditemukan di nav asli.");
  }

  const template = document.createElement("template");
  template.innerHTML = fixtureHtml.trim();
  const root = template.content.querySelector("#nav-pill-alt");
  if (!root) throw new Error("#nav-pill-alt tidak ditemukan di fixture.");

  root.querySelector('[data-slot="lockup"]').append(lockup.cloneNode(true));

  const linksSlot = root.querySelector('[data-slot="links"]');
  const linkTemplate = linksSlot.querySelector('[data-slot-template="link"]');
  linkTemplate.remove();
  for (const link of links) {
    const segment = linkTemplate.cloneNode(false);
    segment.removeAttribute("data-slot-template");
    segment.setAttribute("href", link.getAttribute("href"));
    segment.textContent = link.textContent;
    linksSlot.append(segment);
  }

  for (const [slot, source] of [
    ["login", login],
    ["cta", cta],
  ]) {
    const target = root.querySelector(`[data-slot="${slot}"]`);
    target.setAttribute("href", source.getAttribute("href"));
    target.textContent = source.textContent;
  }

  nav.style.visibility = "hidden";
  document.body.append(root);

  return {
    navVisibility: getComputedStyle(nav).visibility,
    sourceLabels: links.map((a) => a.textContent),
    pillLabels: [...linksSlot.querySelectorAll("a")].map((a) => a.textContent),
    ctaLabel: root.querySelector('[data-slot="cta"]').textContent,
    loginLabel: root.querySelector('[data-slot="login"]').textContent,
  };
}

async function captureViewport(browser, baseUrl, fixtureHtml, viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    bypassCSP: true,
  });
  try {
    const page = await context.newPage();
    const res = await page.goto(`${baseUrl}/`, { waitUntil: "load" });
    if (!res || res.status() !== 200) {
      throw new Error(`GET / mengembalikan status ${res?.status()}.`);
    }
    await settle(page);

    const heroPath = path.join(OUT_DIR, `hero-asli-${viewport.width}.png`);
    await page.screenshot({ path: heroPath, animations: "disabled" });

    const info = await page.evaluate(injectNavPill, { fixtureHtml });
    if (info.navVisibility !== "hidden") {
      throw new Error(`Nav asli tidak tersembunyi (visibility: ${info.navVisibility}).`);
    }
    if (JSON.stringify(info.pillLabels) !== JSON.stringify(info.sourceLabels)) {
      throw new Error(
        `Label pill ${JSON.stringify(info.pillLabels)} beda dari nav asli ${JSON.stringify(info.sourceLabels)}.`
      );
    }
    if (info.ctaLabel !== EXPECTED_CTA_LABEL) {
      throw new Error(`Label CTA "${info.ctaLabel}", seharusnya "${EXPECTED_CTA_LABEL}".`);
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    const pillPath = path.join(OUT_DIR, `nav-pill-alt-${viewport.width}.png`);
    await page.screenshot({ path: pillPath, animations: "disabled" });

    return { heroPath, pillPath, info };
  } finally {
    await context.close();
  }
}

async function main() {
  const fixtureHtml = await readFile(FIXTURE_PATH, "utf8");
  await mkdir(OUT_DIR, { recursive: true });

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn(
    "npx",
    ["next", "dev", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: REPO_ROOT,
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

  let browser;
  try {
    await waitForServer(baseUrl);
    const { chromium } = await import("@playwright/test");
    browser = await chromium.launch();
    for (const viewport of VIEWPORTS) {
      const { heroPath, pillPath, info } = await captureViewport(
        browser,
        baseUrl,
        fixtureHtml,
        viewport
      );
      console.log(
        `${viewport.width}: ${path.relative(REPO_ROOT, heroPath)}, ${path.relative(REPO_ROOT, pillPath)} ` +
          `(tautan: ${info.pillLabels.join(", ")}; ${info.loginLabel}; CTA: ${info.ctaLabel})`
      );
    }
  } catch (error) {
    console.error(serverLog.slice(-4000));
    throw error;
  } finally {
    await browser?.close();
    stopServer(serverProc);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
