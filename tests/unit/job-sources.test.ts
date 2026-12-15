import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { JobBoard } from "@/config/job-boards";
import { adzunaParams, createAdzunaSource, normalizeAdzunaResult } from "@/lib/jobs-sources/adzuna";
import { dedupeJobs } from "@/lib/jobs-sources/dedupe";
import { createGreenhouseSource, normalizeGreenhouseJob } from "@/lib/jobs-sources/greenhouse";
import { failureReason, getJson, httpsUrl, SourceHttpError } from "@/lib/jobs-sources/http";
import { createLeverSource, normalizeLeverPosting } from "@/lib/jobs-sources/lever";
import { decodeHtmlEntities, dedupeHash, htmlToText } from "@/lib/jobs-sources/normalize";
import { buildSources } from "@/lib/jobs-sources/registry";
import type { NormalizedJob } from "@/lib/jobs-sources/types";

const FIX = join(process.cwd(), "tests", "fixtures", "job-sources");
const load = (name: string) => JSON.parse(readFileSync(join(FIX, name), "utf8")) as unknown;
const noWait = async () => {};

/** A fetch stand-in that answers from a queue and records each request. */
function fakeFetch(answers: Array<{ status: number; body?: unknown } | Error>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    const next = answers.shift() ?? { status: 500 };
    if (next instanceof Error) throw next;
    return new Response(next.body === undefined ? "" : JSON.stringify(next.body), { status: next.status });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const http = (impl: typeof fetch) => ({
  userAgent: "Doorstep/1.0 (job search; +https://app.test)",
  fetchImpl: impl,
  wait: noWait,
});

const GROWW: JobBoard = { token: "groww", company: "Groww", domain: "groww.in" };
const CRED: JobBoard = { token: "cred", company: "CRED", domain: "cred.club" };

describe("normalisation helpers", () => {
  it("decodes entities once and turns HTML into readable text", () => {
    expect(decodeHtmlEntities("&lt;p&gt;Tom &amp;amp; Jerry &#8217;s &#x2014; ok&lt;/p&gt;")).toBe(
      `<p>Tom &amp; Jerry ${String.fromCharCode(8217)}s ${String.fromCharCode(0x2014)} ok</p>`,
    );
    const text = htmlToText(
      "<div><strong>Role</strong></div><ul><li>SQL</li><li>Python</li></ul><script>x()</script>",
    );
    expect(text).toBe("Role\n\n- SQL\n\n- Python");
    expect(text).not.toContain("x()");
  });

  it("keeps only https links", () => {
    expect(httpsUrl("https://jobs.lever.co/x/1")).toBe("https://jobs.lever.co/x/1");
    expect(httpsUrl("http://example.com")).toBeNull();
    expect(httpsUrl("javascript:alert(1)")).toBeNull();
    expect(httpsUrl(42)).toBeNull();
  });
});

describe("Greenhouse", () => {
  const body = load("greenhouse-groww.json") as { jobs: unknown[] };

  it("normalises a recorded posting", () => {
    const job = normalizeGreenhouseJob(body.jobs[0], GROWW)!;
    expect(job).toMatchObject({
      source: "greenhouse",
      sourceKind: "ats_public",
      sourceJobId: "4970739101",
      title: "Assistant Manager - Internal Audit",
      companyName: "Groww",
      companyDomain: "groww.in",
      location: "Bengaluru-VTP, India",
      applyUrl: "https://job-boards.eu.greenhouse.io/groww/jobs/4970739101",
      raw: { board: "groww", id: "4970739101" },
    });
    expect(job.postedAt?.toISOString()).toBe(new Date("2026-09-14T03:49:28-04:00").toISOString());
    expect(job.description).toContain("About Groww");
    // The escaped HTML is decoded and stripped: no tags or entities left.
    expect(job.description).not.toMatch(/<\/?(div|p|strong)|&lt;|&amp;/);
  });

  it("rejects postings without a title or with a non-https link", () => {
    const first = body.jobs[0] as Record<string, unknown>;
    expect(normalizeGreenhouseJob({ ...first, title: "" }, GROWW)).toBeNull();
    expect(normalizeGreenhouseJob({ ...first, absolute_url: "http://x.test/1" }, GROWW)).toBeNull();
  });

  it("crawls one board per call with an honest user agent, and moves to the next board", async () => {
    const { impl, calls } = fakeFetch([
      { status: 200, body },
      { status: 200, body: { jobs: [] } },
    ]);
    const source = createGreenhouseSource({
      boards: [GROWW, { token: "stripe", company: "Stripe" }],
      http: http(impl),
    });
    const first = await source.crawl!({});
    expect(first.jobs).toHaveLength(2);
    expect(first.nextCursor).toBe("1");
    expect(calls[0]!.url).toBe("https://boards-api.greenhouse.io/v1/boards/groww/jobs?content=true");
    expect(calls[0]!.headers["User-Agent"]).toMatch(/^Doorstep\/1\.0/);
    const second = await source.crawl!({ cursor: first.nextCursor });
    expect(first.completedScope).toBe("groww");
    expect(second).toEqual({ jobs: [], nextCursor: undefined, completedScope: "stripe" });
  });

  it("skips a removed board without stopping the crawl", async () => {
    const { impl, calls } = fakeFetch([{ status: 404 }]);
    const source = createGreenhouseSource({ boards: [GROWW, CRED], http: http(impl) });
    const page = await source.crawl!({});
    expect(page).toEqual({ jobs: [], nextCursor: "1", errors: 1, errorSummary: ["board groww: http_404"] });
    expect(calls).toHaveLength(1); // 404 is not retried
  });
});

describe("Lever", () => {
  const body = load("lever-cred.json") as unknown[];

  it("normalises a recorded posting", () => {
    const job = normalizeLeverPosting(body[0], CRED)!;
    expect(job).toMatchObject({
      source: "lever",
      sourceKind: "ats_public",
      sourceJobId: "af4cc539-ea8b-4405-8067-2d7d729c9759",
      title: "area collections manager chennai- flows",
      companyName: "CRED",
      location: "tamil nadu",
      country: "IN",
      workMode: "onsite",
      jobType: "full_time",
      applyUrl: "https://jobs.lever.co/cred/af4cc539-ea8b-4405-8067-2d7d729c9759",
    });
    expect(job.postedAt?.getTime()).toBe(1787308401605);
    expect(job.description).toContain("prefr");
    expect(job.description).toContain("what will you do:");
    expect(job.description).not.toMatch(/<li|<div/);
  });

  it("decodes entities left in the plain-text fields", () => {
    const posting = {
      ...(body[0] as object),
      descriptionPlain: "Sales &amp; Marketing",
      lists: [],
      additionalPlain: "R&amp;D",
    };
    expect(normalizeLeverPosting(posting, CRED)!.description).toBe(
      ["Sales & Marketing", "", "R&D"].join(String.fromCharCode(10)),
    );
  });

  it("pages through a large board, then moves on", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ ...(body[0] as object), id: `id-${i}` }));
    const { impl, calls } = fakeFetch([
      { status: 200, body: full },
      { status: 200, body: body },
    ]);
    const source = createLeverSource({
      boards: [CRED, { token: "paytm", company: "Paytm", region: "eu" }],
      http: http(impl),
    });
    const first = await source.crawl!({});
    expect(first.jobs).toHaveLength(100);
    expect(first.nextCursor).toBe("0:100");
    expect(first.completedScope).toBeUndefined(); // board not finished yet
    const second = await source.crawl!({ cursor: first.nextCursor });
    expect(second.nextCursor).toBe("1:0");
    expect(second.completedScope).toBe("cred");
    expect(second.jobs[0]!.raw).toEqual({ board: "cred", id: expect.any(String) });
    expect(calls[1]!.url).toBe("https://api.lever.co/v0/postings/cred?mode=json&skip=100&limit=100");
    const { impl: eu, calls: euCalls } = fakeFetch([{ status: 200, body: [] }]);
    await createLeverSource({
      boards: [CRED, { token: "paytm", company: "Paytm", region: "eu" }],
      http: http(eu),
    }).crawl!({ cursor: "1:0" });
    expect(euCalls[0]!.url).toContain("https://api.eu.lever.co/v0/postings/paytm");
  });
});

