import { describe, expect, it } from "vitest";
import { buildLeadFeeds, leadFeedTerms, parseList } from "@/lib/leads/feeds/catalog";
import { createHnLeadFeed, parseHnLead, writtenByFounder } from "@/lib/leads/feeds/hn";
import { NEWS_SITES, newsSignals, parseFundingHeadline, parseRssItems } from "@/lib/leads/feeds/news";
import { parseProductHuntLaunches } from "@/lib/leads/feeds/producthunt";
import type { LeadFeed, LeadSignal } from "@/lib/leads/feeds/types";
import { isoDay, oneLine } from "@/lib/leads/feeds/types";
import { parseYcLeads } from "@/lib/leads/feeds/yc";
import { keepSignal, mergeSignals, refreshLeads, type LeadIngestStore } from "@/lib/leads/ingest";
import { createSupabaseLeadIngestStore, toLeadPayload } from "@/lib/leads/ingest-store";

const NOW = new Date("2026-12-24T10:00:00Z");
const http = { userAgent: "Doorstep/test", wait: async () => {} };
const day = (offset: number) => new Date(NOW.getTime() - offset * 86_400_000).toISOString().slice(0, 10);

function signal(over: Partial<LeadSignal> = {}): LeadSignal {
  return {
    companyName: "Acme",
    domain: "acme.io",
    kind: "funding",
    date: day(3),
    summary: "Raised a $3M seed round",
    sourceUrl: "https://news.example/acme",
    source: "yc",
    ...over,
  };
}

