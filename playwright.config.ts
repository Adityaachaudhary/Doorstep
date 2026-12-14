import { defineConfig, devices } from "@playwright/test";

// E2E_BASE_URL points the tests at a server that is already running (for example `next start`).
// Without it, Playwright starts `pnpm dev` on port 3000.
// The signed-in flows also need the E2E_* test-project variables: see tests/e2e/helpers/env.ts.
const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  reporter: "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: externalBaseUrl ? undefined : { command: "pnpm dev", url: baseURL, reuseExistingServer: true },
});
