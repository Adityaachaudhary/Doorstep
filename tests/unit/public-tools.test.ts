import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  headers: new Map<string, string>([["x-forwarded-for", "203.0.113.9, 10.0.0.1"]]),
  configured: true,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => state.headers.get(k) ?? null }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: state.rpc }) }));
vi.mock("@/config/env", async (orig) => ({
  ...(await orig<typeof import("@/config/env")>()),
  isSupabaseConfigured: () => state.configured,
}));

import { profileFromText } from "@/lib/documents/text-profile";
import { findHiringList, HIRING_LISTS, safeWebsite } from "@/lib/hiring/lists";
import { COLD_EMAIL_TEMPLATES, COLD_EMAIL_TIPS } from "@/lib/marketing/cold-email-templates";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { publicAtsCheckAction } from "@/server/actions/ats-checker";
import { loadHiringList } from "@/server/services/public-tools";

const RESUME = `Asha Verma
asha.verma@example.test | +91 98765 43210 | Bengaluru

Summary
Backend engineer who builds payment systems in Go and PostgreSQL.

Experience
Senior Software Engineer, Example Pay — Jan 2021 - Present
- Cut payment API latency by 40% by moving hot reads to a cache.
- Led a team of four engineers through a database migration.
Software Engineer, Sample Labs 2018 - 2020
- Built the billing service used by 2,000 merchants.

Education
B.Tech Computer Science, Example Institute of Technology, 2018

Skills
Languages: Go, Python, SQL
PostgreSQL, Redis, Kubernetes

Projects
Ledger CLI
- A double-entry ledger for small shops.

Certifications
AWS Certified Developer`;

describe("profileFromText", () => {
  it("reads the usual sections with fixed rules", () => {
    const p = profileFromText(RESUME);
    expect(p.contact.name).toBe("Asha Verma");
    expect(p.contact.email).toBe("asha.verma@example.test");
    expect(p.contact.phone).toContain("98765");
    expect(p.summary).toContain("payment systems");
    expect(p.experience).toHaveLength(2);
    expect(p.experience[0]!.bullets).toHaveLength(2);
    expect(p.experience[0]!.title).not.toMatch(/2021|Present/);
    expect(p.education).toHaveLength(1);
    expect(p.skills).toEqual(
      expect.arrayContaining(["Go", "Python", "SQL", "PostgreSQL", "Redis", "Kubernetes"]),
    );
    expect(p.projects[0]!.name).toBe("Ledger CLI");
    expect(p.projects[0]!.description).toContain("double-entry");
    expect(p.certifications).toEqual(["AWS Certified Developer"]);
  });

  it("leaves fields empty when the text has none", () => {
    const p = profileFromText("just some words without any structure at all");
    expect(p.contact.email).toBe("");
    expect(p.contact.phone).toBe("");
    expect(p.experience).toEqual([]);
    expect(p.skills).toEqual([]);
  });

  it("does not take a short number as a phone", () => {
    expect(profileFromText("Name\nCall 12345 now").contact.phone).toBe("");
  });
});

describe("hiring lists", () => {
  it("have unique slugs and short windows", () => {
    const slugs = HIRING_LISTS.map((l) => l.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const l of HIRING_LISTS) expect(l.days).toBeLessThanOrEqual(30);
    expect(findHiringList("india-greenhouse-this-week")?.ats).toBe("greenhouse");
    expect(findHiringList("nope")).toBeNull();
  });

  it("only link to a plain https site", () => {
    expect(safeWebsite("https://example.test")).toBe("https://example.test");
    expect(safeWebsite("http://example.test")).toBeNull();
    expect(safeWebsite("https://example.test/careers?x=1")).toBeNull();
    expect(safeWebsite("javascript:alert(1)")).toBeNull();
    expect(safeWebsite("https://user@example.test")).toBeNull();
  });

  it("load names, counts and sites only, dropping unsafe links", async () => {
    state.rpc.mockResolvedValueOnce({
      data: [
        {
          company_name: "Acme",
          website: "https://acme.test",
          ats: "lever",
          country: "IN",
          job_count: 4,
          email: "x",
        },
        { company_name: "Bad", website: "http://bad.test", ats: "lever", country: "IN", job_count: 2 },
      ],
      error: null,
    });
    const rows = await loadHiringList(findHiringList("india-lever-this-week")!);
    expect(state.rpc).toHaveBeenCalledWith("hiring_list", {
      p_ats: "lever",
      p_country: "IN",
      p_days: 7,
      p_limit: 100,
    });
    expect(rows).toEqual([
      { name: "Acme", website: "https://acme.test", ats: "lever", country: "IN", jobCount: 4 },
    ]);
  });
});

describe("marketing content", () => {
  const text = JSON.stringify([COMPARISONS, COLD_EMAIL_TEMPLATES, COLD_EMAIL_TIPS]);

  it("has no prices, emoji or promises of results", () => {
    expect(text).not.toMatch(/[₹$€£]\s?\d/);
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(text).not.toMatch(/guarantee/i);
  });

  it("dates every comparison and links only https sources", () => {
    for (const c of COMPARISONS) {
      expect(c.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.chooseThem.length).toBeGreaterThan(0);
      for (const s of c.sources) expect(s.url).toMatch(/^https:\/\//);
    }
    expect(COMPARISONS.map((c) => c.slug)).toEqual(["backdoor", "nextgenapply", "naukri"]);
  });

  it("keeps templates short", () => {
    for (const t of COLD_EMAIL_TEMPLATES) expect(t.body.split(/\s+/).length).toBeLessThan(130);
  });
});

describe("publicAtsCheckAction", () => {
  beforeEach(() => {
    state.rpc.mockReset();
    state.configured = true;
    state.headers.set("x-forwarded-for", `203.0.113.${Math.floor(Math.random() * 250)}`);
  });

  it("scores pasted text and counts the use by a hashed address", async () => {
    state.rpc.mockResolvedValueOnce({ data: 2, error: null });
    const res = await publicAtsCheckAction({
      resume: RESUME,
      jobTitle: "Backend Engineer",
      jobDescription: "We need Go, PostgreSQL, Kafka and Kubernetes experience for payments.",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.left).toBe(2);
    expect(res.data.score).toBeGreaterThan(0);
    expect(res.data.report.keywords?.source).toBe("job");
    expect(res.data.report.suggestionsStatus).toBe("unavailable");
    const [fn, args] = state.rpc.mock.calls[0]!;
    expect(fn).toBe("use_public_tool");
    expect(args).toMatchObject({ p_tool: "ats_check", p_limit: 3, p_window_hours: 24 });
    expect(args.p_ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(args)).not.toContain("203.0.113");
  });

  it("refuses text too short to check without counting a use", async () => {
    const res = await publicAtsCheckAction({ resume: "hello" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("VALIDATION");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says so when the day's checks are used up", async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "public_tool_limited" } });
    const res = await publicAtsCheckAction({ resume: RESUME });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("RATE_LIMITED");
  });

  it("is off when Supabase is not configured", async () => {
    state.configured = false;
    const res = await publicAtsCheckAction({ resume: RESUME });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("FEATURE_DISABLED");
  });
});
