import { describe, expect, it } from "vitest";
import { chooseEmailFinder } from "@/lib/contacts/catalog";
import { cleanContacts } from "@/lib/contacts/clean";
import {
  runContactLookups,
  type ClaimedCompany,
  type ContactLookupStore,
  type SavedLookup,
} from "@/lib/contacts/lookup";
import { createSupabaseLookupStore } from "@/lib/contacts/lookup-store";
import { mockEmailFinder } from "@/lib/contacts/mock";
import { createPlaceholderFinder } from "@/lib/contacts/placeholder";
import { selectContact, type ContactCandidate } from "@/lib/contacts/select";
import type { EmailFinder, FoundContact } from "@/lib/contacts/types";
import type { RpcClient } from "@/lib/jobs-sources/sync-store";

const company: ClaimedCompany = {
  id: "c1",
  name: "Acme",
  domain: "acme.com",
  roleHints: ["Backend Engineer"],
};

describe("cleanContacts", () => {
  const opts = { companyDomain: "acme.com", providerId: "real", max: 5 };

  it("keeps only well-formed addresses on the company's own domain", () => {
    const found: FoundContact[] = [
      { email: " Ana@Acme.com ", emailStatus: "valid", source: "x" },
      { email: "bo@jobs.acme.com", emailStatus: "risky", source: "x" },
      { email: "eve@evil.com", emailStatus: "valid", source: "x" },
      { email: "mallory@acme.com.evil.com", emailStatus: "valid", source: "x" },
      { email: "not-an-email", emailStatus: "valid", source: "x" },
      { email: "x@notacme.com", emailStatus: "valid", source: "x" },
    ];
    const cleaned = cleanContacts(found, opts);
    expect(cleaned.map((c) => c.email)).toEqual(["ana@acme.com", "bo@jobs.acme.com"]);
    expect(cleaned.every((c) => c.source === "real")).toBe(true);
  });

  it("merges duplicates with the best status, puts valid first and caps the count", () => {
    const found: FoundContact[] = [
      { email: "a@acme.com", emailStatus: "risky", source: "x", title: "Recruiter" },
      { email: "A@acme.com", emailStatus: "valid", source: "x" },
      { email: "b@acme.com", emailStatus: "unknown", source: "x" },
      { email: "c@acme.com", emailStatus: "valid", source: "x" },
    ];
    const cleaned = cleanContacts(found, { ...opts, max: 2 });
    expect(cleaned).toEqual([
      { email: "a@acme.com", emailStatus: "valid", source: "real", fullName: undefined, title: "Recruiter" },
      { email: "c@acme.com", emailStatus: "valid", source: "real", fullName: undefined, title: undefined },
    ]);
  });

  it("strips control characters, trims long text and maps unknown statuses to unknown", () => {
    const [c] = cleanContacts(
      [
        {
          email: "a@acme.com",
          emailStatus: "great" as never,
          fullName: "Ana\u0000\nLee",
          title: "x".repeat(500),
          source: "x",
        },
      ],
      opts,
    );
    expect(c!.emailStatus).toBe("unknown");
    expect(c!.fullName).toBe("Ana Lee");
    expect(c!.title).toHaveLength(200);
  });

  it("lets the mock provider use only the reserved example domain", () => {
    const found: FoundContact[] = [
      { email: "a@acme-com.example", emailStatus: "valid", source: "mock" },
      { email: "b@acme.com", emailStatus: "valid", source: "mock" },
    ];
    expect(cleanContacts(found, { ...opts, providerId: "mock" }).map((c) => c.email)).toEqual([
      "a@acme-com.example",
    ]);
  });
});

