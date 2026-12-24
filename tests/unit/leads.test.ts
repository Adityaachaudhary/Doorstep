import { describe, expect, it } from "vitest";
import { LEADS } from "@/config/constants";
import { MockLLM } from "@/lib/ai/mock";
import { outreachDraftPrompt } from "@/lib/ai/prompts/outreach-draft";
import { structuredProfileSchema } from "@/lib/ai/schemas/profile";
import { pickLeadContact, type LeadContact } from "@/lib/leads/contact";
import {
  formatSignalDate,
  scoreLead,
  signalAgeDays,
  signalKindLabel,
  signalLine,
  type ScorableLead,
} from "@/lib/leads/score";
import { matchLeads, parseSearchInput, type SearchRunStore } from "@/lib/matching/run-search";
import { createSupabaseSearchStore } from "@/lib/matching/search-store";
import type { RpcClient } from "@/lib/jobs-sources/sync-store";
import { generateDraft, profileForPrompt, type DraftSource } from "@/lib/outreach/draft";
import { templateFollowup } from "@/lib/outreach/followup";

const NOW = new Date("2026-12-24T09:00:00Z");

const input = parseSearchInput({
  search_profile: {
    titles: ["Backend Engineer"],
    skills: ["Go", "Postgres", "Kubernetes"],
    keywords: [],
    locations: ["Bengaluru"],
    seniority: "mid",
    queries: [],
  },
  search_profile_ready: true,
  target_roles: ["Backend Engineer"],
  target_locations: ["Bengaluru"],
  work_modes: ["hybrid"],
  job_types: ["full_time"],
  experience_level: "mid",
})!;

const lead = (over: Partial<ScorableLead> = {}): ScorableLead => ({
  id: "l1",
  company: "Zeta Labs",
  description: "Zeta builds payments infrastructure in Go on Postgres, run on Kubernetes. Backend heavy.",
  location: "Bengaluru, India",
  tags: ["fintech"],
  signalKind: "funding",
  signalDate: "2026-12-20",
  validContacts: 2,
  minLoad: 0,
  ...over,
});

describe("lead scoring (T37)", () => {
  it("scores a lead on skills, roles, location and a fresh signal", () => {
    const result = scoreLead(lead(), input.profile, input.preferences, NOW)!;
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.reasons).toContain("Works with Go, Postgres, Kubernetes");
    expect(result.reasons).toContain("Location fits your preferences");
    expect(result.reasons).toContain("Few job seekers have written to them lately");
  });

  it("ranks a busy founder lower and hides a very busy one", () => {
    const quiet = scoreLead(lead(), input.profile, input.preferences, NOW)!;
    const busy = scoreLead(
      lead({ minLoad: LEADS.busyRecipientSends }),
      input.profile,
      input.preferences,
      NOW,
    )!;
    expect(quiet.score - busy.score).toBe(LEADS.busyPenalty);
    expect(busy.reasons).not.toContain("Few job seekers have written to them lately");
    expect(
      scoreLead(lead({ minLoad: LEADS.hiddenRecipientSends }), input.profile, input.preferences, NOW),
    ).toBeNull();
  });

  it("never offers a lead without a contact or with an old or bad signal date", () => {
    expect(scoreLead(lead({ validContacts: 0 }), input.profile, input.preferences, NOW)).toBeNull();
    expect(scoreLead(lead({ signalDate: "2026-10-01" }), input.profile, input.preferences, NOW)).toBeNull();
    expect(scoreLead(lead({ signalDate: "soon" }), input.profile, input.preferences, NOW)).toBeNull();
    expect(scoreLead(lead({ signalDate: "2027-02-01" }), input.profile, input.preferences, NOW)).toBeNull();
    expect(signalAgeDays("2026-10-25", NOW)).toBe(LEADS.maxSignalAgeDays);
    expect(
      scoreLead(lead({ signalDate: "2026-10-25" }), input.profile, input.preferences, NOW),
    ).not.toBeNull();
  });

  it("gives an unrelated company a low score", () => {
    const result = scoreLead(
      lead({ description: "A bakery chain.", tags: [], location: "Paris", signalDate: "2026-11-20" }),
      input.profile,
      input.preferences,
      NOW,
    )!;
    expect(result.score).toBeLessThan(LEADS.minMatchScore);
  });

  it("writes the signal with its date", () => {
    expect(formatSignalDate("2026-12-12")).toBe("12 Dec 2026");
    expect(formatSignalDate("2026-13-01")).toBe("");
    expect(signalLine("Raised a Series A.", "2026-12-12")).toBe("Raised a Series A (12 Dec 2026)");
    expect(signalKindLabel("yc_batch")).toBe("Y Combinator");
    expect(signalKindLabel("weird")).toBe("News");
  });
});

describe("lead contact (T37)", () => {
  const c = (id: string, over: Partial<LeadContact> = {}): LeadContact => ({
    id,
    email: `${id}@zeta.test`,
    emailStatus: "valid",
    fullName: id,
    title: "",
    load: 0,
    ...over,
  });

  it("prefers a founder, then avoids busy people, and never picks a very busy one", () => {
    expect(
      pickLeadContact([c("hr", { roleKind: "hiring" }), c("ceo", { roleKind: "founder" })], "Engineer")?.id,
    ).toBe("ceo");
    expect(
      pickLeadContact(
        [c("ceo", { roleKind: "founder", load: LEADS.busyRecipientSends }), c("cto", { roleKind: "leader" })],
        "Engineer",
      )?.id,
    ).toBe("cto");
    expect(
      pickLeadContact([c("ceo", { roleKind: "founder", load: LEADS.hiddenRecipientSends })], "Engineer"),
    ).toBeNull();
    expect(pickLeadContact([c("x", { emailStatus: "risky" })], "Engineer")).toBeNull();
  });
});