describe("feed terms (T38)", () => {
  it("every feed records where and when its terms were read", () => {
    const all = leadFeedTerms();
    expect(all.map((t) => t.id)).toEqual(["yc", "hn", "news:inc42", "news:entrackr", "producthunt"]);
    for (const { terms } of all) {
      expect(terms.url).toMatch(/^https:\/\//);
      expect(terms.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(terms.summary.length).toBeGreaterThan(20);
    }
  });

  it("news sites and Product Hunt do not run: their terms forbid it without written permission", () => {
    const built = buildLeadFeeds({
      enabled: ["yc", "hn", "news", "producthunt", "nope"],
      newsSites: ["inc42", "entrackr"],
      productHuntToken: "token",
      http,
    });
    expect(built.feeds.map((f) => f.id)).toEqual(["yc", "hn"]);
    expect(built.skipped).toEqual([
      { id: "news:inc42", reason: "terms_not_allowed" },
      { id: "news:entrackr", reason: "terms_not_allowed" },
      { id: "producthunt", reason: "terms_not_allowed" },
      { id: "nope", reason: "unknown" },
    ]);
  });

  it("nothing runs unless listed", () => {
    expect(buildLeadFeeds({ enabled: parseList(undefined), http }).feeds).toEqual([]);
    expect(parseList(" YC, hn ,,")).toEqual(["yc", "hn"]);
  });
});

describe("YC directory feed", () => {
  const launched = Math.floor(Date.parse("2026-12-01T00:00:00Z") / 1000);
  it("turns hiring YC companies into dated, linked batch signals", () => {
    const [s, ...rest] = parseYcLeads([
      {
        name: "Mintly",
        website: "https://www.mintly.in/",
        url: "https://www.ycombinator.com/companies/mintly",
        one_liner: "Payroll for Indian startups",
        all_locations: "Bengaluru, KA, India",
        tags: ["Fintech", "Payroll"],
        industries: ["Fintech"],
        batch: "Fall 2026",
        launched_at: launched,
        isHiring: true,
        status: "Active",
        founders: [{ full_name: "Asha Rao", title: "CEO" }, { full_name: "" }],
      },
      {
        name: "No date",
        website: "https://nodate.io",
        url: "https://www.ycombinator.com/companies/x",
        batch: "Fall 2026",
      },
      { name: "No link", website: "https://nolink.io", batch: "Fall 2026", launched_at: launched },
      {
        name: "Inactive",
        website: "https://gone.io",
        url: "https://www.ycombinator.com/companies/g",
        batch: "W10",
        launched_at: launched,
        status: "Inactive",
      },
    ]);
    expect(rest).toEqual([]);
    expect(s).toMatchObject({
      companyName: "Mintly",
      domain: "mintly.in",
      kind: "yc_batch",
      date: "2026-12-01",
      summary: "In Y Combinator's Fall 2026 batch and hiring",
      sourceUrl: "https://www.ycombinator.com/companies/mintly",
      source: "yc",
      location: "Bengaluru, KA, India",
      tags: ["Fintech", "Payroll"],
      founders: [{ name: "Asha Rao", title: "CEO" }],
    });
  });

  it("ignores a body that is not a list", () => {
    expect(parseYcLeads({ error: true })).toEqual([]);
  });
});

describe("Hacker News founder posts feed", () => {
  const post = (id: string, html: string, parent = 100) => ({
    objectID: id,
    parent_id: parent,
    created_at: "2026-12-02T15:00:00Z",
    comment_text: html,
  });

  it("knows when the author is a founder", () => {
    expect(writtenByFounder("I'm the founder and I read every email.")).toBe(true);
    expect(writtenByFounder("We are the two co-founders of Acme.")).toBe(true);
    expect(writtenByFounder("Questions?\n- Ana, CTO")).toBe(true);
    expect(writtenByFounder("You will work directly with the founders.")).toBe(false);
    expect(writtenByFounder("Founding engineer wanted")).toBe(false);
  });

  it("keeps top-level founder posts that link the company site", () => {
    const keep = parseHnLead(
      post(
        "9001",
        "Acme | Founding Engineer | Remote (India) | https:&#x2F;&#x2F;acme.io<p>I&#x27;m the founder. We build payroll.",
      ),
      100,
    );
    expect(keep).toMatchObject({
      companyName: "Acme",
      domain: "acme.io",
      kind: "hiring_post",
      date: "2026-12-02",
      sourceUrl: "https://news.ycombinator.com/item?id=9001",
      source: "hn",
      summary: 'A founder posted on Hacker News "Who is hiring?": Founding Engineer',
    });
    expect(
      parseHnLead(post("1", "Acme | Engineer | Remote | https://acme.io<p>Recruiter here."), 100),
    ).toBeNull();
    expect(parseHnLead(post("2", "Acme | Engineer | Remote<p>I'm the founder, no link."), 100)).toBeNull();
    expect(parseHnLead(post("3", "Acme | Engineer | https://acme.io<p>I'm the CEO.", 55), 100)).toBeNull();
  });

  it("reads the newest thread through the API", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      const body = url.includes("author_whoishiring")
        ? { hits: [{ objectID: "100", title: "Ask HN: Who is hiring? (December 2026)" }] }
        : {
            nbPages: 1,
            hits: [post("9001", "Acme | Engineer | Remote | https://acme.io<p>I am the founder.")],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await createHnLeadFeed({ http: { ...http, fetchImpl } }).fetch(NOW);
    expect(result.errors).toEqual([]);
    expect(result.signals.map((s) => s.domain)).toEqual(["acme.io"]);
    expect(calls).toHaveLength(2);
  });
});

describe("funding news feed", () => {
  it("reads funding rounds from headlines", () => {
    expect(parseFundingHeadline("Zepto Raises $450 Mn In Series G Round")).toEqual({
      company: "Zepto",
      round: "$450 Mn In Series G Round",
    });
    expect(parseFundingHeadline("Fintech startup Jar bags Rs 50 Cr from Tiger")).toEqual({
      company: "Jar",
      round: "Rs 50 Cr from Tiger",
    });
    expect(parseFundingHeadline("Exclusive: Kuku FM secures funding led by Granite")?.company).toBe(
      "Kuku FM",
    );
    expect(parseFundingHeadline("Why Indian SaaS is booming")).toBeNull();
    expect(parseFundingHeadline("Zepto raises questions about dark stores")).toBeNull();
  });

  it("parses RSS items and keeps only funding headlines with a date and an https link", () => {
    const xml = `<?xml version="1.0"?><rss><channel>
      <item><title><![CDATA[Zepto Raises $450 Mn In Series G]]></title><link>https://news.example/zepto</link>
        <pubDate>Mon, 21 Dec 2026 09:00:00 +0530</pubDate></item>
      <item><title>Opinion: the year in SaaS</title><link>https://news.example/op</link><pubDate>Mon, 21 Dec 2026 09:00:00 +0530</pubDate></item>
      <item><title>Jar bags $10M seed</title><link>http://news.example/jar</link><pubDate>Mon, 21 Dec 2026 09:00:00 +0530</pubDate></item>
    </channel></rss>`;
    const items = parseRssItems(xml);
    expect(items).toHaveLength(3);
    const signals = newsSignals(NEWS_SITES[0]!, items);
    expect(signals).toEqual([
      {
        companyName: "Zepto",
        kind: "funding",
        date: "2026-12-21",
        summary: "Raised $450 Mn In Series G (Inc42)",
        sourceUrl: "https://news.example/zepto",
        source: "news:inc42",
      },
    ]);
  });
});

describe("Product Hunt feed", () => {
  it("turns launches into dated signals with makers' names only", () => {
    const signals = parseProductHuntLaunches({
      data: {
        posts: {
          edges: [
            {
              node: {
                name: "Ledgerly",
                tagline: "Books for freelancers",
                url: "https://www.producthunt.com/posts/ledgerly",
                createdAt: "2026-12-20T08:01:00Z",
                topics: { edges: [{ node: { name: "Fintech" } }] },
                makers: [{ name: "Ravi K", headline: "Founder" }, { name: "[REDACTED]" }],
              },
            },
            { node: { name: "No date", url: "https://www.producthunt.com/posts/x" } },
          ],
        },
      },
    });
    expect(signals).toEqual([
      {
        companyName: "Ledgerly",
        kind: "launch",
        date: "2026-12-20",
        summary: "Launched Ledgerly on Product Hunt: Books for freelancers",
        sourceUrl: "https://www.producthunt.com/posts/ledgerly",
        source: "producthunt",
        description: "Books for freelancers",
        tags: ["Fintech"],
        founders: [{ name: "Ravi K", title: "Founder" }],
      },
    ]);
  });
});

describe("refreshLeads", () => {
  it("keeps only dated, recent, linked signals", () => {
    expect(keepSignal(signal(), NOW)).toBe(true);
    expect(keepSignal(signal({ date: day(60) }), NOW)).toBe(true);
    expect(keepSignal(signal({ date: day(61) }), NOW)).toBe(false);
    expect(keepSignal(signal({ date: day(-2) }), NOW)).toBe(false);
    expect(keepSignal(signal({ date: "" }), NOW)).toBe(false);
    expect(keepSignal(signal({ sourceUrl: "http://x.io/a" }), NOW)).toBe(false);
    expect(keepSignal(signal({ summary: "two\nlines" }), NOW)).toBe(false);
  });

  it("merges the same company from two feeds into the newest signal", () => {
    const merged = mergeSignals([
      signal({ source: "yc", kind: "yc_batch", date: day(20), description: "Payroll", tags: ["Fintech"] }),
      signal({ source: "hn", kind: "hiring_post", date: day(2), domain: "ACME.io" }),
      signal({ companyName: "Other", domain: undefined }),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      source: "hn",
      kind: "hiring_post",
      description: "Payroll",
      tags: ["Fintech"],
    });
  });

  it("runs every allowed feed, skips old signals, saves in chunks and survives a failing feed", async () => {
    const feed = (id: string, signals: LeadSignal[], allowedOn: string | null = "2026-12-24"): LeadFeed => ({
      id,
      terms: { url: "https://x.io", readOn: "2026-12-24", summary: "test terms", allowedOn },
      fetch: async () => ({ signals, errors: [] }),
    });
    const broken: LeadFeed = { ...feed("broken", []), fetch: async () => Promise.reject(new Error("boom")) };
    const saved: LeadSignal[][] = [];
    const store: LeadIngestStore = {
      ingest: async (s) => {
        saved.push(s);
        return { saved: s.length, skipped: 0 };
      },
    };
    const summary = await refreshLeads({
      feeds: [
        feed("yc", [
          signal({ domain: "a.io" }),
          signal({ domain: "b.io" }),
          signal({ domain: "old.io", date: day(90) }),
        ]),
        broken,
        feed("producthunt", [signal({ domain: "c.io" })], null),
        feed("hn", [signal({ domain: "a.io", date: day(1) })]),
      ],
      store,
      now: NOW,
      chunkSize: 1,
    });
    expect(summary.feeds).toEqual([
      { id: "yc", fetched: 3, kept: 2, errors: [] },
      { id: "broken", fetched: 0, kept: 0, errors: ["feed_failed"] },
      { id: "producthunt", fetched: 0, kept: 0, errors: ["terms_not_allowed"] },
      { id: "hn", fetched: 1, kept: 1, errors: [] },
    ]);
    expect(saved).toHaveLength(2);
    expect(summary.saved).toBe(2);
    expect(saved.flat().find((s) => s.domain === "a.io")?.date).toBe(day(1));
  });

  it("sends snake_case rows to ingest_company_leads", async () => {
    const calls: Array<{ fn: string; args: unknown }> = [];
    const store = createSupabaseLeadIngestStore({
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return { data: [{ saved: 1, skipped: 0 }], error: null };
      },
    });
    expect(await store.ingest([signal()])).toEqual({ saved: 1, skipped: 0 });
    expect(await store.ingest([])).toEqual({ saved: 0, skipped: 0 });
    expect(calls).toEqual([{ fn: "ingest_company_leads", args: { p_leads: [toLeadPayload(signal())] } }]);
    expect(toLeadPayload(signal())).toMatchObject({
      company_name: "Acme",
      signal_kind: "funding",
      tags: [],
      founders: [],
    });
  });
});

describe("feed helpers", () => {
  it("formats dates and lines", () => {
    expect(isoDay("Mon, 21 Dec 2026 23:30:00 -0500")).toBe("2026-12-22");
    expect(isoDay("nope")).toBeNull();
    expect(oneLine("a\n b   c")).toBe("a b c");
    expect(oneLine("word ".repeat(60)).length).toBeLessThanOrEqual(200);
  });
});
