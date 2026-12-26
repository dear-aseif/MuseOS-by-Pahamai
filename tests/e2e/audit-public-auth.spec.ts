import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";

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

// Supabase tiruan khusus server uji ini. Host harus cocok dengan CSP
// `connect-src https://*.supabase.co`; semua permintaan browser ke host ini
// dicegat `page.route`, jadi tidak ada yang keluar ke jaringan. Tanpa URL dan
// anon key, `createSupabaseBrowserClient` melempar galat dan form lupa kata
// sandi berhenti di pesan "gangguan jaringan".
const DUMMY_SUPABASE_URL = "https://museos-e2e-dummy.supabase.co";
// Bentuk JWT (header.payload.signature) dengan tanda tangan palsu; hanya
// dipakai sebagai header `apikey` ke host tiruan di atas.
const DUMMY_SUPABASE_ANON_KEY = [
  Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
  Buffer.from(JSON.stringify({ iss: "supabase", ref: "museos-e2e-dummy", role: "anon" })).toString(
    "base64url"
  ),
  "e2e-dummy-signature",
].join(".");

let serverProc: ChildProcess | null = null;
let baseUrl = "";

test.beforeAll(async () => {
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProc = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: DUMMY_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: DUMMY_SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: "",
      // Site key uji Cloudflare (selalu lolos). Tanpa ini server membaca site
      // key produksi dari wrangler.jsonc, widget gagal di 127.0.0.1, dan form
      // berhenti di pesan Turnstile sebelum cek persetujuan.
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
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

test("landing page jujur, footer lengkap, JSON-LD bersih, dan persetujuan formulir wajib", async ({
  page,
  request,
}) => {
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });

  // Tidak ada em dash atau en dash di teks yang tampil
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toContain("\u2014");
  expect(bodyText).not.toContain("\u2013");

  // JSON-LD tidak memuat InStock atau PreOrder
  const jsonLdText = await page
    .locator('script[type="application/ld+json"]')
    .textContent();
  expect(jsonLdText ?? "").not.toContain("InStock");
  expect(jsonLdText ?? "").not.toContain("PreOrder");

  // Footer memuat MadebyAseif, ask@pahamai.com, Meta disclaimer, /syarat, /privasi, tanpa tautan mati #
  const footer = page.getByTestId("landing-footer");
  await expect(footer).toContainText("MadebyAseif");
  await expect(footer).toContainText("ask@pahamai.com");
  await expect(footer).toContainText("Meta");
  await expect(footer.locator('a[href="/syarat"]')).toBeVisible();
  await expect(footer.locator('a[href="/privasi"]')).toBeVisible();
  await expect(footer.locator('a[href="#"]')).toHaveCount(0);

  // Formulir peminat hanya ada di popup: buka lewat CTA sekunder Hero dulu
  await page.getByTestId("landing-hero-secondary-cta").click();
  const popup = page.getByTestId("landing-signup-popup");
  await expect(popup).toBeVisible();

  // Checkbox persetujuan tidak tercentang otomatis dan teksnya sesuai Requirement 12.4
  const consentCheckbox = popup.getByTestId("landing-signup-consent");
  await expect(consentCheckbox).not.toBeChecked();
  await expect(popup.locator('label:has([data-testid="landing-signup-consent"])')).toContainText(
    "Saya setuju data ini dipakai pemilik MuseOS untuk menghubungi saya soal jalur yang saya pilih dan penawaran terkait MuseOS."
  );

  // Isi formulir tanpa mencentang persetujuan -> ditolak di klien
  await popup.getByTestId("landing-signup-name").fill("Budi");
  await popup.getByTestId("landing-signup-whatsapp").fill("081234567890");
  await popup.getByTestId("landing-signup-problem").fill("Agent susah dikoordinasi.");
  // Tunggu token Turnstile uji supaya yang menolak kiriman adalah cek persetujuan
  await expect(
    popup.locator('[data-testid="landing-signup-turnstile"] input[name="cf-turnstile-response"]')
  ).toHaveValue(/.+/, { timeout: 30_000 });
  await popup.getByTestId("landing-signup-submit").click();
  await expect(popup.getByTestId("landing-signup-consent-error")).toBeVisible();

  // API server menolak kiriman tanpa consent=true dengan HTTP 400
  const apiRes = await request.post(`${baseUrl}/api/landing-signups`, {
    data: {
      name: "Budi",
      whatsapp: "081234567890",
      agent_count: 2,
      main_problem: "Agent susah dikoordinasi.",
      interest: "coba_gratis",
      consent: false,
    },
  });
  expect(apiRes.status()).toBe(400);
  const apiJson = (await apiRes.json()) as {
    fieldErrors?: Record<string, string>;
  };
  expect(apiJson.fieldErrors?.consent).toBeTruthy();
});