describe("Adzuna", () => {
  const body = load("adzuna-search.json") as { results: unknown[] };

  it("normalises results, strips highlight tags and drops non-https links", () => {
    const job = normalizeAdzunaResult(body.results[0], "in")!;
    expect(job).toMatchObject({
      source: "adzuna",
      sourceKind: "api",
      sourceJobId: "4123456789",
      title: "Data Analyst - Remote",
      companyName: "Fabrikam Foods",
      location: "Bengaluru, Karnataka",
      country: "IN",
      workMode: "remote",
      jobType: "full_time",
    });
    expect(job.description).toBe(
      "We need a data analyst who writes SQL and builds dashboards in Power BI & Excel...",
    );
    expect(normalizeAdzunaResult(body.results[1], "in")).toBeNull();
  });

  it("builds the search from the query; Remote is a keyword, not a place", () => {
    const params = adzunaParams(
      { keywords: ["data analyst"], locations: ["Remote"], postedWithinDays: 14 },
      "id",
      "key",
    );
    expect(params.get("what")).toBe("data analyst remote");
    expect(params.get("where")).toBeNull();
    expect(params.get("max_days_old")).toBe("14");
    const city = adzunaParams({ keywords: ["data analyst"], locations: ["Remote", "Pune"] }, "id", "key");
    expect(city.get("where")).toBe("Pune");
    expect(city.get("what")).toBe("data analyst");
  });

  it("searches page by page and stops at the page limit", async () => {
    const many = {
      count: 500,
      results: Array.from({ length: 50 }, (_, i) => ({ ...(body.results[0] as object), id: i })),
    };
    const { impl, calls } = fakeFetch([{ status: 200, body: many }]);
    const source = createAdzunaSource({ appId: "id", appKey: "key", countries: ["in"], http: http(impl) });
    const page = await source.search!({ keywords: ["analyst"], locations: [] });
    expect(page.jobs).toHaveLength(50);
    expect(page.nextCursor).toBe("0:2");
    expect(calls[0]!.url).toMatch(/^https:\/\/api\.adzuna\.com\/v1\/api\/jobs\/in\/search\/1\?/);
    expect(await source.search!({ keywords: ["analyst"], locations: [] }, "0:4")).toEqual({ jobs: [] });
  });
});

