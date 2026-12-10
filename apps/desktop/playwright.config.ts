import { defineConfig, devices } from "@playwright/test";

// Browser-level e2e (Layer 1): drives the web build (`vite` on :1420) with the
// in-memory mock backend — no native shell. See e2e/fixtures.ts for the boot
// helper that seeds localStorage to land straight in the editor.
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  // The default is half the cores, which left a 4-vCPU CI runner on 2 workers.
  // Against the static preview build the browsers are the only real load.
  workers: process.env.GITHUB_ACTIONS ? 4 : undefined,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://localhost:1420",
    // Locally there are no retries, so "on-first-retry" recorded nothing at all.
    trace: CI ? "on-first-retry" : "retain-on-failure",
  },
  // Chromium ≈ the Windows webview (WebView2); WebKit ≈ the macOS/Linux webview
  // (WKWebView / WebKitGTK) — engine-level parity for CSS/animation quirks.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  // CI serves a production build: the dev server transforms hundreds of
  // unbundled modules on every page load, which cost ~40% of the suite's test
  // time and half its CPU. Locally the dev server stays, so a running
  // `pnpm dev:web` is reused and edits need no rebuild.
  webServer: {
    command: CI
      ? "pnpm exec vite build --logLevel warn && pnpm exec vite preview --port 1420 --strictPort"
      : "pnpm exec vite",
    url: "http://localhost:1420",
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
});
