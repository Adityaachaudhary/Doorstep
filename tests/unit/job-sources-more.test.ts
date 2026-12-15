import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { JobBoard } from "@/config/job-boards";
import { adzunaCountries, createAdzunaSource, parseCountries } from "@/lib/jobs-sources/adzuna";
import { createAshbySource, normalizeAshbyJob } from "@/lib/jobs-sources/ashby";
import { buildSourceList, SOURCE_IDS } from "@/lib/jobs-sources/catalog";
import {
  createHackerNewsSource,
  hnText,
  normalizeHnComment,
  parseHnHeader,
} from "@/lib/jobs-sources/hackernews";
import { createHimalayasSource, normalizeHimalayasJob } from "@/lib/jobs-sources/himalayas";
import { createKekaSource, normalizeKekaJob } from "@/lib/jobs-sources/keka";
import { countryCode, domainOf } from "@/lib/jobs-sources/normalize";
import { createRemoteOkSource, normalizeRemoteOkJob } from "@/lib/jobs-sources/remoteok";
import {
  createSmartRecruitersSource,
  normalizeSmartRecruitersPosting,
  smartRecruitersText,
} from "@/lib/jobs-sources/smartrecruiters";
import { createWorkableSource, normalizeWorkableJob } from "@/lib/jobs-sources/workable";

/** Tests for the sources added in T34. Fixtures are trimmed copies of real responses (2026-12-15). */

const FIX = join(process.cwd(), "tests", "fixtures", "job-sources");
const load = (name: string) => JSON.parse(readFileSync(join(FIX, name), "utf8")) as unknown;

function fakeFetch(answers: Array<{ status: number; body?: unknown } | Error>) {
  const calls: string[] = [];
  const impl = vi.fn(async (url: string | URL | Request) => {
    calls.push(String(url));
    const next = answers.shift() ?? { status: 500 };
    if (next instanceof Error) throw next;
    return new Response(next.body === undefined ? "" : JSON.stringify(next.body), { status: next.status });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const http = (impl: typeof fetch) => ({
  userAgent: "Doorstep/1.0 (test)",
  fetchImpl: impl,
  wait: async () => {},
});

const RAMP: JobBoard = { token: "ramp", company: "Ramp", domain: "ramp.com" };
const HF: JobBoard = { token: "huggingface", company: "Hugging Face", domain: "huggingface.co" };
const BOSCH: JobBoard = { token: "BoschGroup", company: "Bosch", domain: "bosch.com" };
const KEKA: JobBoard = {
  token: "hr",
  company: "Keka",
  domain: "keka.com",
  portal: "24040a7e-a7c5-47a5-9cd5-019962c66385",
};

describe("country and domain helpers", () => {
  it("maps country names and codes, and refuses unknown names", () => {
    expect(countryCode("India")).toBe("IN");
    expect(countryCode("USA")).toBe("US");
    expect(countryCode("United Kingdom")).toBe("GB");
    expect(countryCode("de")).toBe("DE");
    expect(countryCode("Atlantis")).toBeUndefined();
    expect(countryCode(undefined)).toBeUndefined();
  });

  it("reads the host of a link", () => {
    expect(domainOf("https://www.acme.io/jobs?x=1")).toBe("acme.io");
    expect(domainOf("javascript:alert(1)")).toBeUndefined();
    expect(domainOf("not a url")).toBeUndefined();
  });
});

describe("Ashby", () => {
  const body = load("ashby-ramp.json") as { jobs: unknown[] };

  it("normalises a real posting", () => {
    const job = normalizeAshbyJob(body.jobs[0], RAMP)!;
    expect(job).toMatchObject({
      source: "ashby",
      sourceKind: "ats_public",
      title: "Software Engineer, Security, Cloud",
      companyName: "Ramp",
      companyDomain: "ramp.com",
      country: "US",
      workMode: "hybrid",
      jobType: "full_time",
      applyUrl: "https://jobs.ashbyhq.com/ramp/34413f8d-26bf-4bbc-8ade-eb309a0e2245",
    });
    expect(job.location).toContain("New York");
    expect(job.location).toContain("Remote (Canada)");
    expect(job.description.length).toBeGreaterThan(50);
    expect(job.postedAt?.toISOString()).toBe("2026-04-07T17:12:35.753Z");
    expect(job.raw).toEqual({ board: "ramp", id: "34413f8d-26bf-4bbc-8ade-eb309a0e2245" });
  });

  it("skips unlisted postings and bad links", () => {
    expect(normalizeAshbyJob(body.jobs[2], RAMP)).toBeNull();
    expect(normalizeAshbyJob({ id: "1", title: "X", jobUrl: "http://x.test" }, RAMP)).toBeNull();
  });

  it("crawls one board per call and isolates a failing board", async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body }, { status: 404 }]);
    const source = createAshbySource({
      boards: [RAMP, { token: "gone", company: "Gone" }],
      http: http(impl),
    });
    const first = await source.crawl!({});
    expect(first.jobs).toHaveLength(2);
    expect(first.nextCursor).toBe("1");
    expect(first.completedScope).toBe("ramp");
    expect(calls[0]).toBe("https://api.ashbyhq.com/posting-api/job-board/ramp");
    const second = await source.crawl!({ cursor: "1" });
    expect(second).toMatchObject({ jobs: [], errors: 1, errorSummary: ["ashby board gone: http_404"] });
    expect(second.completedScope).toBeUndefined();
    expect(second.nextCursor).toBeUndefined();
  });
});