describe("selectContact", () => {
  const c = (over: Partial<ContactCandidate>): ContactCandidate => ({
    id: over.email ?? "id",
    email: "x@acme.com",
    emailStatus: "valid",
    ...over,
  });

  it("returns null without a valid contact", () => {
    expect(
      selectContact([c({ emailStatus: "risky" }), c({ emailStatus: "unknown" })], { title: "Dev" }),
    ).toBe(null);
  });

  it("prefers someone hiring, then a related leader, then a related title", () => {
    const leader = c({ email: "lead@acme.com", title: "Engineering Manager" });
    const recruiter = c({ email: "rec@acme.com", title: "Technical Recruiter" });
    const other = c({ email: "pm@acme.com", title: "Head of Product" });
    const job = { title: "Backend Engineering Intern" };
    expect(selectContact([other, leader, recruiter], job)?.email).toBe("rec@acme.com");
    expect(selectContact([other, leader], job)?.email).toBe("lead@acme.com");
  });

  it("breaks ties by the most recently found, then by address", () => {
    const older = c({ email: "a@acme.com", title: "Recruiter", foundAt: "2026-01-01T00:00:00Z" });
    const newer = c({ email: "b@acme.com", title: "Recruiter", foundAt: "2026-02-01T00:00:00Z" });
    expect(selectContact([older, newer], { title: "Analyst" })?.email).toBe("b@acme.com");
    const same = c({ email: "c@acme.com", title: "Recruiter", foundAt: "2026-02-01T00:00:00Z" });
    expect(selectContact([same, newer], { title: "Analyst" })?.email).toBe("b@acme.com");
  });
});

describe("chooseEmailFinder", () => {
  it("uses the mock only when asked and is off otherwise", () => {
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "mock" }).finder?.id).toBe("mock");
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "" })).toEqual({ finder: null, reason: "off" });
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "none" })).toEqual({ finder: null, reason: "off" });
    expect(chooseEmailFinder({})).toEqual({ finder: null, reason: "off" });
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "clearbit" })).toEqual({
      finder: null,
      reason: "unknown_provider",
    });
  });

  it("does not register the placeholder provider", async () => {
    expect(chooseEmailFinder({ EMAIL_FINDER_PROVIDER: "placeholder" }).finder).toBe(null);
    await expect(createPlaceholderFinder().findContacts({ companyName: "Acme" })).rejects.toThrow();
  });
});

function fakeStore(companies: ClaimedCompany[]) {
  const saved: Array<{ id: string; contacts: FoundContact[] }> = [];
  const failed: string[] = [];
  const calls: string[] = [];
  const store: ContactLookupStore = {
    async refreshStale() {
      calls.push("refresh");
      return 1;
    },
    async applyKnownRoutes() {
      calls.push("known");
      return 2;
    },
    async expirePending() {
      calls.push("expire");
      return 3;
    },
    async claim(batch) {
      calls.push(`claim:${batch}`);
      return companies.slice(0, batch);
    },
    async save(id, contacts): Promise<SavedLookup> {
      saved.push({ id, contacts });
      const valid = contacts.filter((c) => c.emailStatus === "valid").length;
      return { stored: contacts.length, valid, status: valid > 0 ? "found" : "not_found" };
    },
    async fail(id) {
      failed.push(id);
    },
  };
  return { store, saved, failed, calls };
}

