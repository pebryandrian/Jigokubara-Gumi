import { defineConfig, devices } from "@playwright/test";

/**
 * E2E Playwright untuk Jigokubara-Gumi.
 *
 * Pengujian memakai server Supabase tiruan (`e2e/mock-supabase.mjs`) sehingga
 * tidak pernah menyentuh database live dan tidak membuat baris apa pun.
 * Aplikasi harus sudah dibangun (`npm run build`) sebelum `npm run test:e2e`.
 *
 * Uji yang membutuhkan login hanya berjalan bila `E2E_MOCK_SUPABASE=1` dan
 * build dibuat dengan `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`
 * (seperti di CI).
 */

const APP_PORT = 3000;
const MOCK_PORT = 54321;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  outputDir: "test-results",
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: APP_URL,
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
    reducedMotion: "reduce",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "node e2e/mock-supabase.mjs",
      url: `${MOCK_URL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: {
        E2E_MOCK_PORT: String(MOCK_PORT),
      },
    },
    {
      command: "npm run start",
      url: `${APP_URL}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: MOCK_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "ci-placeholder-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "ci-placeholder-service-role-key",
        NEXT_PUBLIC_SITE_URL: APP_URL,
        NEXT_PUBLIC_ENABLE_DISCORD_AUTH: "false",
      },
    },
  ],
});
