import { expect, test } from "@playwright/test";

// Smoke tests for pages that need no Supabase project. Run with: pnpm exec playwright install chromium && pnpm test:e2e
// Accessibility checks are in public.spec.ts; signed-in flows are in app-flows.spec.ts (task T31).

test("landing page explains the two categories", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Outreach" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Apply directly" })).toBeVisible();
});

test("legal pages are public and marked as templates", async ({ page }) => {
  for (const path of ["/terms", "/privacy"]) {
    await page.goto(path);
    await expect(page.getByText("Template, pending legal review")).toBeVisible();
  }
});

test("pricing page shows placeholder plans", async ({ page }) => {
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: "Pricing" })).toBeVisible();
  await expect(page.getByText("Price to be announced").filter({ visible: true }).first()).toBeVisible();
});