describe("Workable", () => {
  const body = load("workable-huggingface.json") as { name: string; jobs: unknown[] };

  it("normalises a real posting", () => {
    const job = normalizeWorkableJob(body.jobs[0], HF, body.name)!;
    expect(job).toMatchObject({
      source: "workable",
      companyName: "Hugging Face",
      country: "FR",
      workMode: "remote",
      jobType: "full_time",
      applyUrl: "https://apply.workable.com/j/81B46579FE",
      sourceJobId: "81B46579FE",
    });
    expect(job.location).toContain("Paris");
  });

  it("asks for details and reads the board", async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body }]);
    const page = await createWorkableSource({ boards: [HF], http: http(impl) }).crawl!({});
    expect(calls[0]).toBe("https://apply.workable.com/api/v1/widget/accounts/huggingface?details=true");
    expect(page.jobs).toHaveLength(2);
    expect(page.completedScope).toBe("huggingface");
  });
});

describe("SmartRecruiters", () => {
  const list = load("smartrecruiters-list.json") as { content: unknown[] };
  const detail = load("smartrecruiters-detail.json");

  it("reads the posting text, job first and company last", () => {
    const { text, postingUrl } = smartRecruitersText(detail);
    expect(text.indexOf("Job Description")).toBeLessThan(text.indexOf("Company Description"));
    expect(postingUrl).toMatch(/^https:\/\/jobs\.smartrecruiters\.com\/BoschGroup\//);
  });

  it("normalises a posting with and without its text", () => {
    const full = normalizeSmartRecruitersPosting(list.content[0], BOSCH, smartRecruitersText(detail))!;
    expect(full).toMatchObject({
      source: "smartrecruiters",
      companyName: "Bosch Group",
      country: "DE",
      workMode: "hybrid",
    });
    expect(full.description.length).toBeGreaterThan(50);
    const bare = normalizeSmartRecruitersPosting(list.content[0], BOSCH)!;
    expect(bare.description).toBe("");
    expect(bare.applyUrl).toBe("https://jobs.smartrecruiters.com/BoschGroup/744000167243428");
  });

  it("pages within the cap, keeps a posting whose text failed, and retires nothing early", async () => {
    const big = { ...(list as object), totalFound: 5000 };
    const { impl, calls } = fakeFetch([
      { status: 200, body: big },
      { status: 200, body: detail },
      { status: 500 },
      { status: 500 },
      { status: 500 },
    ]);
    const page = await createSmartRecruitersSource({ boards: [BOSCH], http: http(impl) }).crawl!({});
    expect(calls[0]).toContain("/companies/BoschGroup/postings?limit=20&offset=0");
    expect(page.jobs).toHaveLength(2);
    expect(page.errors).toBe(1);
    // Two postings is less than a page, so the board is done; 5000 listed means it was not read in full.
    expect(page.completedScope).toBeUndefined();
  });
});

describe("Keka", () => {
  const body = load("keka-hr.json") as unknown[];

  it("normalises a real posting into an Indian job on the careers page", () => {
    const job = normalizeKekaJob(body[0], KEKA)!;
    expect(job).toMatchObject({
      source: "keka",
      sourceJobId: "hr:148186",
      title: "Business Development Executive",
      country: "IN",
      applyUrl: "https://hr.keka.com/careers/jobdetails/148186",
    });
    expect(job.location).toBe("Hyderabad, Bengaluru, India");
    expect(job.experienceLevel).toBe("mid");
  });

  it("refuses unsafe tenants and portals before any request", async () => {
    expect(normalizeKekaJob(body[0], { ...KEKA, token: "evil.com/x" })).toBeNull();
    const { impl, calls } = fakeFetch([]);
    const page = await createKekaSource({ boards: [{ ...KEKA, portal: "../../admin" }], http: http(impl) })
      .crawl!({});
    expect(calls).toHaveLength(0);
    expect(page.errors).toBe(1);
  });

  it("reads only under /careers/", async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body }]);
    const page = await createKekaSource({ boards: [KEKA], http: http(impl) }).crawl!({});
    expect(calls[0]).toBe(
      "https://hr.keka.com/careers/api/embedjobs/default/active/24040a7e-a7c5-47a5-9cd5-019962c66385",
    );
    expect(page.jobs).toHaveLength(2);
  });
});

