import { expect, test } from "@playwright/test";
import { expectNoA11yViolations, hasHorizontalOverflow } from "./helpers/a11y";

// Public pages need no signed-in user, so they run against any build (task T31).
const PUBLIC_PAGES = ["/", "/how-it-works", "/pricing", "/terms", "/privacy", "/login", "/signup"];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const path of PUBLIC_PAGES) {
      test(`${path} has no WCAG 2.2 AA problems`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
        await expectNoA11yViolations(page);
      });
    }
  });
}

test.describe("small screens", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  for (const path of PUBLIC_PAGES) {
    test(`${path} does not scroll sideways at 360 px`, async ({ page }) => {
      await page.goto(path);
      expect(await hasHorizontalOverflow(page)).toBe(false);
    });
  }
});

test("the skip link is the first tab stop and moves focus to the main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
});

test("the login form works from the keyboard and shows errors in words", async ({ page }) => {
  await page.goto("/login");
  const email = page.getByLabel("Email");
  await email.focus();
  await expect(email).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").first()).toBeVisible();
});

test("signed-out users are sent to login from app pages", async ({ page }) => {
  for (const path of ["/dashboard", "/jobs", "/settings"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
});
