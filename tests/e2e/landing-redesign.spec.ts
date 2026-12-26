// Uji browser landing Sermo × Undertone (task 14, design bagian "Uji browser").
//
// Pola server mengikuti `audit-public-auth.spec.ts`: `next start` hasil `npm run build`
// di port kosong dengan env Supabase kosong, jadi `/` selalu merender LandingPage.
// Task 14.1 menulis uji tata letak, permukaan, Feature_Bento, Preview_Slot, copy, dan
// warna CTA. Task 14.2 (popup) dan 14.3 (kualitas tampilan) menambah blok `describe`
// di akhir berkas dan memakai helper di bawah.

import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { LANDING_CONTENT } from "@/lib/landing/content";
import {
  BENTO_MOCK_DATA,
  CLOSING_STATUS_PILLS,
  HERO_COPY,
  MOCKUP_DASHBOARD_DATA,
  SECTION_TWO_COPY,
} from "@/lib/landing/hero-mockup-data";
import { HERMES_ALLOWLIST, LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";

// ---------------------------------------------------------------------------
// Konstanta bersama
// ---------------------------------------------------------------------------

/** Viewport design bagian uji browser, ditambah 1280 dan 640 untuk Proof_Band dan nav. */
const VIEWPORTS = {
  1440: { width: 1440, height: 1000 },
  1280: { width: 1280, height: 900 },
  1024: { width: 1024, height: 900 },
  768: { width: 768, height: 1000 },
  640: { width: 640, height: 900 },
  390: { width: 390, height: 844 },
  360: { width: 360, height: 780 },
} as const;
type ViewportWidth = keyof typeof VIEWPORTS;

const COLOR = {
  darkAlt: "rgb(19, 26, 20)",
  dark: "rgb(11, 15, 12)",
  raised: "rgb(28, 36, 29)",
  green: "rgb(22, 163, 74)",
  white: "rgb(255, 255, 255)",
  cream: "rgb(245, 241, 232)",
  transparent: "rgba(0, 0, 0, 0)",
} as const;

/** Urutan 12 section (design bagian "Urutan section, latar, dan nomor"). */
const SECTION_ORDER = [
  "landing-hero",
  "landing-section-two",
  "landing-proof-band",
  "landing-comparison",
  "landing-how",
  "landing-proof",
  "landing-pricing",
  "landing-security",
  "landing-faq",
  "landing-closing",
  "landing-agent-summary",
  "landing-footer",
] as const;
/** Section 2 sampai 10, yang latarnya bergantian. */
const ALTERNATING_SECTIONS = SECTION_ORDER.slice(1, 10);
/** Section 2 sampai 10 dengan Two_Tone_Headline (Proof_Band tanpa heading). */
const HEADLINE_SECTIONS = ALTERNATING_SECTIONS.filter((id) => id !== "landing-proof-band");
/** Section yang dibingkai Hairline_Frame: Section_Two sampai footer. */
const FRAMED_SECTIONS = SECTION_ORDER.slice(1);

const REPO_URL = LANDING_CONTENT.repoUrl;
const NAV_CTA_LABEL = HERO_COPY.navCtaLabel;

/**
 * Tinggi `[data-testid="landing-nav"]` dan posisi y `h1` Hero (task 6.8, dijaga sama di
 * task 6.13 dan 18.1). Tinggi header 68 piksel di bawah 640 dan 80 piksel mulai 640
 * (design bagian Hero_Nav_Exception). Posisi y `h1` adalah tinggi header ditambah
 * `pt-8` (32 piksel) di 390 dan `md:pt-14` (56 piksel) di 768 dan 1440, diukur di
 * halaman Hero_Baseline.
 */
const NAV_METRICS: Record<390 | 768 | 1440, { navHeight: number; h1Y: number }> = {
  390: { navHeight: 68, h1Y: 100 },
  768: { navHeight: 80, h1Y: 136 },
  1440: { navHeight: 80, h1Y: 136 },
};

const FORBIDDEN_NAME_PATTERN = /\b(?:Elsa|Sam|Deva|Hermes)\b/i;
const MINTA_AKSES_PATTERN = /minta akses/i;
const LAUNCH_WAIT_WORDS = [
  "dikabari",
  "kabari",
  "meluncur",
  "daftar peminat",
  "peminat",
  "daftar tunggu",
  "sebelum rilis",
  "saat siap",
  "sedang disiapkan",
  "nanti",
];
const LAUNCH_WAIT_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:${LAUNCH_WAIT_WORDS.map((word) => word.split(" ").join("\\s+")).join("|")})(?![\\p{L}\\p{N}_])`,
  "iu"
);

type HeroFixtureModule = {
  HERO_BASELINE_PATH: string;
  extractHeroHtml: (pageHtml: string) => Promise<string>;
  normalizeHeroHtml: (html: string) => string;
};

/**
 * `capture-hero-fixture.mjs` memakai `import.meta`, jadi dimuat lewat `import()` native
 * saat uji berjalan, bukan impor statis yang ditranspilasi ke CommonJS.
 */
async function loadHeroFixtureModule(): Promise<HeroFixtureModule> {
  const url = pathToFileURL(path.join(__dirname, "capture-hero-fixture.mjs")).href;
  const nativeImport = new Function("specifier", "return import(specifier)") as (
    specifier: string
  ) => Promise<HeroFixtureModule>;
  return nativeImport(url);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

async function getFreePort(): Promise<number> {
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

async function waitForServer(url: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/`, { signal: AbortSignal.timeout(2000) });
      if (res.status < 500) return;
    } catch {
      // Tunggu server siap.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server Next.js tidak siap di ${url} dalam ${timeoutMs}ms.`);
}

/**
 * Jalankan `next start` di port kosong dengan env Supabase kosong. Server utama tanpa
 * env site key Turnstile (halaman lalu membaca `vars` `wrangler.jsonc`); uji kiriman
 * popup (task 14.2) memakai server kedua dengan site key uji Cloudflare.
 */
async function startNextServer(turnstileSiteKey = ""): Promise<{ proc: ChildProcess; url: string }> {
  const port = await getFreePort();
  const url = `http://127.0.0.1:${port}`;
  const proc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: turnstileSiteKey,
    },
    stdio: "pipe",
    // Grup proses sendiri supaya `npx` dan `next-server` ikut berhenti di afterAll.
    detached: true,
  });
  await waitForServer(url);
  return { proc, url };
}

function stopNextServer(proc: ChildProcess | null) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    if (proc.pid) process.kill(-proc.pid, "SIGTERM");
  } catch {
    proc.kill("SIGTERM");
  }
}

let serverProc: ChildProcess | null = null;
let baseUrl = "";

test.beforeAll(async () => {
  const server = await startNextServer();
  serverProc = server.proc;
  baseUrl = server.url;
});

test.afterAll(async () => {
  stopNextServer(serverProc);
});

// ---------------------------------------------------------------------------
// Helper halaman
// ---------------------------------------------------------------------------

type Box = { x: number; y: number; width: number; height: number };

