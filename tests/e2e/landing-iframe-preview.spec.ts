import { test, expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const SCREENSHOT_DIR =
  process.env.LANDING_IFRAME_SCREENSHOT_DIR ??
  "/home/hatch/workspace/your_files";

function buildTimestampTag(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

const RUN_TAG = process.env.LANDING_IFRAME_RUN_TAG ?? buildTimestampTag();

const BLOCKED_PREVIEW_BACKEND_PREFIXES = [
  "/api/",
  "/dashboard",
  "/channels",
  "/projects",
  "/dm",
  "/search",
  "/approvals",
  "/notifications",
  "/agents",
  "/context",
  "/rutinitas",
  "/divisi",
  "/inbox",
  "/calendar",
  "/reports",
  "/status",
  "/support",
  "/login",
  "/reset-password",
];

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

async function waitForServer(baseUrl: string, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.status < 500) return;
    } catch {
      // Tunggu server siap.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server Next.js tidak siap di ${baseUrl} dalam ${timeoutMs}ms.`);
}

function attachPreviewNetworkAuditor(page: Page, baseUrl: string) {
  const previewBackendViolations: string[] = [];
  const previewDocumentRequests: string[] = [];
  const pageErrors: string[] = [];
  const cspConsoleErrors: string[] = [];

  page.on("request", (req) => {
    const rawUrl = req.url();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }

    if (
      parsed.origin === new URL(baseUrl).origin &&
      parsed.pathname === "/app-preview"
    ) {
      previewDocumentRequests.push(`${req.method()} ${rawUrl}`);
    }

    // Periksa apakah request berasal dari frame /app-preview (bukan halaman landing induk).
    const frameUrl = req.frame()?.url() ?? "";
    const fromPreviewFrame = frameUrl.includes("/app-preview");
    if (!fromPreviewFrame) return;

    if (parsed.hostname.includes("supabase")) {
      previewBackendViolations.push(`SUPABASE: ${req.method()} ${rawUrl}`);
      return;
    }

    if (parsed.origin === new URL(baseUrl).origin) {
      const hitBlocked = BLOCKED_PREVIEW_BACKEND_PREFIXES.some(
        (prefix) =>
          parsed.pathname === prefix ||
          parsed.pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)
      );
      if (hitBlocked) {
        previewBackendViolations.push(`BACKEND: ${req.method()} ${rawUrl}`);
      } else if (
        parsed.searchParams.has("_rsc") &&
        parsed.pathname !== "/app-preview"
      ) {
        previewBackendViolations.push(`RSC_LEAK: ${req.method()} ${rawUrl}`);
      }
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  page.on("console", (msg) => {
    if (msg.type() === "error" && /content security policy|x-frame-options|refused to frame/i.test(msg.text())) {
      cspConsoleErrors.push(msg.text());
    }
  });

  return {
    previewBackendViolations,
    previewDocumentRequests,
    pageErrors,
    cspConsoleErrors,
  };
}

let serverProc: ChildProcess | null = null;
let baseUrl = "";

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
      TURNSTILE_SECRET_KEY: "",
    },
    stdio: "pipe",
  });
  await waitForServer(baseUrl);
});

test.afterAll(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill("SIGTERM");
  }
});

test("header framing: /app-preview SAMEORIGIN + frame-ancestors 'self', rute lain tetap DENY + 'none'", async ({
  request,
}) => {
  for (const previewPath of [
    "/app-preview",
    "/app-preview?embed=1&theme=dark",
  ]) {
    const previewRes = await request.get(`${baseUrl}${previewPath}`);
    expect(previewRes.status(), `Status ${previewPath}`).toBe(200);
    expect(previewRes.headers()["x-frame-options"], `XFO ${previewPath}`).toBe(
      "SAMEORIGIN"
    );
    const previewCsp = previewRes.headers()["content-security-policy"] ?? "";
    expect(previewCsp, `CSP ${previewPath}`).toContain(
      "frame-ancestors 'self'"
    );
    expect(previewCsp, `CSP ${previewPath}`).not.toContain(
      "frame-ancestors 'none'"
    );
  }

  for (const route of ["/", "/login", "/syarat", "/privasi", "/brand"]) {
    const res = await request.get(`${baseUrl}${route}`);
    expect(res.status(), `Status rute ${route}`).toBe(200);
    expect(res.headers()["x-frame-options"], `XFO rute ${route}`).toBe("DENY");
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(csp, `CSP rute ${route}`).toContain("frame-ancestors 'none'");
    expect(csp, `CSP rute ${route}`).not.toContain("frame-ancestors 'self'");
  }
});

