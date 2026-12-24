import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chooseEmailFinder } from "@/lib/contacts/catalog";
import { cleanContacts } from "@/lib/contacts/clean";
import {
  createHunterEmailFinder,
  HunterError,
  rankDomainEmails,
  roleKindOf,
  statusFromVerifier,
  type HunterDomainEmail,
} from "@/lib/contacts/hunter";
import { runContactLookups, type ContactLookupStore } from "@/lib/contacts/lookup";
import { toContactRow } from "@/lib/contacts/lookup-store";

// Responses follow Hunter's documented v2 shapes (hunter.io/api-documentation/v2, read 2026-12-24) on the
// reserved ".test" domain; no real company or person.
const FIX = join(process.cwd(), "tests", "fixtures", "contacts");
const load = (name: string) => readFileSync(join(FIX, name), "utf8");
const SEARCH = load("hunter-domain-search.json");
const emails = (JSON.parse(SEARCH) as { data: { emails: HunterDomainEmail[] } }).data.emails;

interface Call {
  url: string;
  headers: Record<string, string>;
}

/** A fake fetch that answers by endpoint and records each request. */
function fakeHunter(answers: {
  search?: () => Response;
  verify?: (email: string) => Response;
}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.includes("/domain-search")) {
      return answers.search?.() ?? new Response(SEARCH, { status: 200, headers: { "X-Credits-Used": "1" } });
    }
    const email = new URL(url).searchParams.get("email") ?? "";
    return answers.verify?.(email) ?? new Response("{}", { status: 500 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: string, status = 200, credits = "1") =>
  new Response(body, { status, headers: { "X-Credits-Used": credits } });

describe("Hunter ranking", () => {
  it("orders founder, leader, hiring, generic and drops inferred, info@ and other people", () => {
    const ranked = rankDomainEmails(emails).map((r) => [r.contact.email, r.contact.roleKind]);
    expect(ranked).toEqual([
      ["anika@northwind.test", "founder"],
      ["raj@northwind.test", "leader"],
      ["lena@northwind.test", "hiring"],
      ["careers@northwind.test", "generic"],
    ]);
  });

  it("never uses an address worked out from a name pattern", () => {
    expect(rankDomainEmails(emails).some((r) => r.contact.email.startsWith("meera@"))).toBe(false);
  });

  it("records the page the address is still on", () => {
    const anika = rankDomainEmails(emails).find((r) => r.contact.email.startsWith("anika@"));
    expect(anika?.contact.foundFrom).toBe("https://northwind.test/about");
    const careers = rankDomainEmails(emails).find((r) => r.contact.email.startsWith("careers@"));
    expect(careers?.contact.foundFrom).toBe("https://northwind.test/jobs");
  });

  it("classifies titles and generic inboxes", () => {
    expect(roleKindOf({ value: "a@x.test", type: "personal", position: "Founder" })).toBe("founder");
    expect(roleKindOf({ value: "a@x.test", type: "personal", position: "VP Engineering" })).toBe("leader");
    expect(roleKindOf({ value: "a@x.test", type: "personal", position: "People Partner" })).toBe("hiring");
    expect(roleKindOf({ value: "jobs@x.test", type: "generic" })).toBe("generic");
    expect(roleKindOf({ value: "hello@x.test", type: "generic" })).toBe(null);
    expect(roleKindOf({ value: "a@x.test", type: "personal", position: "Account Executive" })).toBe(null);
  });

  it("maps verifier statuses: only valid is sendable, accept-all is risky", () => {
    expect(statusFromVerifier("valid")).toBe("valid");
    expect(statusFromVerifier("accept_all")).toBe("risky");
    expect(statusFromVerifier("invalid")).toBe("invalid");
    expect(statusFromVerifier("webmail")).toBe("invalid");
    expect(statusFromVerifier("disposable")).toBe("invalid");
    expect(statusFromVerifier("unknown")).toBe("unknown");
    expect(statusFromVerifier("something-new")).toBe("unknown");
  });
});

describe("HunterEmailFinder", () => {
  it("searches once, verifies in order until one is valid (the backup contact) and keeps the rest unverified", async () => {
    const { calls, fetchImpl } = fakeHunter({
      verify: (email) =>
        email.startsWith("anika@")
          ? json(load("hunter-verify-accept-all.json"))
          : json(load("hunter-verify-valid.json")),
    });
    const finder = createHunterEmailFinder({ apiKey: "secret-key", fetchImpl });
    const found = await finder.findContacts({ companyName: "Northwind", companyDomain: "www.northwind.test" });

    expect(found.map((c) => [c.email, c.emailStatus])).toEqual([
      ["anika@northwind.test", "risky"],
      ["raj@northwind.test", "valid"],
      ["lena@northwind.test", "unknown"],
      ["careers@northwind.test", "unknown"],
    ]);
    expect(found[1]?.verifiedAt).toBe("2026-12-21");
    expect(found[2]?.verifiedAt).toBeUndefined();
    expect(calls).toHaveLength(3); // one search, two verifications

    const search = new URL(calls[0]!.url);
    expect(search.pathname).toBe("/v2/domain-search");
    expect(search.searchParams.get("domain")).toBe("northwind.test");
    expect(search.searchParams.get("provenance")).toBe("found");
    expect(search.searchParams.get("limit")).toBe("10");
    for (const call of calls) {
      expect(call.url).not.toContain("secret-key"); // the key never travels in a URL
      expect(call.headers["X-API-KEY"]).toBe("secret-key");
    }
    expect(finder.stats?.()).toEqual({ requests: 3, creditsUsed: 3 });
  });

  it("stops after the verification cap", async () => {
    const { calls, fetchImpl } = fakeHunter({ verify: () => json(load("hunter-verify-accept-all.json")) });
    const finder = createHunterEmailFinder({ apiKey: "k", fetchImpl, maxVerifications: 2 });
    const found = await finder.findContacts({ companyName: "N", companyDomain: "northwind.test" });
    expect(calls).toHaveLength(3);
    expect(found.filter((c) => c.emailStatus === "unknown")).toHaveLength(2);
  });

  it("starts no new verification once the time budget is spent", async () => {
    let clock = 0;
    const { calls, fetchImpl } = fakeHunter({
      verify: () => {
        clock += 20_000;
        return json(load("hunter-verify-accept-all.json"));
      },
    });
    const finder = createHunterEmailFinder({ apiKey: "k", fetchImpl, now: () => clock, verifyBudgetMs: 15_000 });
    await finder.findContacts({ companyName: "N", companyDomain: "northwind.test" });
    expect(calls).toHaveLength(2); // search plus one verification
  });

  it("treats an unfinished verification (202) as unverified and moves on", async () => {
    const { fetchImpl } = fakeHunter({
      verify: (email) =>
        email.startsWith("anika@") ? json("{}", 202, "0") : json(load("hunter-verify-valid.json")),
    });
    const found = await createHunterEmailFinder({ apiKey: "k", fetchImpl }).findContacts({
      companyName: "N",
      companyDomain: "northwind.test",
    });
    expect(found[0]).toMatchObject({ email: "anika@northwind.test", emailStatus: "unknown" });
    expect(found[1]).toMatchObject({ email: "raj@northwind.test", emailStatus: "valid" });
  });

  it("drops an address whose owner asked Hunter to stop processing it (451)", async () => {
    const { fetchImpl } = fakeHunter({
      verify: (email) => (email.startsWith("anika@") ? json("{}", 451) : json(load("hunter-verify-valid.json"))),
    });
    const found = await createHunterEmailFinder({ apiKey: "k", fetchImpl }).findContacts({
      companyName: "N",
      companyDomain: "northwind.test",
    });
    expect(found.some((c) => c.email.startsWith("anika@"))).toBe(false);
  });

  it("returns nothing for a webmail domain and nothing without a domain", async () => {
    const webmail = JSON.stringify({ data: { ...JSON.parse(SEARCH).data, webmail: true } });
    const { calls, fetchImpl } = fakeHunter({ search: () => json(webmail) });
    const finder = createHunterEmailFinder({ apiKey: "k", fetchImpl });
    expect(await finder.findContacts({ companyName: "N", companyDomain: "gmail.com" })).toEqual([]);
    expect(await finder.findContacts({ companyName: "N" })).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("throws a HunterError with a short reason for a bad key or a spent quota", async () => {
    const auth = fakeHunter({ search: () => json(load("hunter-error-401.json"), 401, "0") });
    await expect(
      createHunterEmailFinder({ apiKey: "k", fetchImpl: auth.fetchImpl }).findContacts({
        companyName: "N",
        companyDomain: "northwind.test",
      }),
    ).rejects.toMatchObject({ name: "HunterError", reason: "auth" });
    const quota = fakeHunter({ verify: () => json("{}", 429, "0") });
    await expect(
      createHunterEmailFinder({ apiKey: "k", fetchImpl: quota.fetchImpl }).findContacts({
        companyName: "N",
        companyDomain: "northwind.test",
      }),
    ).rejects.toBeInstanceOf(HunterError);
  });
});

describe("Hunter in the lookup run", () => {
  function store(): ContactLookupStore & { saved: unknown[]; failed: string[] } {
    const saved: unknown[] = [];
    const failed: string[] = [];
    return {
      saved,
      failed,
      refreshStale: async () => 0,
      applyKnownRoutes: async () => 0,
      expirePending: async () => 0,
      claim: async () => [{ id: "c1", name: "Northwind", domain: "northwind.test", roleHints: [] }],
      save: async (_id, contacts) => {
        saved.push(...contacts.map(toContactRow));
        return { stored: contacts.length, valid: 1, status: "found" };
      },
      fail: async (id) => {
        failed.push(id);
      },
    };
  }

  it("stores role kind, page and verification date, and reports credits as counts", async () => {
    const { fetchImpl } = fakeHunter({
      verify: (email) =>
        email.startsWith("anika@")
          ? json(load("hunter-verify-accept-all.json"))
          : json(load("hunter-verify-valid.json")),
    });
    const s = store();
    const { finder } = chooseEmailFinder(
      { EMAIL_FINDER_PROVIDER: "hunter", HUNTER_API_KEY: "k" },
      { fetchImpl },
    );
    const summary = await runContactLookups({ finder, store: s });
    expect(summary).toMatchObject({ provider: "hunter", found: 1, providerRequests: 3, providerCredits: 3 });
    expect(s.saved[0]).toMatchObject({
      email: "raj@northwind.test",
      email_status: "valid",
      role_kind: "leader",
      found_from: "https://github.test/raj",
      source: "hunter",
    });
    expect(JSON.stringify(summary)).not.toContain("northwind");
  });

  it("marks the company failed with a provider reason code when Hunter refuses the key", async () => {
    const { fetchImpl } = fakeHunter({ search: () => json(load("hunter-error-401.json"), 401, "0") });
    const s = store();
    const { finder } = chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "hunter", HUNTER_API_KEY: "k" }, { fetchImpl });
    const summary = await runContactLookups({ finder, store: s });
    expect(summary.failed).toBe(1);
    expect(summary.errors).toEqual(["provider_auth"]);
    expect(s.failed).toEqual(["c1"]);
  });

  it("needs a key to choose Hunter", () => {
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "hunter" })).toEqual({ finder: null, reason: "missing_key" });
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "Hunter", HUNTER_API_KEY: "k" }).finder?.id).toBe("hunter");
  });

  it("keeps only addresses on the company's own domain and safe page links", () => {
    const cleaned = cleanContacts(
      [
        { email: "a@northwind.test", emailStatus: "valid", source: "hunter", roleKind: "founder", foundFrom: "javascript:x" },
        { email: "b@elsewhere.test", emailStatus: "valid", source: "hunter" },
      ],
      { companyDomain: "northwind.test", providerId: "hunter", max: 5 },
    );
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toMatchObject({ roleKind: "founder", foundFrom: undefined });
  });
});

describe("describeFoundFrom", () => {
  it("links pages, names the service and refuses anything else", async () => {
    const { describeFoundFrom } = await import("@/lib/contacts/found-from");
    expect(describeFoundFrom("https://northwind.test/about?ref=x")).toEqual({
      label: "northwind.test/about",
      href: "https://northwind.test/about?ref=x",
    });
    expect(describeFoundFrom("hunter.io")).toEqual({ label: "Hunter (no public page recorded)" });
    expect(describeFoundFrom("javascript:alert(1)")).toBe(null);
    expect(describeFoundFrom(null)).toBe(null);
  });
});