describe("runContactLookups", () => {
  it("does housekeeping, then looks up claimed companies and stores cleaned contacts", async () => {
    const finder: EmailFinder = {
      id: "real",
      async findContacts({ companyDomain }) {
        return [
          { email: `ana@${companyDomain}`, emailStatus: "valid", source: "real" },
          { email: "spam@elsewhere.com", emailStatus: "valid", source: "real" },
        ];
      },
    };
    const { store, saved, calls } = fakeStore([company, { ...company, id: "c2", domain: "beta.io" }]);
    const summary = await runContactLookups({ finder, store, settings: { perCall: 5 } });
    expect(calls).toEqual(["refresh", "known", "expire", "claim:5"]);
    expect(saved.map((s) => s.contacts.map((c) => c.email))).toEqual([["ana@acme.com"], ["ana@beta.io"]]);
    expect(summary).toMatchObject({ provider: "real", refreshed: 1, routedKnown: 2, expired: 3, claimed: 2 });
    expect(summary).toMatchObject({ found: 2, notFound: 0, failed: 0, contactsStored: 2, errors: [] });
  });

  it("isolates a failing or slow company and marks only it as failed", async () => {
    const finder: EmailFinder = {
      id: "real",
      async findContacts({ companyDomain, signal }) {
        if (companyDomain === "slow.com") {
          return new Promise((_, reject) =>
            signal?.addEventListener("abort", () => reject(new Error("aborted"))),
          );
        }
        if (companyDomain === "broken.com") throw new Error("HTTP 500 with key=secret");
        return [];
      },
    };
    const { store, failed } = fakeStore([
      { ...company, id: "slow", domain: "slow.com" },
      { ...company, id: "broken", domain: "broken.com" },
      { ...company, id: "ok", domain: "ok.com" },
    ]);
    const summary = await runContactLookups({ finder, store, settings: { timeoutMs: 20 } });
    expect(failed).toEqual(["slow", "broken"]);
    expect(summary).toMatchObject({ failed: 2, notFound: 1, errors: ["timeout", "provider_error"] });
    expect(JSON.stringify(summary)).not.toContain("secret");
  });

  it("claims nothing when lookups are off but still moves expired jobs", async () => {
    const { store, calls } = fakeStore([company]);
    const summary = await runContactLookups({ finder: null, store });
    expect(calls).toEqual(["refresh", "known", "expire"]);
    expect(summary).toMatchObject({ provider: null, claimed: 0, expired: 3 });
  });

  it("keeps going when a housekeeping step fails", async () => {
    const { store } = fakeStore([company]);
    store.refreshStale = async () => {
      throw Object.assign(new Error("x"), { code: "57014" });
    };
    const summary = await runContactLookups({ finder: mockEmailFinder, store });
    expect(summary.errors).toEqual(["db_57014"]);
    expect(summary.claimed).toBe(1);
  });
});

describe("Supabase lookup store", () => {
  function client(responses: Record<string, unknown>, sent: Array<[string, unknown]>): RpcClient {
    return {
      rpc: async (fn, args) => {
        sent.push([fn, args]);
        const value = responses[fn];
        if (value instanceof Error) return { data: null, error: { code: "42883", message: "has a@b.com" } };
        return { data: value ?? null, error: null };
      },
    };
  }

  it("maps claims, contacts and results to the database functions", async () => {
    const sent: Array<[string, unknown]> = [];
    const store = createSupabaseLookupStore(
      client(
        {
          claim_contact_lookups: [{ id: "c1", name: "Acme", domain: "acme.com", role_hints: ["Dev", null] }],
          save_company_lookup: { stored: 1, valid: 1, status: "found" },
          apply_known_routes: 4,
        },
        sent,
      ),
    );
    expect(await store.claim(5, 200, 60)).toEqual([
      { id: "c1", name: "Acme", domain: "acme.com", roleHints: ["Dev"] },
    ]);
    expect(await store.applyKnownRoutes()).toBe(4);
    expect(
      await store.save("c1", [
        { email: "a@acme.com", emailStatus: "valid", source: "real", title: "Recruiter" },
      ]),
    ).toEqual({ stored: 1, valid: 1, status: "found" });
    await store.fail("c1");
    expect(sent).toEqual([
      ["claim_contact_lookups", { p_batch: 5, p_daily_cap: 200, p_retry_minutes: 60 }],
      ["apply_known_routes", undefined],
      [
        "save_company_lookup",
        {
          p_company_id: "c1",
          p_contacts: [
            {
              email: "a@acme.com",
              email_status: "valid",
              full_name: null,
              title: "Recruiter",
              source: "real",
              role_kind: null,
              verified_at: null,
              found_from: null,
            },
          ],
        },
      ],
      ["finalize_company_lookup", { p_company_id: "c1", p_status: "error" }],
    ]);
  });

  it("passes the database error code only", async () => {
    const store = createSupabaseLookupStore(client({ refresh_stale_lookups: new Error("x") }, []));
    const error = await store.refreshStale(30).catch((e: Error) => e);
    expect(error).toMatchObject({ code: "42883" });
    expect(String((error as Error).message)).not.toContain("a@b.com");
  });
});