test("desktop: seamless, mode gelap paksa tanpa ubah preferensi user, banner di luar iframe, lazy load, mitigasi scroll dobel, form jalan", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const audit = attachPreviewNetworkAuditor(page, baseUrl);

  // Simulasikan pengguna asli workspace memilih tema terang di localStorage.
  await page.addInitScript(() => {
    window.localStorage.setItem("museos-theme", "light");
  });

  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });

  // 1. Lazy load: di posisi paling atas (y=0), iframe belum dimuat.
  await expect(page.getByTestId("landing-preview-iframe-wrapper")).toBeAttached();
  await expect(page.getByTestId("landing-preview-iframe")).toHaveCount(0);
  expect(audit.previewDocumentRequests).toHaveLength(0);

  // 2. Gulir ke section kedua -> iframe dimuat otomatis dalam mode embed + dark.
  const sectionTwo = page.getByTestId("landing-section-two");
  await sectionTwo.scrollIntoViewIfNeeded();

  const iframeEl = page.getByTestId("landing-preview-iframe");
  await expect(iframeEl).toBeVisible();
  await expect(iframeEl).toHaveAttribute(
    "src",
    "/app-preview?embed=1&theme=dark"
  );

  // Banner Pratinjau Contoh · Hanya Lihat dan penjelasannya ada di luar iframe di atas bingkai.
  const outerBanner = page.getByTestId("landing-preview-banner");
  await expect(outerBanner).toBeVisible();
  await expect(page.getByTestId("landing-preview-banner-badge")).toContainText(
    "Pratinjau Contoh · Hanya Lihat"
  );
  await expect(page.getByTestId("landing-preview-banner-ticker")).toContainText(
    "Menampilkan komponen live MuseOS dengan data dummy."
  );

  const frame = page.frameLocator('[data-testid="landing-preview-iframe"]');
  await expect(frame.getByTestId("owner-dashboard")).toBeVisible();
  await expect(frame.getByTestId("app-preview-banner")).toHaveCount(0);
  await expect(frame.getByTestId("app-preview-root")).toHaveAttribute(
    "data-preview-embed",
    "true"
  );
  await expect(frame.getByTestId("app-preview-root")).toHaveAttribute(
    "data-preview-theme",
    "dark"
  );

  // Pastikan iframe dipaksa mode gelap, tetapi preferensi tema user asli ("light") tidak berubah.
  const iframeThemeInfo = await frame
    .getByTestId("app-preview-root")
    .evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        htmlHasDark: document.documentElement.classList.contains("dark"),
        rootHasDark: el.classList.contains("dark"),
        bgColor: style.backgroundColor,
        storedTheme: window.localStorage.getItem("museos-theme"),
      };
    });
  expect(iframeThemeInfo.htmlHasDark).toBe(true);
  expect(iframeThemeInfo.rootHasDark).toBe(true);
  expect(iframeThemeInfo.bgColor).toBe("rgb(18, 18, 18)");
  expect(iframeThemeInfo.storedTheme).toBe("light");

  // Pastikan banner berada di atas bingkai, tanpa shadow melayang, lebar & tinggi dimaksimalkan.
  const bannerBox = await outerBanner.boundingBox();
  const stageBox = await page
    .getByTestId("landing-preview-iframe-stage")
    .boundingBox();
  const iframeBox = await iframeEl.boundingBox();
  expect(bannerBox).not.toBeNull();
  expect(stageBox).not.toBeNull();
  expect(iframeBox).not.toBeNull();
  expect(bannerBox!.y + bannerBox!.height).toBeLessThanOrEqual(stageBox!.y + 2);
  expect(iframeBox!.width).toBeGreaterThanOrEqual(1080);
  expect(iframeBox!.height).toBeGreaterThanOrEqual(700);

  const seamlessStyles = await page.evaluate(() => {
    const wrapper = document.querySelector(
      '[data-testid="landing-preview-iframe-wrapper"]'
    );
    const stage = document.querySelector(
      '[data-testid="landing-preview-iframe-stage"]'
    );
    return {
      wrapperShadow: wrapper ? getComputedStyle(wrapper).boxShadow : "",
      stageShadow: stage ? getComputedStyle(stage).boxShadow : "",
      stageBorderWidth: stage ? getComputedStyle(stage).borderTopWidth : "",
    };
  });
  expect(seamlessStyles.wrapperShadow).toBe("none");
  expect(seamlessStyles.stageShadow).toBe("none");
  expect(seamlessStyles.stageBorderWidth).toBe("0px");

  // Petunjuk klik terlihat sebelum aktif, tidak ada em/en dash.
  const scrollHint = page.getByTestId("landing-preview-scroll-hint");
  await expect(scrollHint).toBeVisible();
  await expect(scrollHint).toContainText("Klik untuk mencoba pratinjau");

  // Ambil screenshot desktop section pratinjau (menampilkan banner luar + bingkai penuh + petunjuk klik).
  await page.evaluate(() => {
    const el = document.querySelector(
      '[data-testid="landing-preview-iframe-wrapper"]'
    );
    if (el) el.scrollIntoView({ behavior: "instant", block: "center" });
  });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(
      SCREENSHOT_DIR,
      `landing-iframe-pratinjau-desktop-${RUN_TAG}.png`
    ),
  });

  // 3. Mitigasi scroll dobel: sebelum klik, wheel di atas iframe menggulir landing (bukan iframe).
  const wrapperBox = await page
    .getByTestId("landing-preview-iframe-stage")
    .boundingBox();
  expect(wrapperBox).not.toBeNull();
  const scrollBeforeWheel = await page.evaluate(() => window.scrollY);
  await page.mouse.move(
    wrapperBox!.x + wrapperBox!.width / 2,
    wrapperBox!.y + wrapperBox!.height / 2
  );
  await page.mouse.wheel(0, 320);
  await page.waitForTimeout(200);
  const scrollAfterWheel = await page.evaluate(() => window.scrollY);
  expect(scrollAfterWheel).toBeGreaterThan(scrollBeforeWheel + 50);

  // Kembalikan posisi ke bingkai lalu klik sekali untuk mengaktifkan interaksi.
  await page
    .getByTestId("landing-preview-iframe-wrapper")
    .scrollIntoViewIfNeeded();
  await page.getByTestId("landing-preview-activate-overlay").click();
  await expect(
    page.getByTestId("landing-preview-iframe-wrapper")
  ).toHaveAttribute("data-interactive", "true");
  await expect(page.getByTestId("landing-preview-activate-overlay")).toHaveCount(0);

  // 4. Klik navigasi di dalam iframe berfungsi (Dashboard -> #umum -> Konteks).
  await frame.getByTestId("channel-link-umum").click();
  await expect(frame.getByTestId("app-preview-root")).toHaveAttribute(
    "data-preview-path",
    "/channels/umum"
  );
  await frame.getByTestId("sidebar-context-link").click();
  await expect(frame.getByTestId("app-preview-root")).toHaveAttribute(
    "data-preview-path",
    "/context"
  );

  // Nonaktifkan lagi lewat tombol bar bawah agar gulir landing kembali bebas.
  await page.getByTestId("landing-preview-deactivate-btn").click();
  await expect(
    page.getByTestId("landing-preview-iframe-wrapper")
  ).toHaveAttribute("data-interactive", "false");

  // 5. Form pendaftaran landing tetap bisa dibuka lewat popup, diisi, dan jalur kirim endpoint tidak terblokir.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByTestId("landing-hero-secondary-cta").click();
  const signupPopup = page.getByTestId("landing-signup-popup");
  await expect(signupPopup).toBeVisible();
  await expect(signupPopup.getByTestId("landing-signup-form")).toBeVisible();
  await signupPopup.getByTestId("landing-signup-name").fill("Budi Santoso");
  await signupPopup.getByTestId("landing-signup-whatsapp").fill("081234567890");
  await signupPopup
    .getByTestId("landing-signup-problem")
    .fill("Ingin merapikan koordinasi antar agent harian.");
  await signupPopup.getByTestId("landing-signup-consent").check();
  await expect(signupPopup.getByTestId("landing-signup-submit")).toBeEnabled();

  // Pastikan jalur endpoint POST /api/landing-signups tetap merespons normal
  // (validasi consent=false -> 400, bukan diblokir CSP/405/500).
  const signupApiRes = await request.post(`${baseUrl}/api/landing-signups`, {
    data: {
      name: "Budi Santoso",
      whatsapp: "081234567890",
      agent_count: 4,
      main_problem: "Ingin merapikan koordinasi antar agent harian.",
      interest: "coba_gratis",
      consent: false,
    },
  });
  expect(signupApiRes.status()).toBe(400);
  const signupApiJson = (await signupApiRes.json()) as {
    fieldErrors?: Record<string, string>;
  };
  expect(signupApiJson.fieldErrors?.consent).toBeTruthy();

  // 6. Tidak ada em/en dash di landing, nol request backend bocor dari pratinjau, nol error CSP.
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toContain("\u2014");
  expect(bodyText).not.toContain("\u2013");
  expect(
    audit.previewBackendViolations,
    audit.previewBackendViolations.join("\n")
  ).toEqual([]);
  expect(audit.pageErrors, audit.pageErrors.join("\n")).toEqual([]);
  expect(audit.cspConsoleErrors, audit.cspConsoleErrors.join("\n")).toEqual([]);
});