describe("HTTP behaviour", () => {
  it("retries 429 and 5xx with backoff, at most three tries", async () => {
    const { impl, calls } = fakeFetch([
      { status: 429 },
      { status: 503 },
      { status: 200, body: { ok: true } },
    ]);
    const waits: number[] = [];
    const result = await getJson("test", "https://x.test", {
      userAgent: "t",
      fetchImpl: impl,
      wait: async (ms) => {
        waits.push(ms);
      },
    });
    expect(result).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([2000, 4000]);

    const failing = fakeFetch([{ status: 500 }, { status: 500 }, { status: 500 }, { status: 200, body: {} }]);
    await expect(
      getJson("test", "https://x.test", { userAgent: "t", fetchImpl: failing.impl, wait: noWait }),
    ).rejects.toBeInstanceOf(SourceHttpError);
    expect(failing.calls).toHaveLength(3);
  });

  it("times out a hanging request", async () => {
    const hanging = (() => new Promise(() => {})) as unknown as typeof fetch;
    const error = await getJson("test", "https://x.test", {
      userAgent: "t",
      fetchImpl: hanging,
      timeoutMs: 20,
    }).catch((e) => e);
    expect(failureReason(error)).toBe("timeout");
  });
});

describe("dedupe across sources", () => {
  const base: NormalizedJob = {
    source: "adzuna",
    sourceKind: "api",
    sourceJobId: "a1",
    title: "Data Analyst",
    companyName: "Groww",
    location: "Bengaluru, India",
    description: "Short snippet",
    applyUrl: "https://www.adzuna.in/land/ad/1",
    postedAt: new Date("2026-12-01"),
    country: "IN",
    raw: {},
  };

  it("merges the same job, preferring the employer's board and keeping known details", async () => {
    const board: NormalizedJob = {
      ...base,
      source: "greenhouse",
      sourceKind: "ats_public",
      sourceJobId: "g1",
      title: "  data   ANALYST ",
      description: "Full description from the employer",
      applyUrl: "https://job-boards.greenhouse.io/groww/jobs/1",
      postedAt: new Date("2026-12-03"),
      country: undefined,
    };
    const other = { ...base, sourceJobId: "a2", title: "Product Analyst" };
    const merged = await dedupeJobs([base, board, other]);
    expect(merged).toHaveLength(2);
    const winner = merged.find((j) => j.source === "greenhouse")!;
    expect(winner.applyUrl).toBe("https://job-boards.greenhouse.io/groww/jobs/1");
    expect(winner.country).toBe("IN");
    expect(winner.postedAt?.toISOString()).toBe(new Date("2026-12-01").toISOString());
    expect(winner.dedupeHash).toBe(await dedupeHash(base));
  });
});

describe("registry", () => {
  const httpOpts = { userAgent: "t" };

  it("builds only the enabled sources and skips Adzuna without keys", () => {
    const ids = (enabled: string, keys = false) =>
      buildSources(
        {
          JOB_SOURCES_ENABLED: enabled,
          ADZUNA_APP_ID: keys ? "id" : undefined,
          ADZUNA_APP_KEY: keys ? "key" : undefined,
          ADZUNA_COUNTRY: "in",
        },
        httpOpts,
      ).map((s) => s.id);
    expect(ids("greenhouse, lever")).toEqual(["greenhouse", "lever"]);
    expect(ids("greenhouse,adzuna")).toEqual(["greenhouse"]);
    expect(ids("greenhouse,adzuna", true)).toEqual(["greenhouse", "adzuna"]);
    expect(ids("linkedin,unknown,greenhouse,greenhouse")).toEqual(["greenhouse"]);
    expect(ids("")).toEqual([]);
  });

  it("crawl sources crawl and search sources search", () => {
    const [gh, lv, az] = buildSources(
      {
        JOB_SOURCES_ENABLED: "greenhouse,lever,adzuna",
        ADZUNA_APP_ID: "i",
        ADZUNA_APP_KEY: "k",
        ADZUNA_COUNTRY: "in",
      },
      httpOpts,
    );
    expect(gh!.crawl && !gh!.search).toBeTruthy();
    expect(lv!.crawl && !lv!.search).toBeTruthy();
    expect(az!.search && !az!.crawl).toBeTruthy();
  });
});
