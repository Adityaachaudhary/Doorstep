import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HowItWorksPage from "@/app/(marketing)/how-it-works/page";
import LandingPage from "@/app/(marketing)/page";
import PricingPage from "@/app/(marketing)/pricing/page";
import { priceLabel } from "@/components/features/billing/plan-comparison";
import { MarketingFooter } from "@/components/layout/marketing-footer";
import { PLAN_ORDER, PLANS, PRICES_FINAL } from "@/config/plans";

const html = {
  landing: renderToStaticMarkup(createElement(LandingPage)),
  howItWorks: renderToStaticMarkup(createElement(HowItWorksPage)),
  pricing: renderToStaticMarkup(createElement(PricingPage)),
  footer: renderToStaticMarkup(createElement(MarketingFooter)),
};
const text = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

describe("marketing pages (T28)", () => {
  it.each(Object.entries(html))("%s has no invented numbers, promises or hype", (_, page) => {
    const t = text(page);
    expect(t).not.toMatch(/get hired|guaranteed|we guarantee|\d+\s?%|\d+x |trusted by|testimonial/i);
    expect(t).not.toMatch(/unlock|supercharge|revolutioni[sz]e|seamless|effortless|game-changing|next-gen/i);
    expect(t).not.toMatch(/ · | — /);
  });

  it.each(Object.entries(html))("%s uses no gradients, images or stock photos", (_, page) => {
    expect(page).not.toMatch(/gradient/i);
    expect(page).not.toMatch(/<img|<picture/i);
  });

  it("landing has the hero excerpt, both categories, plans, FAQ and the excerpt is labelled as an example", () => {
    const t = text(html.landing);
    expect(t).toContain("Write email");
    expect(t).toContain("Outreach");
    expect(t).toContain("Apply directly");
    expect(t).toContain("An example job in Doorstep. The company and contact are made up.");
    expect(t).toContain("Common questions");
    for (const id of PLAN_ORDER) expect(t).toContain(PLANS[id].name);
  });

  it("pricing reads plans and limits from config/plans.ts", () => {
    const t = text(html.pricing);
    for (const id of PLAN_ORDER) {
      expect(t).toContain(PLANS[id].name);
      expect(t).toContain(priceLabel(id));
      expect(t).toContain(String(PLANS[id].limits.job_searches));
    }
    if (!PRICES_FINAL) expect(t).toContain("Prices and limits are not final");
    expect(priceLabel("free")).toBe("Free");
    expect(t).toContain("Billing questions");
  });

  it("how it works lists what Doorstep never does", () => {
    const t = text(html.howItWorks);
    expect(t).toContain("Send an email you have not approved.");
    expect(t).toContain("Submit applications for you, or ask for your job site passwords.");
  });

  it("footer links product pages, legal pages and contact", () => {
    for (const href of ["/how-it-works", "/pricing", "/signup", "/terms", "/privacy", "mailto:"]) {
      expect(html.footer).toContain(`href="${href}`);
    }
  });
});