describe("Himalayas", () => {
  const body = load("himalayas-feed.json") as { jobs: unknown[]; nextCursor: string };

  it("uses the applicationLink and marks jobs remote", () => {
    const job = normalizeHimalayasJob(body.jobs[0])!;
    expect(job.applyUrl).toMatch(/^https:\/\/himalayas\.app\/companies\/.+utm_source=api$/);
    expect(job).toMatchObject({ source: "himalayas", sourceKind: "api", workMode: "remote", country: "US" });
    expect(job.location).toBe("Remote (United States)");
    expect(job.experienceLevel).toBe("entry");
  });

  it("follows the API cursor and stops at the page cap", async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body }]);
    const source = createHimalayasSource({ http: http(impl) });
    const page = await source.crawl!({});
    expect(calls[0]).toBe("https://himalayas.app/jobs/api?limit=20");
    expect(page.nextCursor).toBe(`1|${body.nextCursor}`);
    expect(page.completedScope).toBeUndefined();
    expect(await source.crawl!({ cursor: "10|abc" })).toEqual({ jobs: [] });
  });
});

describe("Remote OK", () => {
  const body = load("remoteok-feed.json") as unknown[];

  it("skips the legal notice and links jobs to their Remote OK page", async () => {
    expect(normalizeRemoteOkJob(body[0])).toBeNull();
    const job = normalizeRemoteOkJob(body[1])!;
    expect(job.applyUrl).toMatch(/^https:\/\/remoteok\.com\/remote-jobs\//i);
    expect(job.workMode).toBe("remote");
    const { impl } = fakeFetch([{ status: 200, body }]);
    const page = await createRemoteOkSource({ http: http(impl) }).crawl!({});
    expect(page.jobs).toHaveLength(2);
    expect(page.completedScope).toBe("feed");
  });
});

describe("Hacker News Who is hiring", () => {
  const stories = load("hn-stories.json");
  const comments = load("hn-comments.json") as { hits: unknown[] };

  it("reads the header line", () => {
    expect(parseHnHeader("Acme (YC W24) | Senior Backend Engineer | REMOTE (EU) | Full-time")).toEqual({
      company: "Acme",
      role: "Senior Backend Engineer",
      location: "REMOTE (EU)",
    });
    expect(parseHnHeader("Is anyone hiring for embedded roles in Pune?")).toBeNull();
    expect(parseHnHeader("Acme | https://acme.test")).toBeNull();
  });

  it("turns HN paragraphs into lines", () => {
    expect(hnText("A | B<p>Second &amp; third")).toBe("A | B\n\nSecond & third");
  });

  it("keeps top-level job posts only and reads the company site", () => {
    const jobs = comments.hits.map((h) => normalizeHnComment(h, 50716606));
    const kept = jobs.filter(Boolean);
    expect(kept).toHaveLength(3);
    expect(kept[0]).toMatchObject({
      source: "hackernews",
      companyName: "Starloom AI",
      title: "Founding Backend Engineer (Go), Founding AI Engineer",
      location: "REMOTE (worldwide)",
      workMode: "remote",
      companyDomain: "starloom.example",
      applyUrl: "https://news.ycombinator.com/item?id=50905278",
    });
    expect(kept[2]).toMatchObject({ companyName: "aboutGolf", location: "ONSITE (Bengaluru, India)" });
  });

  it("finds the latest thread, then reads its comments", async () => {
    const { impl, calls } = fakeFetch([
      { status: 200, body: stories },
      { status: 200, body: comments },
    ]);
    const page = await createHackerNewsSource({ http: http(impl) }).crawl!({});
    expect(calls[0]).toContain("tags=story,author_whoishiring");
    expect(calls[1]).toContain("tags=comment,story_50716606");
    expect(page.jobs).toHaveLength(3);
    expect(page.completedScope).toBe("story:50716606");
    expect(page.jobs[0]!.raw).toEqual({ board: "story:50716606", id: "50905278" });
  });
});

describe("Adzuna across countries", () => {
  it("parses the country list", () => {
    expect(parseCountries("in, gb ,us,us,xx1")).toEqual(["in", "gb", "us"]);
    expect(parseCountries("")).toEqual(["in"]);
  });

  it("searches the countries a location names, else all", () => {
    const all = ["in", "gb", "us"];
    expect(
      adzunaCountries({ keywords: [], locations: ["Berlin, Germany", "London, United Kingdom"] }, all),
    ).toEqual(["gb"]);
    expect(adzunaCountries({ keywords: [], locations: ["India"] }, all)).toEqual(["in"]);
    expect(adzunaCountries({ keywords: [], locations: ["Remote"] }, all)).toEqual(all);
  });

  it("moves to the next country when one runs out", async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body: { count: 1, results: [] } }]);
    const source = createAdzunaSource({ appId: "i", appKey: "k", countries: ["in", "gb"], http: http(impl) });
    const page = await source.search!({ keywords: ["engineer"], locations: [] });
    expect(calls[0]).toContain("/jobs/in/search/1?");
    expect(page.nextCursor).toBe("1:1");
  });
});

describe("catalog", () => {
  it("builds every new source from its id", () => {
    const ids = ["ashby", "workable", "smartrecruiters", "keka", "himalayas", "remoteok", "hackernews"];
    const sources = buildSourceList(
      { JOB_SOURCES_ENABLED: ids.join(","), ADZUNA_COUNTRY: "in" },
      { userAgent: "t" },
    );
    expect(sources.map((s) => s.id)).toEqual(ids);
    expect(sources.every((s) => typeof s.crawl === "function")).toBe(true);
    for (const id of ids) expect(SOURCE_IDS).toContain(id);
  });
});

describe("source credits", () => {
  it("credits the sources whose terms require it, with plain https links", async () => {
    const { sourceCredit } = await import("@/lib/jobs/feed");
    for (const id of ["adzuna", "himalayas", "remoteok"]) {
      expect(sourceCredit(id)?.href).toMatch(/^https:\/\//);
    }
    expect(sourceCredit("remoteok")?.label).toContain("Remote OK");
    expect(sourceCredit("greenhouse")).toBeNull();
    expect(sourceCredit(null)).toBeNull();
  });
});
