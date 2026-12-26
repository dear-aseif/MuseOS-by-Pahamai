import { test, expect, type Locator, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.PREVIEW_BASE_URL ?? "http://127.0.0.1:3105";
const SCREENSHOT_DIR =
  process.env.PREVIEW_SCREENSHOT_DIR ??
  "/home/hatch/.gemini/antigravity-cli/brain/754cf230-f69c-477a-afbf-f9054bc5069a/scratch/preview-screenshots";
const RUN_TAG = "banner-20261224-malam";

const BLOCKED_BACKEND_PREFIXES = [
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

function attachNetworkAuditor(page: Page) {
  const backendViolations: string[] = [];
  const allRequests: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("request", (req) => {
    const rawUrl = req.url();
    allRequests.push(`${req.method()} ${rawUrl}`);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }

    if (parsed.hostname.includes("supabase")) {
      backendViolations.push(`SUPABASE: ${req.method()} ${rawUrl}`);
      return;
    }

    if (parsed.origin === new URL(BASE_URL).origin) {
      const hitBlocked = BLOCKED_BACKEND_PREFIXES.some(
        (prefix) =>
          parsed.pathname === prefix ||
          parsed.pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)
      );
      if (hitBlocked) {
        backendViolations.push(`BACKEND: ${req.method()} ${rawUrl}`);
      } else if (
        parsed.searchParams.has("_rsc") &&
        parsed.pathname !== "/app-preview"
      ) {
        backendViolations.push(`RSC_LEAK: ${req.method()} ${rawUrl}`);
      }
    }
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  return { backendViolations, allRequests, consoleErrors, pageErrors };
}

/**
 * Simulasi klik mouse nyata tepat di tengah tombol nonaktif untuk membuktikan
 * klik pengguna asli memunculkan toast "Hanya lihat · Contoh" tanpa mengubah layout.
 */
async function clickDisabledAndExpectToast(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  await expect(locator).toBeDisabled();
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box, "Tombol nonaktif harus memiliki bounding box").not.toBeNull();
  if (!box) return;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const toast = page.getByTestId("app-preview-readonly-toast");
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("Hanya lihat · Contoh");
}

async function expectNoReadOnlyChipInMain(page: Page) {
  const main = page.locator('[data-testid="app-preview-frame"] main');
  await expect(main).not.toContainText("Hanya lihat · Contoh");
  await expect(main).not.toContainText(/launching|peluncuran/i);
}

test.describe("App Preview Banner & Toast Audit", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test("desktop: banner mencolok + ticker stadion, tanpa chip di main content, klik tombol mati munculkan toast, nol request backend", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    const audit = attachNetworkAuditor(page);

    await page.goto(`${BASE_URL}/app-preview`, { waitUntil: "networkidle" });

    // 1. Noindex + banner atas sebagai satu-satunya penanda pratinjau
    const robotsContent = await page
      .locator('meta[name="robots"]')
      .getAttribute("content");
    expect(robotsContent).toContain("noindex");
    expect(robotsContent).toContain("nofollow");

    const banner = page.getByTestId("app-preview-banner");
    await expect(banner).toBeVisible();
    await expect(page.getByTestId("app-preview-banner-badge")).toContainText(
      "Pratinjau Contoh · Hanya Lihat"
    );
    await expect(page.getByTestId("app-preview-banner-ticker")).toContainText(
      "Menampilkan komponen live MuseOS dengan data dummy."
    );

    // Verifikasi warna oranye/merah mencolok, dot berdenyut, dan ticker bergulir
    const bannerVisual = await page.evaluate(() => {
      const badge = document.querySelector(
        '[data-testid="app-preview-banner-badge"]'
      );
      const dotPing = document.querySelector(
        '[data-testid="app-preview-banner-dot-ping"]'
      );
      const dotCore = document.querySelector(
        '[data-testid="app-preview-banner-dot"]'
      );
      const track = document.querySelector(
        '[data-testid="app-preview-banner-ticker-track"]'
      );
      return {
        badgeColor: badge ? getComputedStyle(badge).color : "",
        dotPingAnim: dotPing ? getComputedStyle(dotPing).animationName : "",
        dotCoreAnim: dotCore ? getComputedStyle(dotCore).animationName : "",
        trackAnim: track ? getComputedStyle(track).animationName : "",
      };
    });
    expect(bannerVisual.badgeColor).toContain("224, 58, 0");
    expect(bannerVisual.dotPingAnim).toBe("app-preview-dot-ping");
    expect(bannerVisual.dotCoreAnim).toBe("app-preview-dot-core");
    expect(bannerVisual.trackAnim).toBe("app-preview-billboard-scroll");

    const ownerAvatarImg = page
      .getByTestId("header-user-avatar")
      .locator("img");
    await expect(ownerAvatarImg).toHaveAttribute(
      "src",
      "/preview-avatars/human.webp"
    );
    const ownerImgLoaded = await ownerAvatarImg.evaluate(
      (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
    );
    expect(ownerImgLoaded).toBe(true);

    // 2. Struktur sidebar sesuai catatan wajib Owner
    await expect(
      page.locator('[data-testid="sidebar-channels-general"] > li')
    ).toHaveCount(2);
    await expect(
      page.locator('[data-testid="sidebar-channels-division"] > li')
    ).toHaveCount(2);
    await expect(
      page.locator('[data-testid="sidebar-routines-list"] > li')
    ).toHaveCount(2);
    await expect(
      page.locator('[data-testid="sidebar-channels-project"] > li')
    ).toHaveCount(1);
    await expect(page.getByTestId("channel-link-game-pixel-dash")).toBeVisible();

    // 3. Dashboard: tanpa chip "Hanya lihat · Contoh", tema bangun produk (Game Web Pixel Dash)
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("owner-dashboard")).toContainText(
      "Game Web Pixel Dash"
    );
    await expect(page.getByTestId("dashboard-approval-readonly-label")).toHaveCount(0);
    await expect(page.getByTestId("dashboard-kpi-approvals")).toContainText("1");
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("4");
    await expect(
      page.getByTestId("dashboard-project-quick-create-btn")
    ).toBeDisabled();

    await page.screenshot({
      path: path.join(
        SCREENSHOT_DIR,
        `preview-desktop-dashboard-${RUN_TAG}.png`
      ),
    });

    // Uji klik nyata tombol mati di Dashboard -> toast muncul + hilang sendiri
    const beforeApproveBox = await page
      .getByTestId("dashboard-approval-approve-apr-1")
      .boundingBox();
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("dashboard-approval-approve-apr-1")
    );
    const afterApproveBox = await page
      .getByTestId("dashboard-approval-approve-apr-1")
      .boundingBox();
    expect(afterApproveBox).toEqual(beforeApproveBox);

    await page.screenshot({
      path: path.join(
        SCREENSHOT_DIR,
        `preview-desktop-dashboard-toast-${RUN_TAG}.png`
      ),
    });

    // Pastikan toast hilang sendiri
    await expect(page.getByTestId("app-preview-readonly-toast")).toHaveCount(
      0,
      { timeout: 4000 }
    );

    // 4. Kanal Umum: tanpa pill "Hanya lihat · Contoh" di composer, klik kirim munculkan toast
    await page.getByTestId("channel-link-umum").click();
    await expect(page.getByTestId("app-preview-root")).toHaveAttribute(
      "data-preview-path",
      "/channels/umum"
    );
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("chat-preview-readonly-pill")).toHaveCount(0);
    await expect(page.getByTestId("chat-input")).toBeDisabled();
    await clickDisabledAndExpectToast(page, page.getByTestId("chat-send-btn"));

    // 5. Konteks Bersama: layout asli tanpa chip, klik Tambah Konteks munculkan toast
    await page.getByTestId("sidebar-context-link").click();
    await expect(page.getByTestId("app-preview-root")).toHaveAttribute(
      "data-preview-path",
      "/context"
    );
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("context-card")).toHaveCount(4);
    await expect(page.getByTestId("app-preview-readonly-toast")).toHaveCount(
      0,
      { timeout: 4000 }
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `preview-desktop-context-${RUN_TAG}.png`),
    });
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("open-create-context-btn")
    );
    await page.getByTestId("context-card").first().click();
    await expect(page.getByTestId("context-detail-modal")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("context-edit-btn")).toBeDisabled();
    await expect(page.getByTestId("context-delete-btn")).toBeDisabled();
    await page.getByTestId("context-detail-close-btn").click();

    // 6. Kembali ke Home & cek Divisi, Rutinitas, Papan Proyek
    await page.getByTestId("sidebar-dashboard-link").click();
    await page.getByTestId("channel-link-leo-nara").click();
    await expectNoReadOnlyChipInMain(page);

    await page.getByTestId("sidebar-rutinitas-laporan-link").click();
    await expect(page.getByTestId("owner-reports")).toBeVisible();
    await page.getByTestId("preview-reports-open-yesterday-btn").click();
    await expectNoReadOnlyChipInMain(page);
    await expect(
      page.getByTestId("report-mark-read-btn").first()
    ).toBeDisabled();

    await page.getByTestId("sidebar-routine-routine-briefing-pagi").click();
    await expect(page.getByTestId("template-routine-runs")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(
      page.getByTestId("run-template-routine-briefing-pagi")
    ).toBeDisabled();

    // Papan Proyek: tanpa chip, klik Buat Tugas munculkan toast
    await page.getByTestId("channel-link-game-pixel-dash").click();
    await page.getByTestId("header-channel-info-button").click();
    await page.getByTestId("chat-project-board-link").click();
    await expect(page.getByTestId("app-preview-root")).toHaveAttribute(
      "data-preview-path",
      "/projects/proj-pixel-dash/board"
    );
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("board-readonly-label")).toHaveCount(0);
    await expect(page.getByTestId("task-card")).toHaveCount(5);
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("open-create-task-btn")
    );

    // 7. DM agent & DM antar agent
    await page.getByTestId("nav-rail-chat-link").click();
    await expect(page.getByTestId("dm-hub")).toBeVisible();
    await page.getByTestId("dm-link-nara").click();
    await expectNoReadOnlyChipInMain(page);
    await page.getByTestId("agent-dm-link-dm-agent-nara-leo").click();
    await expect(page.getByTestId("chat-readonly-notice")).toBeVisible();

    // 8. Semua Agent + Detail Agent + Token API: tanpa chip, layout asli, toast jalan
    await page.getByTestId("nav-rail-agents-link").click();
    await expect(page.getByTestId("preview-agents-overview")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(
      page.getByTestId("agents-header-add-btn-readonly-label")
    ).toHaveCount(0);
    await expect(page.getByTestId("app-preview-readonly-toast")).toHaveCount(
      0,
      { timeout: 4000 }
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `preview-desktop-agents-${RUN_TAG}.png`),
    });
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("agents-header-add-btn")
    );

    for (const slug of ["nara", "leo", "mira", "komet"]) {
      await page.getByTestId(`sidebar-agent-link-${slug}`).click();
      await expect(
        page.getByTestId(`preview-agent-detail-${slug}`)
      ).toBeVisible();
      await expectNoReadOnlyChipInMain(page);
      await expect(page.getByTestId("delete-agent-preview-blocked")).toHaveCount(0);
      await expect(page.getByTestId("agent-vm-monitor-refresh")).toBeDisabled();
      await expect(page.getByTestId("agent-rename-open-btn")).toBeDisabled();
      await expect(page.getByTestId("agent-rename-open-btn")).toHaveText(
        "Ganti Nama"
      );
      await expect(
        page.getByTestId("open-create-token-modal-btn")
      ).toBeDisabled();
      await expect(page.getByTestId("open-delete-agent-btn")).toBeDisabled();
    }

    // Halaman Token API penuh: tanpa chip, tombol Cabut asli tapi mati + memunculkan toast
    await page.getByTestId("sidebar-agent-tokens-link").click();
    await expect(page.getByTestId("preview-agent-tokens-page")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("tokens-readonly-label")).toHaveCount(0);
    await expect(page.getByTestId("token-prefix-tok-leo-1")).toContainText(
      "••••••••"
    );
    await expect(page.getByTestId("revoke-token-tok-leo-1")).toHaveText(
      "Cabut"
    );
    await expect(page.getByTestId("app-preview-readonly-toast")).toHaveCount(
      0,
      { timeout: 4000 }
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `preview-desktop-tokens-${RUN_TAG}.png`),
    });
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("revoke-token-tok-leo-1")
    );

    // 9. Pencarian global tetap bekerja di data dummy (tema produk: hitbox / leaderboard)
    await page.getByTestId("nav-rail-search-link").click();
    await expect(page.getByTestId("global-search")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await page.getByTestId("search-query-input").fill("hitbox");
    await page.getByTestId("search-submit-btn").click();
    await expect(page.getByTestId("search-results")).toContainText("hitbox");
    await expectNoReadOnlyChipInMain(page);

    // 10. Aktivitas (Persetujuan + Pusat Tugas): tanpa chip, klik tombol mati munculkan toast
    await page.getByTestId("nav-rail-activity-link").click();
    await expect(page.getByTestId("approvals-center")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("approval-readonly-label")).toHaveCount(0);
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("approval-approve-btn").first()
    );

    await page.getByTestId("activity-sidebar-tab-tugas").click();
    await expect(page.getByTestId("tasks-center")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("mark-all-notifications-read")).toHaveText(
      "3 Belum Dibaca"
    );
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("mark-all-notifications-read")
    );

    // 11. Hormati prefers-reduced-motion: animasi dot & ticker berhenti dan teks tetap terbaca
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedState = await page.evaluate(() => {
      const dotPing = document.querySelector(
        '[data-testid="app-preview-banner-dot-ping"]'
      );
      const dotCore = document.querySelector(
        '[data-testid="app-preview-banner-dot"]'
      );
      const track = document.querySelector(
        '[data-testid="app-preview-banner-ticker-track"]'
      );
      return {
        dotPingDisplay: dotPing ? getComputedStyle(dotPing).display : "",
        dotCoreAnim: dotCore ? getComputedStyle(dotCore).animationName : "",
        trackAnim: track ? getComputedStyle(track).animationName : "",
      };
    });
    expect(reducedState.dotPingDisplay).toBe("none");
    expect(reducedState.dotCoreAnim).toBe("none");
    expect(reducedState.trackAnim).toBe("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // 12. Bukti mutlak: NOL request keluar ke Supabase / /api/* / rute live!
    expect(audit.backendViolations, audit.backendViolations.join("\n")).toEqual(
      []
    );
    expect(audit.pageErrors, audit.pageErrors.join("\n")).toEqual([]);
    expect(audit.consoleErrors, audit.consoleErrors.join("\n")).toEqual([]);
  });

  test("mobile: banner + ticker terbaca tanpa potong, tanpa chip di main content, klik tombol mati munculkan toast, nol request backend", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const audit = attachNetworkAuditor(page);

    await page.goto(`${BASE_URL}/app-preview`, { waitUntil: "networkidle" });

    await expect(page.getByTestId("app-preview-banner")).toBeVisible();
    await expect(page.getByTestId("app-preview-banner-badge")).toContainText(
      "Pratinjau Contoh · Hanya Lihat"
    );
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();
    await expectNoReadOnlyChipInMain(page);

    // Pastikan viewport ticker mobile tetap 1 baris ringkas (tidak meluber 4 baris)
    const tickerViewportBox = await page
      .getByTestId("app-preview-banner-ticker")
      .boundingBox();
    expect(tickerViewportBox).not.toBeNull();
    expect(tickerViewportBox!.height).toBeLessThanOrEqual(26);

    // Pastikan setiap baris ticker muat rapi tanpa terpotong di lebar mobile 390px
    const tickerOverflow = await page.evaluate(() => {
      const items = Array.from(
        document.querySelectorAll<HTMLElement>(".app-preview-ticker-item")
      );
      return items.map((el) => ({
        text: el.textContent?.trim() ?? "",
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
    });
    for (const item of tickerOverflow) {
      expect(
        item.scrollWidth,
        `Baris ticker terpotong di mobile: "${item.text}" (${item.scrollWidth} > ${item.clientWidth})`
      ).toBeLessThanOrEqual(item.clientWidth + 1);
    }

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `preview-mobile-dashboard-${RUN_TAG}.png`),
    });

    // Klik tombol Setujui mati di mobile -> toast muncul + hilang sendiri
    await clickDisabledAndExpectToast(
      page,
      page.getByTestId("dashboard-approval-approve-apr-1")
    );
    await page.screenshot({
      path: path.join(
        SCREENSHOT_DIR,
        `preview-mobile-dashboard-toast-${RUN_TAG}.png`
      ),
    });
    await expect(page.getByTestId("app-preview-readonly-toast")).toHaveCount(
      0,
      { timeout: 4000 }
    );

    // Buka drawer mobile & klik kanal #leo-nara
    await page.getByTestId("mobile-menu-btn").click();
    const drawer = page.getByTestId("mobile-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByTestId("channel-link-leo-nara").click();
    await expect(page.getByTestId("app-preview-root")).toHaveAttribute(
      "data-preview-path",
      "/channels/leo-nara"
    );
    await expectNoReadOnlyChipInMain(page);
    await expect(page.getByTestId("chat-preview-readonly-pill")).toHaveCount(0);
    await expect(page.getByTestId("chat-input")).toBeDisabled();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `preview-mobile-channel-${RUN_TAG}.png`),
    });

    expect(audit.backendViolations, audit.backendViolations.join("\n")).toEqual(
      []
    );
    expect(audit.pageErrors, audit.pageErrors.join("\n")).toEqual([]);
    expect(audit.consoleErrors, audit.consoleErrors.join("\n")).toEqual([]);
  });
});