/** Buka `/` di lebar tertentu, tunggu font dan hidrasi Preview_Slot (tanda React aktif). */
async function gotoLanding(page: Page, width: ViewportWidth, hash = "", origin = baseUrl) {
  await page.setViewportSize(VIEWPORTS[width]);
  await page.goto(`${origin}/${hash}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.getByTestId("landing-preview-slot")).not.toHaveAttribute(
    "data-preview-reason",
    "not-checked"
  );
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Elemen tidak punya kotak (tidak terlihat).");
  return box;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function computed(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (el, prop) => getComputedStyle(el).getPropertyValue(prop),
    property
  );
}

async function expectNoPageOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/** Bungkam Repo_Link supaya klik CTA Download tidak keluar ke internet. */
async function stubRepoLink(page: Page) {
  await page.context().route("https://github.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>repo</title>" })
  );
}

const PREVIEW_PATH = "/app-preview";

type PreviewMock = {
  status?: number;
  headers?: Record<string, string>;
  /** Jeda sebelum `HEAD` dijawab, supaya status `loading` sempat terbaca. */
  headDelayMs?: number;
};

/** Tiruan route `/app-preview` milik Sam. Tanpa argumen: respons lulus Preview_Check. */
async function mockPreviewRoute(page: Page, mock: PreviewMock = {}) {
  const status = mock.status ?? 200;
  const headers = {
    "content-type": "text/html; charset=utf-8",
    ...(mock.headers ?? {
      "x-frame-options": "SAMEORIGIN",
      "content-security-policy": "frame-ancestors 'self'",
    }),
  };
  await page.route(
    (url) => url.pathname === PREVIEW_PATH,
    async (route: Route) => {
      if (route.request().method() === "HEAD" && mock.headDelayMs) {
        await new Promise((r) => setTimeout(r, mock.headDelayMs));
      }
      await route.fulfill({
        status,
        headers,
        body: "<!doctype html><title>pratinjau</title><body style=\"margin:0;background:#0B0F0C\"></body>",
      });
    }
  );
}

/** Jumlah elemen `[data-panel="raised"]` per `data-tone` section. */
async function raisedPanelsByTone(page: Page) {
  return page.evaluate((raisedBg) => {
    return [...document.querySelectorAll<HTMLElement>("[data-tone]")].map((section) => {
      const panels = [...section.querySelectorAll<HTMLElement>('[data-panel="raised"]')];
      return {
        id: section.dataset.testid ?? "",
        tone: section.dataset.tone ?? "",
        count: panels.length,
        backgrounds: panels.map((panel) => getComputedStyle(panel).backgroundColor),
        raisedBg,
      };
    });
  }, COLOR.raised);
}

/**
 * Elemen berlatar hijau solid yang memuat teks sendiri atau berupa `a`/`button`.
 * Mengembalikan teks, tag, warna teks, dan apakah berada di dalam `aria-hidden`.
 */
async function greenTextElements(page: Page, scopeSelector = "body") {
  return page.evaluate(
    ({ green, scope }) => {
      const root = document.querySelector(scope);
      if (!root) return [];
      return [...root.querySelectorAll<HTMLElement>("*")]
        .filter((el) => getComputedStyle(el).backgroundColor === green)
        .filter((el) => {
          const tag = el.tagName.toLowerCase();
          const ownText = [...el.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
          );
          return tag === "a" || tag === "button" || ownText;
        })
        .map((el) => ({
          text: (el.textContent ?? "").trim(),
          tag: el.tagName.toLowerCase(),
          color: getComputedStyle(el).color,
          ariaHidden: Boolean(el.closest('[aria-hidden="true"]')),
          inBentoCard: el.closest("[data-testid^='landing-feature-bento-card-']")?.getAttribute("data-testid") ?? null,
        }));
    },
    { green: COLOR.green, scope: scopeSelector }
  );
}

/** Teks tampil dan atribut `aria-label`, `title`, `alt` di dalam elemen. */
async function visibleTextAndLabels(locator: Locator) {
  return locator.evaluate((root) => {
    const labels = [...root.querySelectorAll<HTMLElement>("[aria-label], [title], [alt]")].flatMap(
      (el) =>
        ["aria-label", "title", "alt"]
          .map((name) => el.getAttribute(name))
          .filter((value): value is string => Boolean(value))
    );
    return { text: (root as HTMLElement).innerText, labels };
  });
}

/**
 * Warna cincin fokus sebagai RGBA 0 sampai 255, dibaca dari bayangan `box-shadow` dengan
 * sebaran terbesar lalu dilukis ke kanvas, jadi notasi warna (rgb, oklab) tidak penting.
 */
async function focusRingColor(locator: Locator) {
  await locator.focus();
  return locator.evaluate((el) => {
    const focusVisible = el.matches(":focus-visible");
    const shadow = getComputedStyle(el).boxShadow;
    const parts: string[] = [];
    let depth = 0;
    let current = "";
    for (const char of shadow) {
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      if (char === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    if (current.trim()) parts.push(current.trim());
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const paint = (color: string) => {
      if (!ctx) return [0, 0, 0, 0];
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0, 0, 0, 0)";
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const rings = parts
      .map((part) => {
        const color = /^(?:[a-z-]+\([^)]*\)|#[0-9a-f]+|[a-z]+)/i.exec(part)?.[0] ?? "";
        const lengths = part
          .slice(color.length)
          .trim()
          .split(/\s+/)
          .map((token) => Number.parseFloat(token))
          .filter((value) => !Number.isNaN(value));
        return { rgba: paint(color), spread: lengths[3] ?? 0 };
      })
      .filter((ring) => ring.rgba[3] > 0 && ring.spread > 0)
      .sort((a, b) => b.spread - a.spread);
    return { focusVisible, rgba: rings[0]?.rgba ?? null, shadow };
  });
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

test.describe("Hero", () => {
  test("DOM SSR Hero sama dengan Hero_Baseline baseline-5", async ({ request }) => {
    const res = await request.get(`${baseUrl}/`);
    expect(res.status()).toBe(200);
    const { HERO_BASELINE_PATH, extractHeroHtml, normalizeHeroHtml } = await loadHeroFixtureModule();
    const actual = await extractHeroHtml(await res.text());
    const expected = normalizeHeroHtml(await readFile(HERO_BASELINE_PATH, "utf8"));
    expect(actual).toBe(expected);
  });

  test("font Hero tanpa Geist Mono, Hero sticky di 1440 di bawah Section_Two", async ({ page }) => {
    await gotoLanding(page, 1440);
    const hero = page.getByTestId("landing-hero");
    const monoInHero = await hero.evaluate((root) =>
      [root, ...root.querySelectorAll<HTMLElement>("*")]
        .filter((el) => getComputedStyle(el).fontFamily.includes("Geist Mono"))
        .map((el) => el.tagName)
    );
    expect(monoInHero).toEqual([]);

    expect(await computed(hero, "position")).toBe("sticky");
    const heroZ = Number(await computed(hero, "z-index"));
    const sectionTwoZ = Number(await computed(page.getByTestId("landing-section-two"), "z-index"));
    expect(sectionTwoZ).toBeGreaterThan(heroZ);
  });
});

// ---------------------------------------------------------------------------
// Nav pill dan CTA nav
// ---------------------------------------------------------------------------

test.describe("Nav pill", () => {
  const header = (page: Page) => page.getByTestId("landing-nav");
  const pill = (page: Page) => header(page).locator(":scope > div").first();
  const lockup = (page: Page) => header(page).locator('a[href="#atas"]');
  const login = (page: Page) => header(page).locator('a[href="/login"]');
  const navCta = (page: Page) => header(page).getByRole("link", { name: NAV_CTA_LABEL, exact: true });

  test("di 1440 empat tautan di dalam pill berlatar, Masuk dan CTA putih di kanan", async ({ page }) => {
    await gotoLanding(page, 1440);
    const nav = header(page).locator('nav[aria-label="Navigasi utama"]');
    await expect(nav).toBeVisible();
    expect(await computed(nav, "background-color")).not.toBe(COLOR.transparent);
    const navBox = await boxOf(nav);

    const links = nav.locator("a");
    await expect(links).toHaveCount(HERO_COPY.navLinks.length);
    for (const [index, item] of HERO_COPY.navLinks.entries()) {
      const link = links.nth(index);
      await expect(link).toHaveText(item.label);
      await expect(link).toHaveAttribute("href", item.href);
      const box = await boxOf(link);
      expect(box.x).toBeGreaterThanOrEqual(navBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(navBox.x + navBox.width);
    }

    for (const right of [login(page), navCta(page)]) {
      await expect(right).toBeVisible();
      expect((await boxOf(right)).x).toBeGreaterThanOrEqual(navBox.x + navBox.width);
    }
    expect(await computed(navCta(page), "background-color")).toBe(COLOR.white);
    expect(await computed(header(page), "position")).not.toBe("fixed");
  });

  for (const width of [390, 360] as const) {
    test(`di ${width} lockup, Masuk, dan CTA terlihat tanpa beririsan, tautan section tersembunyi`, async ({ page }) => {
      await gotoLanding(page, width);
      const boxes: Box[] = [];
      for (const item of [lockup(page), login(page), navCta(page)]) {
        await expect(item).toBeVisible();
        boxes.push(await boxOf(item));
      }
      expect(intersects(boxes[0], boxes[1])).toBe(false);
      expect(intersects(boxes[1], boxes[2])).toBe(false);
      expect(intersects(boxes[0], boxes[2])).toBe(false);

      await expect(header(page).locator('nav[aria-label="Navigasi utama"]')).toBeHidden();
      const overflow = await pill(page).evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await computed(navCta(page), "background-color")).toBe(COLOR.white);
      expect(await computed(header(page), "position")).not.toBe("fixed");
    });
  }

  test("tinggi nav dan posisi y h1 sama dengan angka task 6.8", async ({ page }) => {
    for (const width of [390, 768, 1440] as const) {
      await gotoLanding(page, width);
      const expected = NAV_METRICS[width];
      const navBox = await boxOf(header(page));
      const h1Box = await boxOf(page.getByTestId("landing-hero").locator("h1"));
      expect(Math.abs(navBox.height - expected.navHeight), `tinggi nav di ${width}`).toBeLessThanOrEqual(1);
      expect(Math.abs(h1Box.y - expected.h1Y), `y h1 di ${width}`).toBeLessThanOrEqual(1);
    }
  });

  test("CTA nav: nama aksesibel, teks tampak, tautan repo, dan tanpa overflow di enam lebar", async ({ page }) => {
    const fullLabel = NAV_CTA_LABEL;
    const shortLabel = fullLabel.split(" ")[0];
    for (const width of [360, 390, 768, 1024, 1280, 1440] as const) {
      await gotoLanding(page, width);
      const cta = navCta(page);
      await expect(cta, `CTA nav di ${width}`).toBeVisible();
      await expect(cta).toHaveAttribute("href", REPO_URL);
      await expect(cta).toHaveAttribute("target", "_blank");
      await expect(cta).toHaveAttribute("rel", "noopener noreferrer");

      const visibleText = (await cta.innerText()).trim();
      expect(visibleText, `teks tampak CTA nav di ${width}`).toBe(width >= 1280 ? fullLabel : shortLabel);
      const lineCount = await cta.evaluate((el) => {
        const span = [...el.querySelectorAll("span")].find((s) => getComputedStyle(s).display !== "none");
        const range = document.createRange();
        range.selectNodeContents(span ?? el);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lineCount, `CTA nav satu baris di ${width}`).toBe(1);

      for (const container of [header(page), pill(page)]) {
        const overflow = await container.evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(overflow, `nav meluber di ${width}`).toBeLessThanOrEqual(0);
      }
      await expect(login(page)).toBeVisible();
      const boxes = [await boxOf(lockup(page)), await boxOf(login(page)), await boxOf(cta)];
      expect(intersects(boxes[0], boxes[1])).toBe(false);
      expect(intersects(boxes[1], boxes[2])).toBe(false);
      expect(intersects(boxes[0], boxes[2])).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Urutan section, permukaan, frame, dan tipografi
// ---------------------------------------------------------------------------

test.describe("Urutan section dan permukaan", () => {
  test("urutan 12 section dan latar bergantian mulai Section_Two, ekor gelap", async ({ page }) => {
    await gotoLanding(page, 1440);
    const order = await page.evaluate((ids) => {
      const nodes = ids.map((id) => document.querySelector(`[data-testid="${id}"]`));
      return nodes.every(
        (node, index) =>
          node !== null &&
          (index === 0 ||
            Boolean(nodes[index - 1]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING))
      );
    }, [...SECTION_ORDER]);
    expect(order).toBe(true);

    const backgrounds: string[] = [];
    for (const id of ALTERNATING_SECTIONS) {
      backgrounds.push(await computed(page.getByTestId(id), "background-color"));
    }
    expect(backgrounds).toEqual(
      ALTERNATING_SECTIONS.map((_, index) => (index % 2 === 0 ? COLOR.darkAlt : COLOR.dark))
    );
    for (const id of ["landing-agent-summary", "landing-footer"]) {
      expect(await computed(page.getByTestId(id), "background-color")).toBe(COLOR.dark);
    }
  });

  test("Micro_Label nomor section 02 sampai 10 berurutan di DOM", async ({ page }) => {
    await gotoLanding(page, 1440);
    const numbers = await page.locator("[data-micro-number]").allTextContents();
    expect(numbers).toEqual(["02", "03", "04", "05", "06", "07", "08", "09", "10"]);
  });

  test("tanpa krem di luar Hero dan tanpa permukaan cream maupun inverted", async ({ page }) => {
    for (const width of [1440, 390] as const) {
      await gotoLanding(page, width);
      await expect(page.locator('[data-tone="cream"]')).toHaveCount(0);
      await expect(page.locator('[data-panel="inverted"]')).toHaveCount(0);
      const creamHits = await page.evaluate((cream) => {
        const hero = document.querySelector('[data-testid="landing-hero"]');
        const props = [
          "color",
          "background-color",
          "border-top-color",
          "border-right-color",
          "border-bottom-color",
          "border-left-color",
          "outline-color",
        ];
        return [...document.body.querySelectorAll<HTMLElement>("*")]
          .filter((el) => !hero?.contains(el))
          .filter((el) => {
            const style = getComputedStyle(el);
            return props.some((prop) => style.getPropertyValue(prop) === cream);
          })
          .map((el) => el.outerHTML.slice(0, 120));
      }, COLOR.cream);
      expect(creamHits, `warna krem di ${width}`).toEqual([]);
    }
  });

  test("tiap Dark_Alt_Section tepat satu Raised_Panel, Dark_Section tanpa", async ({ page }) => {
    await gotoLanding(page, 1440);
    const sections = await raisedPanelsByTone(page);
    const darkAlt = sections.filter((s) => s.tone === "dark-alt");
    const dark = sections.filter((s) => s.tone === "dark");
    expect(darkAlt.map((s) => s.id)).toEqual([
      "landing-section-two",
      "landing-comparison",
      "landing-proof",
      "landing-security",
      "landing-closing",
    ]);
    for (const section of darkAlt) {
      expect(section.count, section.id).toBe(1);
      expect(section.backgrounds, section.id).toEqual([COLOR.raised]);
    }
    expect(dark.length).toBeGreaterThanOrEqual(6);
    for (const section of dark) {
      expect(section.count, section.id).toBe(0);
    }
  });

  test("Hairline_Frame di 1440 menyambung dari Section_Two sampai footer, tersembunyi di 768 dan 390", async ({ page }) => {
    const frameInfo = () =>
      page.evaluate((ids) => {
        return ids.map((id) => {
          const section = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
          const frame = section.querySelector<HTMLElement>('[class*="xl:before:block"]');
          if (!frame) return { id, found: false } as const;
          const rect = frame.getBoundingClientRect();
          const sectionRect = section.getBoundingClientRect();
          const before = getComputedStyle(frame, "::before");
          const after = getComputedStyle(frame, "::after");
          return {
            id,
            found: true,
            left: rect.left,
            right: rect.right,
            top: rect.top + window.scrollY,
            bottom: rect.bottom + window.scrollY,
            sectionTop: sectionRect.top + window.scrollY,
            sectionBottom: sectionRect.bottom + window.scrollY,
            beforeDisplay: before.display,
            afterDisplay: after.display,
            beforeWidth: before.width,
            afterWidth: after.width,
          } as const;
        });
      }, [...FRAMED_SECTIONS]);

    await gotoLanding(page, 1440);
    const heroFrame = await page
      .getByTestId("landing-hero")
      .locator('[class*="xl:before:block"]')
      .count();
    expect(heroFrame).toBe(0);
    const frames = await frameInfo();
    let previousBottom: number | null = null;
    for (const frame of frames) {
      expect(frame.found, frame.id).toBe(true);
      if (!frame.found) continue;
      expect(frame.beforeDisplay, frame.id).toBe("block");
      expect(frame.afterDisplay, frame.id).toBe("block");
      expect(frame.beforeWidth).toBe("1px");
      expect(frame.afterWidth).toBe("1px");
      expect(Math.abs(frame.left - 144), frame.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(frame.right - 1296), frame.id).toBeLessThanOrEqual(0.5);
      // Frame setinggi section, dan section saling menempel.
      expect(Math.abs(frame.top - frame.sectionTop), frame.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(frame.bottom - frame.sectionBottom), frame.id).toBeLessThanOrEqual(0.5);
      if (previousBottom !== null) {
        expect(Math.abs(frame.top - previousBottom), `celah sebelum ${frame.id}`).toBeLessThanOrEqual(0.5);
      }
      previousBottom = frame.bottom;
    }

    for (const width of [768, 390] as const) {
      await gotoLanding(page, width);
      for (const frame of await frameInfo()) {
        if (!frame.found) throw new Error(`frame ${frame.id} hilang`);
        expect(frame.beforeDisplay, `${frame.id} di ${width}`).toBe("none");
        expect(frame.afterDisplay, `${frame.id} di ${width}`).toBe("none");
      }
    }
  });

  test("Two_Tone_Headline tanpa Accent_Word, semua heading tegak, tanpa Instrument Serif", async ({ page }) => {
    for (const width of [1440, 390] as const) {
      await gotoLanding(page, width);
      for (const id of HEADLINE_SECTIONS) {
        const heading = page.getByTestId(id).locator("h2").first();
        await expect(heading.locator("[data-headline-part]"), `${id} di ${width}`).toHaveCount(2);
        await expect(heading.locator('[data-headline-part="lead"]')).toHaveCount(1);
        await expect(heading.locator('[data-headline-part="trail"]')).toHaveCount(1);
        await expect(heading.locator("[data-accent-word], em")).toHaveCount(0);
        if (width === 1440) {
          const paddingLeft = Number.parseFloat(
            await computed(heading.locator('[data-headline-part="trail"]'), "padding-left")
          );
          expect(paddingLeft, `${id} trail menjorok`).toBeGreaterThan(0);
        }
      }
      const styleHits = await page.evaluate(() => {
        const root = document.querySelector("body")!;
        const headingTree = [...root.querySelectorAll<HTMLElement>("h1, h2, h3")].flatMap((h) => [
          h,
          ...h.querySelectorAll<HTMLElement>("*"),
        ]);
        const italic = headingTree
          .filter((el) => getComputedStyle(el).fontStyle !== "normal")
          .map((el) => el.outerHTML.slice(0, 100));
        const serif = [...root.querySelectorAll<HTMLElement>("*")]
          .filter((el) => getComputedStyle(el).fontFamily.includes("Instrument Serif"))
          .map((el) => el.tagName);
        return { italic, serif };
      });
      expect(styleHits.italic, `heading miring di ${width}`).toEqual([]);
      expect(styleHits.serif, `Instrument Serif di ${width}`).toEqual([]);
    }
  });

  test("Micro_Label kapital bergeist Mono, Micro_Label dan heading sebelum artefak", async ({ page }) => {
    await gotoLanding(page, 1440);
    const labels = page.locator("p:has(> [data-micro-number])");
    await expect(labels).toHaveCount(9);
    for (let index = 0; index < 9; index += 1) {
      const label = labels.nth(index);
      expect(await computed(label, "text-transform")).toBe("uppercase");
      expect(await computed(label, "font-family")).toContain("Geist Mono");
    }

    const orderHits = await page.evaluate((ids) => {
      const follows = (a: Element | null, b: Element | null) =>
        Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return ids
        .map((id) => {
          const section = document.querySelector(`[data-testid="${id}"]`)!;
          const micro = section.querySelector("p:has(> [data-micro-number])");
          const heading = section.querySelector("h2");
          // Closing_CTA: pernyataan ada di dalam Raised_Panel, artefaknya baris CTA.
          const artifact =
            id === "landing-closing"
              ? section.querySelector('[data-testid="landing-closing-cta-row"]')
              : (section.querySelector('[data-panel="raised"]') ??
                section.querySelector("dl, ol, ul, details"));
          const ok =
            id === "landing-proof-band"
              ? follows(micro, artifact)
              : follows(micro, heading) && follows(heading, artifact);
          return ok ? null : id;
        })
        .filter(Boolean);
    }, [...ALTERNATING_SECTIONS]);
    expect(orderHits).toEqual([]);
  });

  test("Section_Two di luar Hero dengan deskripsi dan label pratinjau", async ({ page }) => {
    await gotoLanding(page, 1440);
    const insideHero = await page.evaluate(() => {
      const hero = document.querySelector('[data-testid="landing-hero"]');
      const sectionTwo = document.querySelector('[data-testid="landing-section-two"]');
      return Boolean(hero && sectionTwo && hero.contains(sectionTwo));
    });
    expect(insideHero).toBe(false);
    const sectionTwo = page.getByTestId("landing-section-two");
    await expect(sectionTwo).toContainText(SECTION_TWO_COPY.description);
    await expect(sectionTwo.getByText(LANDING_REDESIGN_COPY.previewSlot.label, { exact: true })).toBeVisible();
    await expect(
      sectionTwo.getByTestId("landing-preview-chrome").getByText(MOCKUP_DASHBOARD_DATA.previewBadge, { exact: true })
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Feature_Bento
// ---------------------------------------------------------------------------

const BENTO_DOM_ORDER = ["01", "05", "02", "03", "04", "06", "07", "08"] as const;
type BentoNumber = (typeof BENTO_DOM_ORDER)[number];

/** Tabel grid design (kolom dan baris lg, 1-based). */
const BENTO_GRID: Record<BentoNumber, { col: number; colSpan: number; row: number; rowSpan: number }> = {
  "01": { col: 1, colSpan: 7, row: 1, rowSpan: 2 },
  "02": { col: 8, colSpan: 5, row: 1, rowSpan: 1 },
  "03": { col: 8, colSpan: 5, row: 2, rowSpan: 1 },
  "04": { col: 1, colSpan: 5, row: 3, rowSpan: 1 },
  "05": { col: 6, colSpan: 7, row: 3, rowSpan: 2 },
  "06": { col: 1, colSpan: 5, row: 4, rowSpan: 1 },
  "07": { col: 1, colSpan: 7, row: 5, rowSpan: 1 },
  "08": { col: 8, colSpan: 5, row: 5, rowSpan: 1 },
};

async function bentoGeometry(page: Page) {
  return page.evaluate((numbers) => {
    const grid = document.querySelector<HTMLElement>('[data-testid="landing-feature-bento"]')!;
    const rect = grid.getBoundingClientRect();
    const style = getComputedStyle(grid);
    const borderLeft = Number.parseFloat(style.borderLeftWidth);
    const borderTop = Number.parseFloat(style.borderTopWidth);
    const cards = Object.fromEntries(
      numbers.map((number) => {
        const card = grid.querySelector<HTMLElement>(`[data-testid="landing-feature-bento-card-${number}"]`)!;
        const r = card.getBoundingClientRect();
        return [number, { x: r.x, y: r.y, width: r.width, height: r.height }];
      })
    );
    return {
      outer: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      inner: {
        x: rect.x + borderLeft,
        y: rect.y + borderTop,
        width: grid.clientWidth,
        height: grid.clientHeight,
      },
      rowGap: style.rowGap,
      columnGap: style.columnGap,
      rows: style.gridTemplateRows.split(" ").map((value) => Number.parseFloat(value)),
      cards: cards as Record<string, { x: number; y: number; width: number; height: number }>,
    };
  }, [...BENTO_DOM_ORDER]);
}

test.describe("Feature_Bento", () => {
  test("#fitur di Section_Two, tautan nav Fitur, delapan sel dengan urutan DOM design", async ({ page }) => {
    await gotoLanding(page, 1440);
    const bento = page.locator("#fitur");
    await expect(bento).toHaveAttribute("data-testid", "landing-feature-bento");
    await expect(page.getByTestId("landing-section-two").locator("#fitur")).toHaveCount(1);
    await expect(page.locator("#fitur")).toHaveCount(1);
    await expect(
      page.getByTestId("landing-nav").locator('nav[aria-label="Navigasi utama"] a', { hasText: "Fitur" })
    ).toHaveAttribute("href", "#fitur");
    const ids = await bento.locator(":scope > li").evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-testid"))
    );
    expect(ids).toEqual(BENTO_DOM_ORDER.map((n) => `landing-feature-bento-card-${n}`));
  });

  for (const width of [1440, 1024] as const) {
    test(`di ${width} posisi dan ukuran sel sesuai tabel grid, kartu 01 dan 05 sama tinggi`, async ({ page }) => {
      await gotoLanding(page, width);
      const geo = await bentoGeometry(page);
      expect(geo.rowGap).toBe("1px");
      expect(geo.columnGap).toBe("1px");
      expect(Math.abs(geo.outer.width - (width === 1440 ? 1104 : 976))).toBeLessThanOrEqual(1);
      expect(geo.rows).toHaveLength(5);
      // Empat baris pertama `1fr` sama tinggi.
      for (const row of geo.rows.slice(1, 4)) {
        expect(Math.abs(row - geo.rows[0])).toBeLessThanOrEqual(1);
      }
      const colWidth = (geo.inner.width - 11) / 12;
      const rowTop = (row: number) =>
        geo.inner.y + geo.rows.slice(0, row - 1).reduce((sum, h) => sum + h, 0) + (row - 1);
      for (const number of BENTO_DOM_ORDER) {
        const cell = BENTO_GRID[number];
        const card = geo.cards[number];
        const expected = {
          x: geo.inner.x + (cell.col - 1) * (colWidth + 1),
          width: cell.colSpan * colWidth + (cell.colSpan - 1),
          y: rowTop(cell.row),
          height:
            geo.rows.slice(cell.row - 1, cell.row - 1 + cell.rowSpan).reduce((sum, h) => sum + h, 0) +
            (cell.rowSpan - 1),
        };
        for (const key of ["x", "width", "y", "height"] as const) {
          expect(Math.abs(card[key] - expected[key]), `kartu ${number} ${key} di ${width}`).toBeLessThanOrEqual(1);
        }
      }
      if (width === 1440) {
        expect(Math.abs(geo.cards["01"].width - 642.4)).toBeLessThanOrEqual(1);
        expect(Math.abs(geo.cards["02"].width - 458.6)).toBeLessThanOrEqual(1);
      } else {
        expect(Math.abs(geo.cards["01"].width - 567.8)).toBeLessThanOrEqual(1);
        expect(Math.abs(geo.cards["02"].width - 405.3)).toBeLessThanOrEqual(1);
      }

      const c = geo.cards;
      expect(Math.abs(c["01"].height - c["05"].height)).toBeLessThanOrEqual(1);
      const area = (n: BentoNumber) => c[n].width * c[n].height;
      for (const number of ["02", "03", "04", "06", "07", "08"] as const) {
        expect(area("01")).toBeGreaterThan(area(number));
        expect(area("05")).toBeGreaterThan(area(number));
      }
      // Sel bertetangga berjarak tepat 1 piksel.
      const gapRight = (a: BentoNumber, b: BentoNumber) => c[b].x - (c[a].x + c[a].width);
      const gapBelow = (a: BentoNumber, b: BentoNumber) => c[b].y - (c[a].y + c[a].height);
      const gaps = [
        gapRight("01", "02"),
        gapRight("01", "03"),
        gapBelow("02", "03"),
        gapBelow("01", "04"),
        gapRight("04", "05"),
        gapRight("06", "05"),
        gapBelow("04", "06"),
        gapBelow("06", "07"),
        gapBelow("05", "08"),
        gapRight("07", "08"),
      ];
      for (const gap of gaps) {
        expect(Math.abs(gap - 1)).toBeLessThanOrEqual(0.5);
      }
    });
  }

  test("dua kolom di 768, satu kolom di 390 dan 360 tanpa overflow", async ({ page }) => {
    await gotoLanding(page, 768);
    let geo = await bentoGeometry(page);
    for (const number of ["01", "05"] as const) {
      expect(Math.abs(geo.cards[number].width - geo.inner.width), `kartu ${number} di 768`).toBeLessThanOrEqual(1);
    }
    for (const number of ["02", "03", "04", "06", "07", "08"] as const) {
      expect(Math.abs(geo.cards[number].width - (geo.inner.width - 1) / 2)).toBeLessThanOrEqual(1);
    }
    expect(new Set(BENTO_DOM_ORDER.map((n) => Math.round(geo.cards[n].x))).size).toBe(2);

    for (const width of [390, 360] as const) {
      await gotoLanding(page, width);
      geo = await bentoGeometry(page);
      let previousBottom = -Infinity;
      for (const number of BENTO_DOM_ORDER) {
        const card = geo.cards[number];
        expect(Math.abs(card.x - geo.inner.x), `kartu ${number} di ${width}`).toBeLessThanOrEqual(1);
        expect(Math.abs(card.width - geo.inner.width)).toBeLessThanOrEqual(1);
        expect(card.y).toBeGreaterThan(previousBottom);
        previousBottom = card.y + card.height;
      }
      await expectNoPageOverflow(page);
    }
  });

  test("tabel bersudut: radius kontainer 28 dan 20 piksel, sel siku tanpa border, gelap, tanpa img dan nomor", async ({ page }) => {
    for (const [width, radius] of [
      [1440, "28px"],
      [390, "20px"],
    ] as const) {
      await gotoLanding(page, width);
      const bento = page.getByTestId("landing-feature-bento");
      expect(await computed(bento, "overflow")).toBe("hidden");
      expect(await computed(bento, "border-top-left-radius")).toBe(radius);
      const cells = await bento.locator(":scope > li").evaluateAll((items) =>
        items.map((item) => {
          const style = getComputedStyle(item);
          const h3 = item.querySelector("h3");
          const artifact = item.querySelector("[data-ui-artifact]");
          const number = (item.getAttribute("data-testid") ?? "").slice(-2);
          const leafTexts = [...item.querySelectorAll("*")]
            .filter((el) => el.children.length === 0)
            .map((el) => (el.textContent ?? "").trim());
          return {
            radius: style.borderTopLeftRadius,
            borderWidth: style.borderTopWidth,
            background: style.backgroundColor,
            dataPanel: item.hasAttribute("data-panel") || Boolean(item.querySelector("[data-panel]")),
            images: item.querySelectorAll("img").length,
            titleBeforeArtifact: Boolean(
              h3 && artifact && h3.compareDocumentPosition(artifact) & Node.DOCUMENT_POSITION_FOLLOWING
            ),
            showsNumber: leafTexts.includes(number),
          };
        })
      );
      expect(cells).toHaveLength(8);
      for (const cell of cells) {
        expect(cell).toEqual({
          radius: "0px",
          borderWidth: "0px",
          background: COLOR.dark,
          dataPanel: false,
          images: 0,
          titleBeforeArtifact: true,
          showsNumber: false,
        });
      }
    }
  });

  test("isian dummy: lima pesan di kartu 01 dan lima riwayat di kartu 05", async ({ page }) => {
    await gotoLanding(page, 1440);
    const card01 = page.getByTestId("landing-feature-bento-card-01");
    for (const message of [...BENTO_MOCK_DATA.messages, ...BENTO_MOCK_DATA.channelExtraMessages]) {
      await expect(card01.getByText(message.text, { exact: true })).toBeVisible();
      await expect(card01.getByText(message.time, { exact: true }).first()).toBeVisible();
    }
    const card05 = page.getByTestId("landing-feature-bento-card-05");
    for (const row of [...BENTO_MOCK_DATA.approvalHistoryExtra, ...MOCKUP_DASHBOARD_DATA.activities.slice(0, 2)]) {
      const item = card05.locator("li", { hasText: `${row.action}` }).filter({ hasText: row.timestamp });
      await expect(item.first(), row.id).toBeVisible();
      await expect(item.first()).toContainText(`${row.actor} · ${row.action} · ${row.timestamp}`);
    }
  });

  test("hijau solid di Feature_Bento hanya span Setujui di kartu 05 dalam aria-hidden", async ({ page }) => {
    await gotoLanding(page, 1440);
    const hits = await greenTextElements(page, '[data-testid="landing-feature-bento"]');
    expect(hits).toEqual([
      expect.objectContaining({
        text: "Setujui",
        tag: "span",
        ariaHidden: true,
        inBentoCard: "landing-feature-bento-card-05",
      }),
    ]);
  });

  test("Forbidden_Name hanya di string Hermes_Allowlist, tanpa Hermes di potongan UI, catatan tanpa digit", async ({ page }) => {
    await gotoLanding(page, 1440);
    const result = await page.evaluate(
      ({ pattern, allowlist }) => {
        const regex = new RegExp(pattern, "i");
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const textHits: string[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement;
          if (!parent || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(parent.tagName)) continue;
          if (!regex.test(node.textContent ?? "")) continue;
          const owner = (parent.textContent ?? "").trim();
          if (!allowlist.includes(owner)) textHits.push(owner.slice(0, 120));
        }
        const attrHits = [...document.body.querySelectorAll("[aria-label], [alt], [title]")]
          .flatMap((el) => ["aria-label", "alt", "title"].map((name) => el.getAttribute(name) ?? ""))
          .filter((value) => regex.test(value));
        const artifactHits = [...document.querySelectorAll("[data-ui-artifact]")]
          .map((el) => el.textContent ?? "")
          .filter((text) => /hermes/i.test(text));
        return { textHits, attrHits, artifactHits };
      },
      { pattern: FORBIDDEN_NAME_PATTERN.source, allowlist: [...HERMES_ALLOWLIST] }
    );
    expect(result).toEqual({ textHits: [], attrHits: [], artifactHits: [] });

    await expect(page.getByTestId("landing-feature-bento-card-06").locator("p").first()).toHaveText(
      HERMES_ALLOWLIST[0]
    );
    const note = page.getByTestId("landing-hermes-note");
    await expect(note).toHaveText(HERMES_ALLOWLIST[1]);
    expect(await note.innerText()).not.toMatch(/\d/);
  });
});

// ---------------------------------------------------------------------------
// Preview_Slot
// ---------------------------------------------------------------------------

const PREVIEW_SIZES: ReadonlyArray<{ width: 1440 | 768 | 390; w: number; h: number }> = [
  { width: 1440, w: 1104, h: 690 },
  { width: 768, w: 720, h: 450 },
  { width: 390, w: 358, h: 447.5 },
];

async function expectPreviewSize(page: Page, w: number, h: number, label: string) {
  const box = await boxOf(page.getByTestId("landing-preview-viewport"));
  expect(Math.abs(box.width - w), `lebar Preview_Viewport ${label}`).toBeLessThanOrEqual(1);
  expect(Math.abs(box.height - h), `tinggi Preview_Viewport ${label}`).toBeLessThanOrEqual(1);
}

test.describe("Preview_Slot", () => {
  test("SSR placeholder not-checked tanpa iframe, embed, object, maupun img", async ({ request }) => {
    const res = await request.get(`${baseUrl}/`);
    const dom = new JSDOM(await res.text());
    const slot = dom.window.document.querySelector('[data-testid="landing-preview-slot"]');
    expect(slot).not.toBeNull();
    expect(slot?.getAttribute("data-preview-state")).toBe("placeholder");
    expect(slot?.getAttribute("data-preview-reason")).toBe("not-checked");
    expect(slot?.getAttribute("data-preview-route")).toBe("/app-preview?page=proyek");
    expect(slot?.getAttribute("data-panel")).toBe("raised");
    expect(slot?.querySelectorAll("iframe, embed, object, img").length).toBe(0);
    dom.window.close();
  });

  test("tanpa tiruan: placeholder dengan alasan route belum ada, satu HEAD, tanpa navigasi frame", async ({ page }) => {
    const previewRequests: string[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === PREVIEW_PATH) previewRequests.push(req.method());
    });
    await gotoLanding(page, 1440);
    const slot = page.getByTestId("landing-preview-slot");
    await expect(slot).toHaveAttribute("data-preview-state", "placeholder");
    await expect(slot).toHaveAttribute("data-preview-reason", /^(?:redirect|status-404)$/);
    await page.waitForTimeout(500);
    expect(previewRequests[0]).toBe("HEAD");
    expect(previewRequests.filter((m) => m === "HEAD")).toHaveLength(1);
    expect(previewRequests.length).toBeLessThanOrEqual(2);
    if (previewRequests.length === 2) expect(previewRequests[1]).toBe("GET");
    await expect(slot.locator("iframe")).toHaveCount(0);
    expect(page.frames()).toHaveLength(1);
    await expect(page.getByTestId("landing-preview-placeholder")).toBeVisible();
  });

  test("ukuran Preview_Viewport di tiga viewport sama di placeholder dan live tiruan", async ({ page }) => {
    for (const size of PREVIEW_SIZES) {
      await gotoLanding(page, size.width);
      await expect(page.getByTestId("landing-preview-slot")).toHaveAttribute("data-preview-state", "placeholder");
      await expectPreviewSize(page, size.w, size.h, `placeholder ${size.width}`);
    }
    await mockPreviewRoute(page);
    for (const size of PREVIEW_SIZES) {
      await gotoLanding(page, size.width);
      await page.getByTestId("landing-preview-slot").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("landing-preview-slot")).toHaveAttribute("data-preview-state", "live");
      await expectPreviewSize(page, size.w, size.h, `live ${size.width}`);
    }
  });

  test("tiruan lulus: loading lalu live, atribut iframe, tanpa pergeseran, anak besar tidak mengubah ukuran", async ({ page }) => {
    await mockPreviewRoute(page, { headDelayMs: 1500 });
    await page.setViewportSize(VIEWPORTS[1440]);
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    const slot = page.getByTestId("landing-preview-slot");
    await expect(slot).toHaveAttribute("data-preview-state", "loading");
    await expect(slot).toHaveAttribute("data-preview-reason", "checking");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const before = await boxOf(slot);
    const bentoBefore = await boxOf(page.getByTestId("landing-feature-bento"));

    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute("data-preview-state", "live", { timeout: 20_000 });
    await expect(slot).toHaveAttribute("data-preview-reason", "ok");
    await page.evaluate(() => window.scrollTo(0, 0));

    const after = await boxOf(slot);
    const bentoAfter = await boxOf(page.getByTestId("landing-feature-bento"));
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(after[key] - before[key]), `Preview_Slot ${key}`).toBeLessThanOrEqual(0.5);
    }
    expect(Math.abs(bentoAfter.y - bentoBefore.y)).toBeLessThanOrEqual(0.5);

    const frame = slot.locator("iframe");
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute("src", "/app-preview?page=proyek");
    await expect(frame).toHaveAttribute("title", LANDING_REDESIGN_COPY.previewSlotInteractive.frameTitle);
    await expect(frame).toHaveAttribute("loading", "lazy");
    await expect(frame).toHaveAttribute("referrerpolicy", "same-origin");
    await expect(frame).toHaveAttribute("allow", "microphone 'none'");
    expect(await frame.getAttribute("sandbox")).toBeNull();
    await expect(page.getByTestId("landing-preview-placeholder")).toHaveCount(0);
    await expect(
      page.getByTestId("landing-preview-chrome").getByText(MOCKUP_DASHBOARD_DATA.previewBadge, { exact: true })
    ).toBeVisible();

    const viewport = page.getByTestId("landing-preview-viewport");
    const viewportBefore = await boxOf(viewport);
    await viewport.evaluate((el) => {
      const child = document.createElement("div");
      child.setAttribute("data-test-big-child", "");
      child.style.width = "3000px";
      child.style.height = "3000px";
      el.appendChild(child);
    });
    const viewportAfter = await boxOf(viewport);
    expect(Math.abs(viewportAfter.width - viewportBefore.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(viewportAfter.height - viewportBefore.height)).toBeLessThanOrEqual(0.5);
    const slotAfterChild = await boxOf(slot);
    expect(Math.abs(slotAfterChild.height - after.height)).toBeLessThanOrEqual(0.5);
  });

  const FAILING_MOCKS: ReadonlyArray<{ name: string; mock: PreviewMock; reason: string }> = [
    { name: "X-Frame-Options DENY", mock: { headers: { "x-frame-options": "DENY" } }, reason: "x-frame-options" },
    {
      name: "frame-ancestors 'none'",
      mock: { headers: { "content-security-policy": "frame-ancestors 'none'" } },
      reason: "frame-ancestors",
    },
    { name: "redirect 307 ke /login", mock: { status: 307, headers: { location: "/login" } }, reason: "redirect" },
    { name: "404", mock: { status: 404, headers: {} }, reason: "status-404" },
  ];
  for (const { name, mock, reason } of FAILING_MOCKS) {
    test(`tiruan ${name} tetap placeholder dengan alasan ${reason}`, async ({ page }) => {
      await mockPreviewRoute(page, mock);
      await gotoLanding(page, 1440);
      const slot = page.getByTestId("landing-preview-slot");
      await expect(slot).toHaveAttribute("data-preview-reason", reason);
      await expect(slot).toHaveAttribute("data-preview-state", "placeholder");
      await expect(slot.locator("iframe")).toHaveCount(0);
      await expect(page.getByTestId("landing-preview-placeholder")).toBeVisible();
    });
  }

  test("Buka interaktif di 390 menutup iframe sampai diketuk, tidak ada di 1440", async ({ page }) => {
    await mockPreviewRoute(page);
    await gotoLanding(page, 390);
    const slot = page.getByTestId("landing-preview-slot");
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute("data-preview-state", "live");
    const activate = page.getByTestId("landing-preview-activate");
    await expect(activate).toBeVisible();
    await expect(activate).toHaveText(LANDING_REDESIGN_COPY.previewSlotInteractive.activateLabel);
    const frame = slot.locator("iframe");
    expect(await computed(frame, "pointer-events")).toBe("none");
    const activateBox = await boxOf(activate);
    const frameBox = await boxOf(frame);
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(activateBox[key] - frameBox[key])).toBeLessThanOrEqual(1);
    }
    await activate.click();
    await expect(activate).toHaveCount(0);
    expect(await computed(frame, "pointer-events")).toBe("auto");

    await gotoLanding(page, 1440);
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute("data-preview-state", "live");
    await expect(page.getByTestId("landing-preview-activate")).toBeHidden();
  });
});

// ---------------------------------------------------------------------------
// Proof_Band
// ---------------------------------------------------------------------------

async function proofBandLayout(page: Page) {
  return page.getByTestId("landing-proof-band").evaluate((band) =>
    [...band.querySelectorAll<HTMLElement>('[data-testid="landing-proof-band-item"]')].map((item) => {
      const rect = item.getBoundingClientRect();
      const dd = item.querySelector("dd")!;
      const range = document.createRange();
      range.selectNodeContents(dd);
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        value: (dd.textContent ?? "").trim(),
        lines,
        ddOverflow: dd.scrollWidth - dd.clientWidth,
      };
    })
  );
}

test.describe("Proof_Band", () => {
  test("empat kolom mulai 1024, dua kolom di 768 dan 390, angka satu baris mulai 640", async ({ page }) => {
    for (const width of [1440, 1280, 1024, 768, 640, 390, 360] as const) {
      await gotoLanding(page, width);
      const items = await proofBandLayout(page);
      expect(items.map((item) => item.value)).toEqual(
        LANDING_REDESIGN_COPY.proofBand.items.map((item) => item.value)
      );
      const columns = new Set(items.map((item) => item.x)).size;
      const rows = new Set(items.map((item) => item.y)).size;
      if (width >= 1024) {
        expect([columns, rows], `kolom dan baris di ${width}`).toEqual([4, 1]);
      } else if (width === 768 || width === 390) {
        expect([columns, rows], `kolom dan baris di ${width}`).toEqual([2, 2]);
      }
      if (width >= 640) {
        for (const item of items) {
          expect(item.lines, `${item.value} satu baris di ${width}`).toBe(1);
          expect(item.ddOverflow, `${item.value} meluber di ${width}`).toBeLessThanOrEqual(0);
        }
      } else {
        const wita = items.find((item) => item.value === "21.00 WITA");
        expect(wita?.lines ?? 99).toBeLessThanOrEqual(2);
      }
      await expectNoPageOverflow(page);
    }
  });
});

// ---------------------------------------------------------------------------
// Section isi: Comparison, Cara Kerja, FAQ, Prinsip, Harga, Closing_CTA, footer
// ---------------------------------------------------------------------------

test.describe("Section isi", () => {
  test("Comparison_Section: dua judul, butir sama banyak, kolom kanan Raised_Panel, penanda aria-hidden", async ({ page }) => {
    const { without, with: withMuseOs } = LANDING_REDESIGN_COPY.comparison;
    for (const width of [1440, 390] as const) {
      await gotoLanding(page, width);
      const left = page.getByTestId("landing-comparison-without");
      const right = page.getByTestId("landing-comparison-with");
      await expect(left.locator("h3")).toHaveText(without.title);
      await expect(right.locator("h3")).toHaveText(withMuseOs.title);
      await expect(left.locator("li")).toHaveCount(without.items.length);
      await expect(right.locator("li")).toHaveCount(without.items.length);
      await expect(right).toHaveAttribute("data-panel", "raised");
      await expect(left).not.toHaveAttribute("data-panel", /.*/);
      const markers = await page
        .getByTestId("landing-comparison")
        .locator("li svg")
        .evaluateAll((svgs) => svgs.map((svg) => svg.getAttribute("aria-hidden")));
      expect(markers).toHaveLength(without.items.length * 2);
      expect(new Set(markers)).toEqual(new Set(["true"]));
      if (width === 390) {
        const leftBox = await boxOf(left);
        const rightBox = await boxOf(right);
        expect(leftBox.y + leftBox.height).toBeLessThanOrEqual(rightBox.y);
      }
    }
  });

  test("Cara Kerja ol 01 sampai 04 dan FAQ details bisa dibuka dan ditutup", async ({ page }) => {
    await gotoLanding(page, 1440);
    const steps = page.getByTestId("landing-how").locator("ol > li");
    await expect(steps).toHaveCount(4);
    for (const [index, number] of ["01", "02", "03", "04"].entries()) {
      await expect(steps.nth(index)).toHaveAttribute("data-testid", `landing-how-step-${number}`);
      await expect(steps.nth(index)).toContainText(number);
    }

    const items = page.getByTestId("landing-faq-item");
    await expect(items).toHaveCount(LANDING_CONTENT.faq.items.length);
    const first = items.first();
    await expect(first).not.toHaveAttribute("open", /.*/);
    await first.locator("summary").click();
    await expect(first).toHaveAttribute("open", "");
    await expect(first.getByText(LANDING_CONTENT.faq.items[0].answer)).toBeVisible();
    await first.locator("summary").click();
    await expect(first).not.toHaveAttribute("open", /.*/);
  });

  test("Prinsip di Keamanan di luar Raised_Panel dan di FAQ sebelum kartu kontak", async ({ page }) => {
    await gotoLanding(page, 1440);
    const { items } = LANDING_CONTENT.principles;
    const security = page.getByTestId("landing-security-principles");
    await expect(security.locator("dt")).toHaveText([items[0].title, items[1].title]);
    const insideRaised = await security.evaluate((el) => Boolean(el.closest('[data-panel="raised"]')));
    expect(insideRaised).toBe(false);

    const faqPrinciple = page.getByTestId("landing-faq-principle");
    await expect(faqPrinciple.locator("h3")).toHaveText(items[2].title);
    const beforeContact = await faqPrinciple.evaluate((el) => {
      const contact = document.querySelector('[data-testid="landing-faq-contact"]');
      return Boolean(contact && el.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(beforeContact).toBe(true);
  });

  test("Harga: luas Starter > Pro > Calm, urutan 390, tanpa Beli Langsung", async ({ page }) => {
    const card = (page: Page, id: string) => page.getByTestId(`landing-pricing-card-${id}`);
    await gotoLanding(page, 1440);
    const area = async (id: string) => {
      const box = await boxOf(card(page, id));
      return box.width * box.height;
    };
    const starter = await area("starter-pack");
    const pro = await area("versi-pro");
    expect(starter).toBeGreaterThan(pro);
    for (const id of ["mandiri", "dibantu-pasang"]) {
      expect(pro).toBeGreaterThan(await area(id));
    }
    await expect(page.getByTestId("landing-pricing")).not.toContainText("Beli Langsung");
    await expect(page.locator('[data-testid^="landing-pricing-direct-buy-"]')).toHaveCount(0);

    await gotoLanding(page, 390);
    const ys: number[] = [];
    for (const id of ["starter-pack", "versi-pro", "mandiri", "dibantu-pasang"]) {
      ys.push((await boxOf(card(page, id))).y);
    }
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  test("Closing_CTA: panel, copy Draft G, dua CTA, kontak, tiga Status_Pill tanpa beririsan", async ({ page }) => {
    const { closing } = LANDING_REDESIGN_COPY;
    for (const width of [1440, 390] as const) {
      await gotoLanding(page, width);
      const section = page.getByTestId("landing-closing");
      await expect(section.locator('[data-panel="raised"]')).toHaveCount(1);
      await expect(section.locator("p:has(> [data-micro-number])")).toHaveText(`10 / ${closing.label}`);
      await expect(section.locator("h2")).toHaveText(`${closing.headline.lead} ${closing.headline.trail}`);
      await expect(section).toContainText(closing.description);
      await expect(page.getByTestId("landing-closing-cta")).toHaveText(HERO_COPY.primaryCtaLabel);
      await expect(page.getByTestId("landing-closing-pro-cta")).toHaveText(
        LANDING_CONTENT.pricing.plans.find((plan) => plan.id === "versi-pro")!.ctaLabel
      );
      const contact = page.getByTestId("landing-closing-contact");
      await expect(contact.locator('a[href="mailto:ask@pahamai.com"]')).toBeVisible();
      const pills = page.getByTestId("landing-status-pills").locator("li");
      await expect(pills).toHaveText(CLOSING_STATUS_PILLS.map((pill) => pill.text));
      await expect(section.getByText(MOCKUP_DASHBOARD_DATA.previewBadge, { exact: true })).toBeVisible();

      const pillBoxes: Box[] = [];
      for (let index = 0; index < CLOSING_STATUS_PILLS.length; index += 1) {
        pillBoxes.push(await boxOf(pills.nth(index)));
      }
      const contactBox = await boxOf(contact);
      if (width === 1440) {
        const blockers = [
          await boxOf(section.locator("h2")),
          await boxOf(page.getByTestId("landing-closing-cta-row")),
          contactBox,
        ];
        for (const pillBox of pillBoxes) {
          for (const blocker of blockers) {
            expect(intersects(pillBox, blocker)).toBe(false);
          }
        }
      } else {
        for (const pillBox of pillBoxes) {
          expect(pillBox.y).toBeGreaterThanOrEqual(contactBox.y + contactBox.height);
        }
      }
    }
  });

  test("lockup footer memakai MuseOSLockup varian adaptive lama", async ({ page }) => {
    await gotoLanding(page, 1440);
    const footer = page.getByTestId("landing-footer");
    const lockup = footer.locator("span.inline-flex.items-center.gap-2\\.5").first();
    await expect(lockup.locator("svg")).toHaveCount(1);
    const wordmark = lockup.locator("> span", { hasText: /^MuseOS$/ });
    await expect(wordmark).toHaveClass(/dark:text-\[#F7F5F0\]/);
    await expect(lockup).toContainText("by Pahamai");
  });
});

// ---------------------------------------------------------------------------
// Copy rilis dan warna CTA
// ---------------------------------------------------------------------------

test.describe("Copy rilis dan CTA", () => {
  test("teks tampil, label aksesibilitas, dan isi dialog tanpa minta akses dan Launch_Wait_Word", async ({ page }) => {
    await gotoLanding(page, 1440);
    const scan = (source: { text: string; labels: string[] }) =>
      [source.text, ...source.labels].filter(
        (value) => MINTA_AKSES_PATTERN.test(value) || LAUNCH_WAIT_PATTERN.test(value)
      );
    const pageText = await visibleTextAndLabels(page.locator("body"));
    expect(pageText.text.length).toBeGreaterThan(1000);
    expect(scan(pageText)).toEqual([]);

    await page.getByTestId("landing-hero-secondary-cta").click();
    const dialog = page.getByTestId("landing-signup-popup");
    await expect(dialog).toHaveAttribute("open", "");
    await expect(page.getByTestId("landing-signup-form")).toBeVisible();
    const dialogText = await visibleTextAndLabels(dialog);
    expect(dialogText.text).toContain("Kirim");
    expect(scan(dialogText)).toEqual([]);
  });

  test("CTA Download nav, Hero, Closing_CTA, dan Mandiri ke repo di tab baru tanpa membuka dialog", async ({ page }) => {
    await stubRepoLink(page);
    await gotoLanding(page, 1440);
    const dialog = page.getByTestId("landing-signup-popup");
    const ctas = [
      page.getByTestId("landing-nav").getByRole("link", { name: NAV_CTA_LABEL, exact: true }),
      page.getByTestId("landing-hero-primary-cta"),
      page.getByTestId("landing-closing-cta"),
      page.getByTestId("landing-pricing-download-mandiri"),
    ];
    for (const cta of ctas) {
      await expect(cta).toHaveAttribute("href", REPO_URL);
      await expect(cta).toHaveAttribute("target", "_blank");
      await expect(cta).toHaveAttribute("rel", "noopener noreferrer");
      await cta.scrollIntoViewIfNeeded();
      const [popup] = await Promise.all([page.context().waitForEvent("page"), cta.click()]);
      expect(popup.url()).toContain("github.com/dear-aseif/MuseOS");
      await popup.close();
      await expect(dialog).not.toHaveAttribute("open", /.*/);
      expect(await page.evaluate(() => window.location.hash)).toBe("");
    }
  });

  test("latar hijau hanya Beli Starter Pack, tombol kirim, dan Setujui; Download putih; tester Pro dan Jasa Pasang bergaris", async ({ page }) => {
    await gotoLanding(page, 1440);
    const closedHits = await greenTextElements(page);
    expect(closedHits.map((hit) => hit.text).sort()).toEqual(["Beli Starter Pack", "Setujui"]);
    for (const hit of closedHits) expect(hit.color, hit.text).toBe(COLOR.dark);

    const white = [
      page.getByTestId("landing-nav").getByRole("link", { name: NAV_CTA_LABEL, exact: true }),
      page.getByTestId("landing-hero-primary-cta"),
      page.getByTestId("landing-closing-cta"),
      page.getByTestId("landing-pricing-download-mandiri"),
    ];
    for (const cta of white) {
      expect(await computed(cta, "background-color")).toBe(COLOR.white);
    }
    const outline = [
      page.getByTestId("landing-hero-secondary-cta"),
      page.getByTestId("landing-closing-pro-cta"),
      page.getByTestId("landing-pricing-cta-kabari_versi_pro"),
      page.getByTestId("landing-pricing-cta-dibantu_pasang"),
    ];
    for (const cta of outline) {
      expect(await computed(cta, "background-color")).toBe(COLOR.transparent);
      expect(await computed(cta, "border-top-width")).toBe("1px");
      expect(await computed(cta, "border-top-color")).not.toBe(COLOR.transparent);
    }

    await page.getByTestId("landing-pricing-cta-starter_pack").click();
    const submit = page.getByTestId("landing-signup-submit");
    await expect(submit).toBeVisible();
    await page.mouse.move(0, 0);
    const openHits = await greenTextElements(page);
    expect(openHits.map((hit) => hit.text).sort()).toEqual(
      ["Beli Starter Pack", "Setujui", (await submit.innerText()).trim()].sort()
    );
    for (const hit of openHits) expect(hit.color, hit.text).toBe(COLOR.dark);
  });

  test("cincin fokus CTA sama dengan token", async ({ page }) => {
    await gotoLanding(page, 1440);
    const GREEN_RING = [22, 163, 74, 255];
    const WHITE_80 = [255, 255, 255, 204];
    const WHITE_60 = [255, 255, 255, 153];
    const cases: ReadonlyArray<{ name: string; locator: Locator; rgba: number[] }> = [
      { name: "Beli Starter Pack", locator: page.getByTestId("landing-pricing-cta-starter_pack"), rgba: GREEN_RING },
      { name: "CTA Pro_Card", locator: page.getByTestId("landing-pricing-cta-kabari_versi_pro"), rgba: WHITE_60 },
      { name: "Download Mandiri", locator: page.getByTestId("landing-pricing-download-mandiri"), rgba: WHITE_80 },
      { name: "Jasa Pasang", locator: page.getByTestId("landing-pricing-cta-dibantu_pasang"), rgba: WHITE_60 },
      { name: "Download Closing_CTA", locator: page.getByTestId("landing-closing-cta"), rgba: WHITE_80 },
      { name: "Pro Closing_CTA", locator: page.getByTestId("landing-closing-pro-cta"), rgba: WHITE_60 },
      { name: "CTA utama Hero", locator: page.getByTestId("landing-hero-primary-cta"), rgba: WHITE_80 },
      { name: "CTA sekunder Hero", locator: page.getByTestId("landing-hero-secondary-cta"), rgba: WHITE_80 },
      {
        name: "CTA nav",
        locator: page.getByTestId("landing-nav").getByRole("link", { name: NAV_CTA_LABEL, exact: true }),
        rgba: WHITE_80,
      },
    ];
    // Satu tekan Tab supaya fokus skrip berikutnya dihitung fokus papan ketik.
    await page.keyboard.press("Tab");
    for (const item of cases) {
      const ring = await focusRingColor(item.locator);
      expect(ring.focusVisible, `${item.name} :focus-visible`).toBe(true);
      expect(ring.rgba, `${item.name} box-shadow ${ring.shadow}`).not.toBeNull();
      ring.rgba!.forEach((channel, index) => {
        expect(Math.abs(channel - item.rgba[index]), `${item.name} kanal ${index}: ${ring.shadow}`).toBeLessThanOrEqual(2);
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Signup_Popup (task 14.2)
// ---------------------------------------------------------------------------

type PopupInterest = (typeof LANDING_CONTENT.signupForm.interestOptions)[number]["value"];

/** Kunci payload Signup_Form di 4152e43 (sebelum redesign), Requirement 12.1. */
const LEGACY_PAYLOAD_KEYS = [
  "name",
  "whatsapp",
  "agent_count",
  "main_problem",
  "interest",
  "consent",
  "website",
  "turnstile_token",
] as const;
const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
/** Teks persetujuan Requirement 12.4 (ACC Owner, checkpoint task 19). */
const CONSENT_SENTENCE =
  "Saya setuju data ini dipakai pemilik MuseOS untuk menghubungi saya soal jalur yang saya pilih dan penawaran terkait MuseOS.";
const SIGNUP_API_PATH = "/api/landing-signups";

/** Pembuka jalur popup dan minat yang harus terpilih (design, tabel uji popup). */
const POPUP_OPENERS: ReadonlyArray<{ name: string; testId: string; interest: PopupInterest; label?: string }> = [
  { name: "CTA sekunder Hero", testId: "landing-hero-secondary-cta", interest: "kabari_versi_pro" },
  {
    name: "Beli Starter Pack",
    testId: "landing-pricing-cta-starter_pack",
    interest: "starter_pack",
    label: "Beli Starter Pack",
  },
  { name: "CTA Pro_Card", testId: "landing-pricing-cta-kabari_versi_pro", interest: "kabari_versi_pro" },
  { name: "CTA Pro Closing_CTA", testId: "landing-closing-pro-cta", interest: "kabari_versi_pro" },
  {
    name: "Saya mau jasa pasang",
    testId: "landing-pricing-cta-dibantu_pasang",
    interest: "dibantu_pasang",
    label: "Saya mau jasa pasang",
  },
];

const signupDialog = (page: Page) => page.getByTestId("landing-signup-popup");

async function expectPopupOpen(page: Page, interest: PopupInterest, label: string) {
  const dialog = signupDialog(page);
  await expect(dialog, label).toHaveAttribute("open", "");
  expect(await dialog.evaluate((el) => el.matches(":modal")), `${label} :modal`).toBe(true);
  await expect(dialog.locator('input[name="interest"]')).toHaveCount(3);
  await expect(dialog.getByTestId(`landing-signup-interest-${interest}`), `${label} minat`).toBeChecked();
  await expect(dialog.locator("#landing-signup-popup-title"), `${label} fokus judul`).toBeFocused();
  expect(await page.evaluate(() => window.location.hash), `${label} hash`).toBe("#daftar");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
}

async function expectPopupClosed(page: Page, label: string) {
  await expect(signupDialog(page), label).not.toHaveAttribute("open", /.*/);
  expect(await page.evaluate(() => window.location.hash), `${label} hash`).toBe("");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe("hidden");
}

async function fillValidSignup(dialog: Locator) {
  await dialog.getByTestId("landing-signup-name").fill("Budi");
  await dialog.getByTestId("landing-signup-whatsapp").fill("081234567890");
  await dialog.getByTestId("landing-signup-agents").fill("6");
  await dialog.getByTestId("landing-signup-problem").fill("Agent susah dikoordinasi.");
  await dialog.getByTestId("landing-signup-consent").check();
}

/** Tiruan API signup yang selalu sukses; mengembalikan daftar body JSON yang dikirim. */
async function mockSignupApi(page: Page) {
  const payloads: Record<string, unknown>[] = [];
  await page.route(
    (url) => url.pathname === SIGNUP_API_PATH,
    async (route) => {
      payloads.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
  );
  return payloads;
}

test.describe("Signup_Popup buka", () => {
  test("tiap pembuka jalur membuka dialog modal dengan minat yang benar, berurutan sesudah ditutup", async ({ page }) => {
    await gotoLanding(page, 1440);
    await expectPopupClosed(page, "awal");
    for (const opener of POPUP_OPENERS) {
      const cta = page.getByTestId(opener.testId);
      if (opener.label) await expect(cta).toHaveText(opener.label);
      await cta.scrollIntoViewIfNeeded();
      await cta.click();
      await expectPopupOpen(page, opener.interest, opener.name);
      await signupDialog(page).getByTestId("landing-signup-popup-close").click();
      await expectPopupClosed(page, opener.name);
    }
  });

  test("/#daftar saat dimuat dan perubahan hash membuka popup dengan starter_pack", async ({ page }) => {
    await gotoLanding(page, 1440, "#daftar");
    await expectPopupOpen(page, "starter_pack", "/#daftar");

    await gotoLanding(page, 1440);
    await expectPopupClosed(page, "sebelum ubah hash");
    await page.evaluate(() => {
      window.location.hash = "daftar";
    });
    await expectPopupOpen(page, "starter_pack", "ubah hash");
  });
});

test.describe("Signup_Popup tutup", () => {
  const CLOSE_METHODS: ReadonlyArray<{ name: string; close: (page: Page) => Promise<unknown> }> = [
    { name: "X", close: (page) => signupDialog(page).getByTestId("landing-signup-popup-close").click() },
    { name: "Escape", close: (page) => page.keyboard.press("Escape") },
    // Di 1440 panel selebar 1080 piksel di tengah, jadi (12, 12) ada di backdrop.
    { name: "backdrop", close: (page) => page.mouse.click(12, 12) },
    { name: "goBack", close: (page) => page.goBack() },
  ];

  test("X, Escape, backdrop, dan goBack: hash hilang, scrollY tetap, fokus kembali ke opener", async ({ page }) => {
    await gotoLanding(page, 1440);
    const opener = page.getByTestId("landing-pricing-cta-kabari_versi_pro");
    await opener.scrollIntoViewIfNeeded();
    for (const method of CLOSE_METHODS) {
      const scrollBefore = await page.evaluate(() => window.scrollY);
      expect(scrollBefore, "opener di tengah halaman").toBeGreaterThan(0);
      await opener.click();
      await expectPopupOpen(page, "kabari_versi_pro", method.name);
      await method.close(page);
      await expectPopupClosed(page, method.name);
      await expect(opener, `${method.name} fokus kembali`).toBeFocused();
      const scrollAfter = await page.evaluate(() => window.scrollY);
      expect(Math.abs(scrollAfter - scrollBefore), `${method.name} scrollY`).toBeLessThanOrEqual(1);
    }
  });

  test("Tab dan Shift+Tab 30 kali tetap di dalam dialog", async ({ page }) => {
    await gotoLanding(page, 1440);
    await page.getByTestId("landing-hero-secondary-cta").click();
    await expectPopupOpen(page, "kabari_versi_pro", "fokus");
    const activeInsideDialog = () =>
      page.evaluate(() => {
        const dialog = document.querySelector('[data-testid="landing-signup-popup"]');
        const active = document.activeElement;
        return {
          inside: Boolean(dialog && active && active !== dialog && dialog.contains(active)),
          id: active ? `${active.tagName}#${active.id}[${active.getAttribute("data-testid") ?? ""}]` : "",
        };
      });
    for (const key of ["Tab", "Shift+Tab"] as const) {
      const visited = new Set<string>();
      for (let index = 0; index < 30; index += 1) {
        await page.keyboard.press(key);
        const state = await activeInsideDialog();
        expect(state.inside, `${key} ke-${index + 1} di ${state.id}`).toBe(true);
        visited.add(state.id);
      }
      expect(visited.size, `${key} berpindah antar elemen`).toBeGreaterThan(5);
    }
  });

});

