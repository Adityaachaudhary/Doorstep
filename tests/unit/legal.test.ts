import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrivacyPage from "@/app/(marketing)/privacy/page";
import TermsPage from "@/app/(marketing)/terms/page";
import { siteConfig } from "@/config/site";

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const pages = {
  terms: text(renderToStaticMarkup(createElement(TermsPage))),
  privacy: text(renderToStaticMarkup(createElement(PrivacyPage))),
};

describe("legal pages (T27)", () => {
  it.each(Object.entries(pages))("%s is marked as a template pending legal review", (_, page) => {
    expect(page).toContain(siteConfig.legalNotice);
    expect(page).toContain(`Last updated ${siteConfig.legalUpdated}`);
    expect(page).toContain(siteConfig.contactEmail);
  });

  it.each(Object.entries(pages))("%s does not promise outcomes or use hype words", (_, page) => {
    expect(page).not.toMatch(/get hired|guaranteed|we guarantee|\d+\s?%/i);
    expect(page).not.toMatch(
      /unlock|supercharge|revolutioni[sz]e|seamless|effortless|game-changing|next-gen/i,
    );
    expect(page).not.toMatch(/ · | — /);
  });

  it("terms state what Doorstep does and does not do", () => {
    expect(pages.terms).toMatch(/does not guarantee interviews, replies, job offers/);
    expect(pages.terms).toMatch(/never submits applications for you and never asks for or stores passwords/);
    expect(pages.terms).toMatch(/You approve each email before it is sent/);
    expect(pages.terms).toMatch(/cancelled immediately and the rest of that period is not refunded/);
  });

  it("privacy covers Gmail Limited Use, opt-outs, export and deletion", () => {
    expect(pages.privacy).toMatch(/Limited Use/);
    expect(pages.privacy).toMatch(/only for permission to send email/);
    expect(pages.privacy).toMatch(/opt out/);
    expect(pages.privacy).toMatch(/Download my data/);
    expect(pages.privacy).toMatch(/delete your account/);
  });
});
