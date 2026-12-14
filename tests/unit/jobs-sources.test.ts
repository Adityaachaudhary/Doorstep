import { describe, expect, it } from "vitest";
import { MockLLM } from "@/lib/ai/mock";
import { structuredProfileSchema } from "@/lib/ai/schemas/profile";
import { mockEmailFinder } from "@/lib/contacts/mock";
import { mockJobSource } from "@/lib/jobs-sources/mock";
import {
  dedupeHash,
  htmlToText,
  inferExperienceLevel,
  inferJobType,
  inferWorkMode,
  sha256Hex,
} from "@/lib/jobs-sources/normalize";
import { z } from "zod";

describe("dedupeHash", () => {
  it("is stable across case and spacing", async () => {
    const a = await dedupeHash({
      companyName: "Acme  Labs",
      title: "Product Analyst",
      location: "Bengaluru",
    });
    const b = await dedupeHash({
      companyName: "acme labs",
      title: " product analyst ",
      location: "BENGALURU",
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("differs for different jobs", async () => {
    const a = await dedupeHash({ companyName: "Acme", title: "Analyst" });
    const b = await dedupeHash({ companyName: "Acme", title: "Engineer" });
    expect(a).not.toBe(b);
  });
  it("sha256Hex matches a known value", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("text helpers", () => {
  it("strips scripts and tags from descriptions", () => {
    const text = htmlToText("<p>Hello <b>world</b></p><script>alert(1)</script><p>Second &amp; last</p>");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("<");
    expect(text).toContain("Hello world");
    expect(text).toContain("Second & last");
  });
  it("infers work mode, job type and level", () => {
    expect(inferWorkMode("This is a hybrid role")).toBe("hybrid");
    expect(inferWorkMode("Fully remote")).toBe("remote");
    expect(inferWorkMode("Nothing here")).toBeUndefined();
    expect(inferJobType("Summer internship")).toBe("internship");
    expect(inferJobType("6 month contract")).toBe("contract");
    expect(inferExperienceLevel("Senior Backend Engineer")).toBe("senior");
    expect(inferExperienceLevel("Junior Analyst")).toBe("entry");
    expect(inferExperienceLevel("Engineer", "Requires 5 years of experience")).toBe("senior");
    expect(inferExperienceLevel("Engineer")).toBeUndefined();
  });
});

describe("mock sources", () => {
  it("returns normalized fixtures and filters by keyword", async () => {
    const all = await mockJobSource.crawl!({});
    expect(all.jobs.length).toBe(12);
    const filtered = await mockJobSource.search!({ keywords: ["data"], locations: [] });
    expect(filtered.jobs.length).toBeGreaterThan(0);
    expect(filtered.jobs.every((j) => /data/i.test(`${j.title} ${j.description}`))).toBe(true);
  });
  it("mock email finder only uses reserved example domains and is deterministic", async () => {
    const first = await mockEmailFinder.findContacts({ companyName: "Acme Labs" });
    const second = await mockEmailFinder.findContacts({ companyName: "Acme Labs" });
    expect(first).toEqual(second);
    for (const c of first) expect(c.email.endsWith(".example")).toBe(true);
  });
  it("mock email finder never uses a real company domain", async () => {
    for (const name of ["Stripe", "Figma", "Groww", "Acme Labs", "Zeta"]) {
      const found = await mockEmailFinder.findContacts({ companyName: name, companyDomain: "stripe.com" });
      for (const c of found) expect(c.email).toMatch(/@stripe-com\.example$/);
    }
  });
});

describe("LLM wrapper validation", () => {
  const schema = z.object({ title: z.string(), n: z.number() });

  it("returns valid JSON on the first try", async () => {
    const llm = new MockLLM({ json: [{ title: "x", n: 1 }] });
    expect(await llm.generateJson({ system: "s", prompt: "p", schema })).toEqual({ title: "x", n: 1 });
    expect(llm.calls.length).toBe(1);
  });
  it("repairs once, then succeeds", async () => {
    const llm = new MockLLM({ json: [{ title: "x" }, { title: "x", n: 2 }] });
    expect(await llm.generateJson({ system: "s", prompt: "p", schema })).toEqual({ title: "x", n: 2 });
    expect(llm.calls.length).toBe(2);
    expect(llm.calls[1]!.prompt).toContain("rejected");
  });
  it("fails with AI_FAILED after the retry", async () => {
    const llm = new MockLLM({ json: [{ bad: true }, "not json"] });
    await expect(llm.generateJson({ system: "s", prompt: "p", schema })).rejects.toMatchObject({
      code: "AI_FAILED",
    });
  });
  it("accepts JSON wrapped in a code fence", async () => {
    const llm = new MockLLM({ json: ['```json\n{"title":"a","n":3}\n```'] });
    expect(await llm.generateJson({ system: "s", prompt: "p", schema })).toEqual({ title: "a", n: 3 });
  });
  it("profile schema fills defaults", () => {
    const p = structuredProfileSchema.parse({ skills: ["SQL"] });
    expect(p.experience).toEqual([]);
    expect(p.contact.links).toEqual([]);
  });
});