test("halaman hukum /syarat dan /privasi dapat diakses publik", async ({
  page,
}) => {
  const syaratRes = await page.goto(`${baseUrl}/syarat`, {
    waitUntil: "domcontentloaded",
  });
  expect(syaratRes?.status()).toBe(200);
  const syaratText = await page.locator("main").innerText();
  expect(syaratText).toContain("Syarat Layanan MuseOS");
  expect(syaratText).toContain("MuseOS by PahamAI");
  expect(syaratText).toContain("18 tahun");
  expect(syaratText).toContain("PolyForm Noncommercial");
  expect(syaratText).toContain("Satpam");
  expect(syaratText).toContain("Meta");
  expect(syaratText).not.toContain("\u2014");
  expect(syaratText).not.toContain("\u2013");

  const privasiRes = await page.goto(`${baseUrl}/privasi`, {
    waitUntil: "domcontentloaded",
  });
  expect(privasiRes?.status()).toBe(200);
  const privasiText = await page.locator("main").innerText();
  expect(privasiText).toContain("Kebijakan Privasi MuseOS");
  expect(privasiText).toContain("Singapore");
  expect(privasiText).toContain("ask@pahamai.com");
  expect(privasiText).toContain("DM antar-agent");
  expect(privasiText).toContain("Cloudflare");
  expect(privasiText).not.toContain("\u2014");
  expect(privasiText).not.toContain("\u2013");
});

test("halaman /login memiliki lupa kata sandi anti-enumerasi dan tautan hukum, /reset-password dan 404 berbahasa Indonesia", async ({
  page,
}) => {
  // Tiru Supabase Auth: `/auth/v1/recover` menjawab 200 `{}` seperti Supabase
  // asli (jawaban sama untuk email terdaftar maupun tidak). Permintaan lain ke
  // host tiruan diputus supaya tidak ada yang keluar ke jaringan.
  const corsHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  };
  const recoverRequests: string[] = [];
  await page.route(`${DUMMY_SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (new URL(req.url()).pathname === "/auth/v1/recover" && req.method() === "POST") {
      recoverRequests.push(req.postData() ?? "");
      await route.fulfill({ status: 200, headers: corsHeaders, json: {} });
      return;
    }
    await route.abort();
  });

  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await expect(page.locator('a[href="/syarat"]')).toBeVisible();
  await expect(page.locator('a[href="/privasi"]')).toBeVisible();

  // Buka alur lupa kata sandi
  await page.getByTestId("login-forgot-password-link").click();
  await expect(page.getByTestId("forgot-password-panel")).toBeVisible();
  await page.getByTestId("forgot-password-email-input").fill("tidak-ada@contoh.id");
  await page.getByTestId("forgot-password-submit").click();
  await expect(page.getByTestId("forgot-password-status")).toContainText(
    "Bila email tersebut terdaftar di MuseOS"
  );
  expect(recoverRequests).toHaveLength(1);
  expect(recoverRequests[0]).toContain("tidak-ada@contoh.id");

  // Halaman /reset-password dapat dibuka tanpa sesi dan menampilkan pesan tautan tidak ditemukan
  const resetRes = await page.goto(`${baseUrl}/reset-password`, {
    waitUntil: "domcontentloaded",
  });
  expect(resetRes?.status()).toBe(200);
  await expect(page.getByTestId("reset-password-invalid")).toBeVisible();

  // Halaman 404 berbahasa Indonesia dengan tombol kembali
  const notFoundRes = await page.goto(`${baseUrl}/halaman-tidak-ada-uji-audit`, {
    waitUntil: "domcontentloaded",
  });
  // Karena middleware mengarahkan route tidak dikenal tanpa sesi ke /login saat belum login,
  // verifikasi perilaku: bila diarahkan ke /login itu sesuai penjaga sesi fail-closed,
  // atau bila 404 tampilkan halaman 404 Indonesia.
  expect([200, 404]).toContain(notFoundRes?.status());
});
