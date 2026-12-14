import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** The WCAG 2.2 AA rule tags axe checks (docs/design.md section 9). */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Runs axe on the page and fails with a short list of the problems it found. */
export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const problems = results.violations.map(
    (v) => `${v.id} (${v.impact ?? "unknown"}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  expect(problems, "axe found accessibility problems").toEqual([]);
}

/** True when the page is wider than the viewport (sideways scroll at small widths). */
export async function hasHorizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}
