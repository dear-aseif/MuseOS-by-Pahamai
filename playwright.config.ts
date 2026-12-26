import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  globalTimeout: 780_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  outputDir: "test-results",
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  projects: [
    {
      name: "e2e",
      testMatch: "**/standup.spec.ts",
    },
    {
      name: "penerimaan",
      testMatch: "**/penerimaan.spec.ts",
    },
    {
      name: "harness",
      testMatch: "**/harness.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "agent-popup",
      testMatch: "**/agent-popup.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "agent-delete",
      testMatch: "**/agent-delete.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "shell-cpu-diet",
      testMatch: "**/shell-cpu-diet.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "notifications-read-all",
      testMatch: "**/notifications-read-all.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "owner-channels-divisions",
      testMatch: "**/owner-channels-divisions.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "project-board-rapi",
      testMatch: "**/project-board-rapi.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "token-api-table",
      testMatch: "**/token-api-table.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "report-actions",
      testMatch: "**/report-actions.spec.ts",
      use: { browserName: undefined },
    },
    {
      name: "audit-public-auth",
      testMatch: "**/audit-public-auth.spec.ts",
    },
    {
      name: "app-preview-audit",
      testMatch: "**/app-preview-audit.spec.ts",
    },
    {
      name: "landing-iframe-preview",
      testMatch: "**/landing-iframe-preview.spec.ts",
    },
    {
      name: "landing-redesign",
      testMatch: "**/landing-redesign.spec.ts",
    },
  ],
});