describe("lead matching in the search run (T37)", () => {
  function store(leads: ScorableLead[], fail = false) {
    const saved: Array<{ leadId: string; score: number; reasons: string[] }> = [];
    const s = {
      leadCandidates: async (age: number, limit: number) => {
        expect([age, limit]).toEqual([LEADS.maxSignalAgeDays, LEADS.candidateLimit]);
        if (fail) throw Object.assign(new Error("x"), { code: "57014" });
        return leads;
      },
      saveLeadMatches: async (_u: string, m: typeof saved) => {
        saved.push(...m);
        return m.length;
      },
    } as unknown as SearchRunStore;
    return { s, saved };
  }

  it("saves only leads above the minimum, best first", async () => {
    const { s, saved } = store([
      lead({ id: "weak", description: "A bakery.", tags: [], location: "Paris" }),
      lead({ id: "good" }),
      lead({ id: "busy", minLoad: LEADS.hiddenRecipientSends }),
    ]);
    const report = await matchLeads("u1", input, s, NOW);
    expect(report).toEqual({ candidates: 3, matched: 1, created: 1 });
    expect(saved.map((m) => m.leadId)).toEqual(["good"]);
  });

  it("reports a failure instead of failing the job search, and skips a store without leads", async () => {
    expect(await matchLeads("u1", input, store([], true).s, NOW)).toMatchObject({
      error: expect.any(String),
    });
    expect(await matchLeads("u1", input, {} as SearchRunStore, NOW)).toBeNull();
  });

  it("reads leads and saves matches through the database functions", async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const client: RpcClient = {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        if (fn === "lead_candidates") {
          return {
            data: [
              {
                id: "l9",
                company: "Zeta",
                description: "Go",
                location: null,
                tags: ["a", 3],
                signal_kind: "funding",
                signal_date: "2026-12-20",
                valid_contacts: 2,
                min_load: 1,
              },
              { id: "bad", signal_kind: "rumour", signal_date: "2026-12-20" },
            ],
            error: null,
          };
        }
        return { data: 1, error: null };
      },
    } as unknown as RpcClient;
    const s = createSupabaseSearchStore(client);
    const leads = await s.leadCandidates!(60, 10);
    expect(leads).toEqual([
      {
        id: "l9",
        company: "Zeta",
        description: "Go",
        location: null,
        tags: ["a"],
        signalKind: "funding",
        signalDate: "2026-12-20",
        validContacts: 2,
        minLoad: 1,
      },
    ]);
    await s.saveLeadMatches!("u1", [{ leadId: "l9", score: 70, reasons: ["r"] }]);
    expect(calls[1]).toEqual({
      fn: "save_lead_matches",
      args: { p_user_id: "u1", p_matches: [{ lead_id: "l9", score: 70, reasons: ["r"] }] },
    });
  });
});

describe("lead drafts (T37)", () => {
  const profile = structuredProfileSchema.parse({
    contact: { name: "Ravi K", email: "ravi@private.example" },
    experience: [{ company: "Acme", title: "Engineer", start: "2020", bullets: ["Built Go services"] }],
    skills: ["Go"],
  });
  const source: DraftSource = {
    candidateName: "Ravi K",
    resume: { text: "Ravi K. Engineer at Acme. Built Go services.", profile },
    linkedin: null,
    job: { title: "", company: "Zeta Labs", description: "Payments in Go." },
    contact: { name: "Mia Chen", title: "CEO" },
    lead: { signal: "Raised a Series A (12 Dec 2026)", targetRoles: ["Backend Engineer"] },
  };

  it("opens with the dated signal and does not claim an open role", () => {
    const prompt = outreachDraftPrompt.build({
      candidateName: "Ravi K",
      candidateJson: profileForPrompt(profile),
      linkedinJson: "",
      job: source.job,
      contact: source.contact,
      lead: source.lead,
    });
    expect(prompt).toContain('<data name="company_news">\nRaised a Series A (12 Dec 2026)\n</data>');
    expect(prompt).toContain('<data name="company_description">');
    expect(prompt).not.toContain('<data name="job_description">');
    expect(prompt).toContain("Do not say or suggest the company has an open role.");
    expect(prompt).toContain('"Backend Engineer"');
    expect(prompt).not.toContain("ravi@private.example");
    expect(outreachDraftPrompt.version).toBe(2);
  });

  it("treats the signal's numbers and the target role as known facts", async () => {
    const llm = new MockLLM({
      json: [
        {
          subject: "Backend Engineer, Zeta Labs",
          body: "Hi Mia,\n\nCongratulations on the Series A on 12 Dec 2026. I built Go services at Acme and raised uptime to 99.9%.\n\nRavi K",
        },
      ],
    });
    const draft = await generateDraft(llm, source);
    expect(draft.flags.items.map((f) => f.value)).toEqual(["99.9"]);
  });

  it("writes a follow-up about the company when there is no job title", () => {
    const text = templateFollowup({
      step: 1,
      jobTitle: "",
      company: "Zeta Labs",
      contactName: "Mia Chen",
      candidateName: "Ravi K",
    });
    expect(text).toContain("working with you at Zeta Labs");
    expect(text).not.toContain("the  role");
  });
});