test.describe("Signup_Popup tata letak", () => {
  const FIELD_IDS = [
    "landing-signup-name",
    "landing-signup-whatsapp",
    "landing-signup-agents",
    "landing-signup-problem",
  ] as const;

  async function expectLabelsAboveFields(dialog: Locator, width: number) {
    for (const id of FIELD_IDS) {
      const label = await boxOf(dialog.locator(`label[for="${id}"]`));
      const field = await boxOf(dialog.locator(`#${id}`));
      expect(label.y + label.height, `label ${id} di atas field di ${width}`).toBeLessThanOrEqual(field.y + 0.5);
      expect(Math.abs(label.x - field.x), `label ${id} rata kiri di ${width}`).toBeLessThanOrEqual(1);
    }
  }

  test("di 1440 dua kolom, isi Offer_Column, header, nama aksesibel, kirim di kanan bawah", async ({ page }) => {
    await gotoLanding(page, 1440);
    await page.getByTestId("landing-hero-secondary-cta").click();
    const dialog = signupDialog(page);
    await expectPopupOpen(page, "kabari_versi_pro", "tata letak 1440");

    const offer = dialog.getByTestId("landing-signup-offer");
    const formColumn = dialog.getByTestId("landing-signup-form-column");
    const offerBox = await boxOf(offer);
    const formColumnBox = await boxOf(formColumn);
    expect(offerBox.x + offerBox.width).toBeLessThanOrEqual(formColumnBox.x + 0.5);
    expect(Math.abs(offerBox.y - formColumnBox.y)).toBeLessThanOrEqual(1);

    for (const name of ["Starter Pack", "Versi Pro", "Jasa Pasang"]) {
      await expect(offer.getByText(name, { exact: true })).toBeVisible();
    }
    await expect(offer.locator('a[href="mailto:ask@pahamai.com"]')).toBeVisible();
    await expect(dialog.getByTestId("landing-signup-popup-reset")).toBeVisible();
    await expect(dialog.getByRole("button", { name: LANDING_CONTENT.signupPopup.closeLabel, exact: true })).toHaveAttribute(
      "data-testid",
      "landing-signup-popup-close"
    );
    await expect(dialog).toHaveAttribute("aria-labelledby", "landing-signup-popup-title");
    await expect(page.getByRole("dialog", { name: LANDING_CONTENT.signupForm.heading })).toHaveCount(1);
    await expect(dialog.locator('input[name="interest"]')).toHaveCount(3);

    await expectLabelsAboveFields(dialog, 1440);
    const form = dialog.getByTestId("landing-signup-form");
    const formBox = await boxOf(form);
    const submit = dialog.getByTestId("landing-signup-submit");
    const submitBox = await boxOf(submit);
    expect(Math.abs(submitBox.x + submitBox.width - (formBox.x + formBox.width)), "kirim rata kanan").toBeLessThanOrEqual(1);
    expect(submitBox.x, "kirim di separuh kanan").toBeGreaterThan(formBox.x + formBox.width / 2);
    for (const id of [...FIELD_IDS, "landing-signup-consent"]) {
      const field = await boxOf(dialog.getByTestId(id));
      expect(submitBox.y, `kirim di bawah ${id}`).toBeGreaterThanOrEqual(field.y + field.height);
    }
  });

  test("di 390 selebar dan setinggi viewport, Offer_Column di atas Form_Column, header sticky, tanpa overflow", async ({ page }) => {
    await gotoLanding(page, 390);
    await page.getByTestId("landing-hero-secondary-cta").click();
    const dialog = signupDialog(page);
    await expectPopupOpen(page, "kabari_versi_pro", "tata letak 390");

    const dialogBox = await boxOf(dialog);
    expect(Math.abs(dialogBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(dialogBox.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(dialogBox.width - VIEWPORTS[390].width)).toBeLessThanOrEqual(1);
    expect(Math.abs(dialogBox.height - VIEWPORTS[390].height)).toBeLessThanOrEqual(1);

    const offerBox = await boxOf(dialog.getByTestId("landing-signup-offer"));
    const formColumnBox = await boxOf(dialog.getByTestId("landing-signup-form-column"));
    expect(offerBox.y + offerBox.height).toBeLessThanOrEqual(formColumnBox.y + 0.5);
    await expectLabelsAboveFields(dialog, 390);

    const header = dialog.locator("header");
    const scroller = dialog.locator(":scope > div").first();
    const metrics = await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return { scrollTop: el.scrollTop, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(metrics.scrollTop, "kolom popup bergulir").toBeGreaterThan(0);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    await expect(header).toBeInViewport();
    const headerBox = await boxOf(header);
    expect(Math.abs(headerBox.y), "header tetap di atas").toBeLessThanOrEqual(1);
    await expect(dialog.getByTestId("landing-signup-popup-close")).toBeInViewport();

    const widths = await page.evaluate(() => ({
      dialog: document.querySelector<HTMLElement>('[data-testid="landing-signup-popup"]')!.scrollWidth,
      page: document.documentElement.scrollWidth,
    }));
    expect(widths.dialog).toBeLessThanOrEqual(390);
    expect(widths.page).toBeLessThanOrEqual(390);
  });

  test("tanpa form tertanam, #daftar, maupun name=daftar di luar dialog", async ({ page }) => {
    const outsideDialog = () =>
      page.evaluate(() => {
        const dialog = document.querySelector('[data-testid="landing-signup-popup"]');
        const outside = (selector: string) =>
          [...document.querySelectorAll(selector)].filter((el) => !dialog?.contains(el)).length;
        return {
          forms: outside("form"),
          daftarId: outside('[id="daftar"]'),
          daftarName: outside('[name="daftar"]'),
          nameField: outside('[data-testid="landing-signup-name"]'),
        };
      });
    const none = { forms: 0, daftarId: 0, daftarName: 0, nameField: 0 };

    await gotoLanding(page, 1440);
    expect(await outsideDialog()).toEqual(none);

    await page.getByTestId("landing-hero-secondary-cta").click();
    await expect(signupDialog(page)).toHaveAttribute("open", "");
    await expect(page.locator("form")).toHaveCount(1);
    await expect(signupDialog(page).locator("form")).toHaveCount(1);
    await signupDialog(page).getByTestId("landing-signup-popup-close").click();
    await expectPopupClosed(page, "sesudah tutup");
    expect(await outsideDialog()).toEqual(none);
  });
});

/**
 * Kiriman form butuh token Turnstile: server utama tidak punya env site key, jadi
 * `readRuntimeEnvValue` jatuh ke `vars` `wrangler.jsonc` (site key produksi) yang tidak
 * mengeluarkan token di 127.0.0.1. Uji kiriman memakai server kedua dengan site key
 * uji Cloudflare yang selalu lulus, dan API signup di-mock.
 */
test.describe("Signup_Popup kiriman dengan site key uji Turnstile", () => {
  let turnstileProc: ChildProcess | null = null;
  let turnstileUrl = "";

  test.beforeAll(async () => {
    const server = await startNextServer(TURNSTILE_TEST_SITE_KEY);
    turnstileProc = server.proc;
    turnstileUrl = server.url;
  });

  test.afterAll(async () => {
    stopNextServer(turnstileProc);
  });

  const turnstileToken = (dialog: Locator) =>
    dialog.locator('[data-testid="landing-signup-turnstile"] input[name="cf-turnstile-response"]');

  test("Reset mengosongkan field dan mengembalikan form sesudah sukses (API di-mock)", async ({ page }) => {
    const payloads = await mockSignupApi(page);
    await gotoLanding(page, 1440, "", turnstileUrl);
    await page.getByTestId("landing-pricing-cta-starter_pack").click();
    const dialog = signupDialog(page);
    await expectPopupOpen(page, "starter_pack", "reset");
    const reset = dialog.getByTestId("landing-signup-popup-reset");
    await expect(reset).toHaveText(LANDING_CONTENT.signupPopup.resetLabel);

    const expectEmpty = async () => {
      await expect(dialog.getByTestId("landing-signup-name")).toHaveValue("");
      await expect(dialog.getByTestId("landing-signup-whatsapp")).toHaveValue("");
      await expect(dialog.getByTestId("landing-signup-agents")).toHaveValue("4");
      await expect(dialog.getByTestId("landing-signup-problem")).toHaveValue("");
      await expect(dialog.getByTestId("landing-signup-consent")).not.toBeChecked();
    };

    await fillValidSignup(dialog);
    await reset.click();
    await expectEmpty();

    await fillValidSignup(dialog);
    await expect(turnstileToken(dialog)).toHaveValue(/.+/, { timeout: 30_000 });
    await dialog.getByTestId("landing-signup-submit").click();
    await expect(dialog.getByTestId("landing-signup-success")).toBeVisible();
    await expect(dialog.getByTestId("landing-signup-form")).toHaveCount(0);
    expect(payloads).toHaveLength(1);

    await reset.click();
    await expect(dialog.getByTestId("landing-signup-success")).toHaveCount(0);
    await expect(dialog.getByTestId("landing-signup-form")).toBeVisible();
    await expectEmpty();
    await expect(dialog.getByTestId("landing-signup-interest-starter_pack")).toBeChecked();
  });

  test("payload berkunci sama dengan payload lama, Turnstile uji di Form_Column, token terkirim", async ({ page }) => {
    const payloads = await mockSignupApi(page);
    await gotoLanding(page, 1440, "", turnstileUrl);
    await page.getByTestId("landing-hero-secondary-cta").click();
    const dialog = signupDialog(page);
    await expectPopupOpen(page, "kabari_versi_pro", "Turnstile");
    await expect(dialog.locator('label:has([data-testid="landing-signup-consent"])')).toContainText(CONSENT_SENTENCE);

    const formColumn = dialog.getByTestId("landing-signup-form-column");
    await expect(formColumn.getByTestId("landing-signup-turnstile")).toBeVisible();
    const findTurnstileFrame = () =>
      page.frames().find((frame) => frame.url().startsWith("https://challenges.cloudflare.com/"));
    await expect.poll(() => Boolean(findTurnstileFrame()), { timeout: 30_000 }).toBe(true);
    const frameElement = await findTurnstileFrame()!.frameElement();
    const columnHandle = await formColumn.elementHandle();
    const insideColumn = await frameElement.evaluate((el, column) => {
      let node: Node | null = el;
      while (node) {
        if (node === column) return true;
        node = node instanceof ShadowRoot ? node.host : node.parentNode;
      }
      return false;
    }, columnHandle);
    expect(insideColumn, "iframe Turnstile di Form_Column").toBe(true);
    await expect(turnstileToken(dialog)).toHaveValue(/.+/, { timeout: 30_000 });

    await fillValidSignup(dialog);
    await dialog.getByTestId("landing-signup-submit").click();
    await expect(dialog.getByTestId("landing-signup-success")).toBeVisible();
    expect(payloads).toHaveLength(1);
    const payload = payloads[0];
    expect(Object.keys(payload).sort()).toEqual([...LEGACY_PAYLOAD_KEYS].sort());
    expect(typeof payload.turnstile_token).toBe("string");
    expect((payload.turnstile_token as string).length).toBeGreaterThan(0);
    expect(payload).toMatchObject({
      name: "Budi",
      whatsapp: "081234567890",
      agent_count: 6,
      main_problem: "Agent susah dikoordinasi.",
      interest: "kabari_versi_pro",
      consent: true,
      website: "",
    });
  });
});

// ---------------------------------------------------------------------------
// Kualitas tampilan (task 14.3, Requirement 3.8, 11.4, 17.1, 17.2, 17.5, 17.6)
// ---------------------------------------------------------------------------

const QUALITY_WIDTHS = [1440, 390, 360] as const;
const MIN_CTA_HEIGHT = 44;

/** CTA di luar Hero yang wajib ikut terukur, supaya aturan pil di bawah tidak kosong. */
const REQUIRED_PAGE_CTAS = [
  "landing-pricing-download-mandiri",
  "landing-pricing-cta-dibantu_pasang",
  "landing-pricing-cta-kabari_versi_pro",
  "landing-pricing-cta-starter_pack",
  "landing-closing-cta",
  "landing-closing-pro-cta",
] as const;
const REQUIRED_DIALOG_CTAS = [
  "landing-signup-popup-reset",
  "landing-signup-popup-close",
  "landing-signup-submit",
] as const;

/**
 * Elemen berteks dengan `overflow` bukan `visible` yang isinya lebih lebar dari kotaknya
 * (`scrollWidth > clientWidth + 1`) di dalam `scopeSelector`. Aturan pengecualian:
 * - Elemen tanpa kotak (tersembunyi) tidak terlihat, jadi tidak bisa terpotong.
 * - Elemen visually hidden (`sr-only`: `clip: rect(0, 0, 0, 0)` atau `clip-path` inset)
 *   sengaja 1 piksel untuk pembaca layar.
 * - Pemotongan sengaja oleh design pada teks dekoratif `[aria-hidden="true"]`:
 *   potongan UI dummy yang memakai `text-overflow: ellipsis` (`truncate`) atau
 *   `-webkit-line-clamp` (`line-clamp-*`), dan kata outline raksasa (`-webkit-text-stroke`)
 *   di Hero dan Closing_CTA yang memang terpotong tepi kontainer. Kontainer yang
 *   `scrollWidth`-nya melebihi `clientWidth + 1` hanya dilaporkan bila ada node teks
 *   lain (bukan dekoratif) yang keluar dari kotak isinya, jadi luapan yang seluruhnya
 *   berasal dari teks dekoratif itu tidak dihitung.
 */
async function clippedTextElements(page: Page, scopeSelector: string) {
  return page.evaluate((scope) => {
    const root = document.querySelector<HTMLElement>(scope);
    if (!root) return [{ scope, missing: true }];
    const isDecorativeText = (node: Text, container: HTMLElement) => {
      const hidden = node.parentElement?.closest('[aria-hidden="true"]');
      if (!hidden) return false;
      for (let el = node.parentElement; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (Number.parseFloat(style.webkitTextStrokeWidth) > 0) return true;
        if (style.textOverflow === "ellipsis") return true;
        if (style.webkitLineClamp !== "none" && style.webkitLineClamp !== "") return true;
        if (el === container) break;
      }
      return false;
    };
    const textEscapes = (container: HTMLElement) => {
      const rect = container.getBoundingClientRect();
      const left = rect.left + container.clientLeft;
      const right = left + container.clientWidth;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if ((node.textContent ?? "").trim() === "" || isDecorativeText(node, container)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (box.width === 0) continue;
          if (box.left < left - 1 || box.right > right + 1) return true;
        }
      }
      return false;
    };
    return [root, ...root.querySelectorAll<HTMLElement>("*")]
      .filter((el) => {
        const style = getComputedStyle(el);
        if (style.overflowX === "visible" && style.overflowY === "visible") return false;
        if ((el.textContent ?? "").trim() === "") return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        if (style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath.startsWith("inset(50%")) return false;
        if (el.scrollWidth <= el.clientWidth + 1) return false;
        return textEscapes(el);
      })
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        testid: el.closest("[data-testid]")?.getAttribute("data-testid") ?? "",
        className: el.className.toString().slice(0, 120),
        text: (el.textContent ?? "").trim().slice(0, 60),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
  }, scopeSelector);
}

/**
 * Tinggi CTA yang terlihat di `scopeSelector`, di luar Hero (nav ada di dalam Hero dan
 * dibekukan Hero_Baseline). CTA = `a` atau `button` di luar `[aria-hidden="true"]`
 * berbentuk pil (`display` flex atau inline-flex dan radius >= separuh tinggi), yaitu
 * token `btnPrimary`, `btnLight`, `btnOutline`, dan tombol header popup.
 */
async function ctaHeightsOutsideHero(page: Page, scopeSelector: string) {
  return page.evaluate((scope) => {
    const root = document.querySelector(scope);
    if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>("a, button")]
      .filter((el) => !el.closest('[data-testid="landing-hero"]') && !el.closest('[aria-hidden="true"]'))
      .map((el) => ({ el, rect: el.getBoundingClientRect(), style: getComputedStyle(el) }))
      .filter(({ rect, style }) => rect.width > 0 && rect.height > 0 && style.visibility !== "hidden")
      .filter(
        ({ rect, style }) =>
          style.display.includes("flex") && Number.parseFloat(style.borderTopLeftRadius) >= rect.height / 2 - 0.5
      )
      .map(({ el, rect }) => ({
        testid: el.getAttribute("data-testid") ?? "",
        text: (el.textContent ?? "").trim().slice(0, 40) || (el.getAttribute("aria-label") ?? ""),
        height: rect.height,
      }));
  }, scopeSelector);
}

async function expectViewportQuality(
  page: Page,
  width: number,
  scopeSelector: string,
  requiredCtas: readonly string[],
  label: string
) {
  await expectNoPageOverflow(page);
  const scopeWidth = await page.locator(scopeSelector).evaluate((el) => el.scrollWidth);
  expect(scopeWidth, `scrollWidth ${label} di ${width}`).toBeLessThanOrEqual(width);

  expect(await clippedTextElements(page, scopeSelector), `teks terpotong ${label} di ${width}`).toEqual([]);

  const ctas = await ctaHeightsOutsideHero(page, scopeSelector);
  const measured = ctas.map((cta) => cta.testid);
  for (const testid of requiredCtas) {
    expect(measured, `CTA ${testid} terukur di ${label} ${width}`).toContain(testid);
  }
  const short = ctas.filter((cta) => cta.height < MIN_CTA_HEIGHT);
  expect(short, `CTA < ${MIN_CTA_HEIGHT} piksel di ${label} ${width}`).toEqual([]);
}

test.describe("Kualitas tampilan", () => {
  for (const width of QUALITY_WIDTHS) {
    test(`halaman di ${width}: tanpa overflow, teks tidak terpotong, CTA >= 44 piksel`, async ({ page }) => {
      await gotoLanding(page, width);
      await expectViewportQuality(page, width, "body", REQUIRED_PAGE_CTAS, "halaman");
    });
  }

  test("dialog di 1440, 390, dan 360: tanpa overflow, teks tidak terpotong, CTA >= 44 piksel", async ({ page }) => {
    for (const width of QUALITY_WIDTHS) {
      await gotoLanding(page, width);
      await page.getByTestId("landing-hero-secondary-cta").click();
      await expectPopupOpen(page, "kabari_versi_pro", `kualitas dialog ${width}`);
      await expectViewportQuality(
        page,
        width,
        '[data-testid="landing-signup-popup"]',
        REQUIRED_DIALOG_CTAS,
        "dialog"
      );
    }
  });
});