test("mobile: responsif mengikuti section, banner terbaca, bisa diketuk setelah aktivasi, nol request backend bocor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const audit = attachPreviewNetworkAuditor(page, baseUrl);

  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });

  // Lazy load: di posisi atas mobile, iframe belum dimuat.
  await expect(page.getByTestId("landing-preview-iframe")).toHaveCount(0);

  // Gulir ke section kedua -> iframe dimuat.
  const wrapper = page.getByTestId("landing-preview-iframe-wrapper");
  await wrapper.scrollIntoViewIfNeeded();

  const iframeEl = page.getByTestId("landing-preview-iframe");
  await expect(iframeEl).toBeVisible();

  // Banner penanda berada di luar iframe di atas bingkai, bukan di dalam iframe.
  await expect(page.getByTestId("landing-preview-banner")).toBeVisible();
  await expect(page.getByTestId("landing-preview-banner-badge")).toContainText(
    "Pratinjau Contoh · Hanya Lihat"
  );

  const frame = page.frameLocator('[data-testid="landing-preview-iframe"]');
  await expect(frame.getByTestId("app-preview-banner")).toHaveCount(0);
  await expect(frame.getByTestId("owner-dashboard")).toBeVisible();

  // Pastikan tidak ada overflow horizontal dan lebar bingkai dimaksimalkan di mobile.
  const layoutCheck = await page.evaluate(() => {
    const stageEl = document.querySelector(
      '[data-testid="landing-preview-iframe-stage"]'
    );
    const rect = stageEl?.getBoundingClientRect();
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      stageWidth: rect?.width ?? 0,
      stageHeight: rect?.height ?? 0,
    };
  });
  expect(layoutCheck.docScrollWidth).toBeLessThanOrEqual(
    layoutCheck.innerWidth + 1
  );
  expect(layoutCheck.stageWidth).toBeGreaterThanOrEqual(350);
  expect(layoutCheck.stageWidth).toBeLessThanOrEqual(391);
  expect(layoutCheck.stageHeight).toBeGreaterThanOrEqual(640);

  // Ambil screenshot mobile section pratinjau.
  await wrapper.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(
      SCREENSHOT_DIR,
      `landing-iframe-pratinjau-mobile-${RUN_TAG}.png`
    ),
  });

  // Aktifkan bingkai lalu ketuk tombol menu mobile di dalam iframe.
  await page.getByTestId("landing-preview-activate-overlay").click();
  await frame.getByTestId("mobile-menu-btn").click();
  const drawer = frame.getByTestId("mobile-drawer");
  await expect(drawer).toBeVisible();
  await drawer.getByTestId("channel-link-leo-nara").click();
  await expect(frame.getByTestId("app-preview-root")).toHaveAttribute(
    "data-preview-path",
    "/channels/leo-nara"
  );

  expect(
    audit.previewBackendViolations,
    audit.previewBackendViolations.join("\n")
  ).toEqual([]);
  expect(audit.pageErrors, audit.pageErrors.join("\n")).toEqual([]);
  expect(audit.cspConsoleErrors, audit.cspConsoleErrors.join("\n")).toEqual([]);
});
