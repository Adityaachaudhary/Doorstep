import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADAPTERS } from "../../worker/src/adapters/index.mts";
import type { ScraperAdapter } from "../../worker/src/adapters/types.mts";
import { APPROVED_SCRAPER_SOURCES, type ScraperApproval } from "../../worker/src/approvals.mts";
import { readWorkerConfig } from "../../worker/src/config.mts";
import {
  BlockedError,
  createPoliteFetcher,
  PRODUCT_TOKEN,
  RefusedError,
  workerUserAgent,
} from "../../worker/src/fetcher.mts";
import { parseEnabledIds, resolveAdapters } from "../../worker/src/gate.mts";
import { main } from "../../worker/src/main.mts";
import { isAllowed, parseRobots } from "../../worker/src/robots.mts";
import { createRestRpcClient } from "../../worker/src/rpc.mts";
import { runScrapers, sanitizeJob } from "../../worker/src/runner.mts";
import { SCRAPER } from "../../worker/src/shared/constants.mts";
import type { HashedJob } from "../../worker/src/shared/dedupe.mts";
import { SourceHttpError } from "../../worker/src/shared/http.mts";
import type { PageRecord, SyncStore } from "../../worker/src/shared/sync.mts";
import type { JobPage, NormalizedJob } from "../../worker/src/shared/types.mts";

const HOST = "jobs.example.com";
const UA = workerUserAgent("https://doorstep.example/bot");

// ---------------------------------------------------------------- robots.txt

describe("robots.txt", () => {
  const text = [
    "User-agent: *",
    "Disallow: /private",
    "Allow: /private/open$",
    "Crawl-delay: 2",
    "",
    "User-agent: OtherBot",
    "Disallow: /",
    "",
    "User-agent: doorstepbot",
    "User-agent: friendly",
    "Disallow: /search*page=",
    "Allow: /search",
    "Crawl-delay: 9",
  ].join("\n");

  it("uses the group that names the worker, not *", () => {
    const rules = parseRobots(text, PRODUCT_TOKEN);
    expect(rules.crawlDelayMs).toBe(9000);
    expect(isAllowed(rules, "/private")).toBe(true);
    expect(isAllowed(rules, "/search?q=x")).toBe(true);
    expect(isAllowed(rules, "/search?q=x&page=2")).toBe(false);
  });

  it("falls back to *; longest match wins; $ anchors", () => {
    const rules = parseRobots(text, "SomeoneElse");
    expect(isAllowed(rules, "/private/a")).toBe(false);
    expect(isAllowed(rules, "/private/open")).toBe(true);
    expect(isAllowed(rules, "/private/open/more")).toBe(false);
    expect(isAllowed(rules, "/jobs")).toBe(true);
    expect(rules.crawlDelayMs).toBe(2000);
  });

  it("treats an empty Disallow and an empty file as allow-all", () => {
    expect(isAllowed(parseRobots("User-agent: *\nDisallow:", PRODUCT_TOKEN), "/x")).toBe(true);
    expect(isAllowed(parseRobots("", PRODUCT_TOKEN), "/x")).toBe(true);
  });
});

// ---------------------------------------------------------------- polite fetcher

type Reply = { status: number; body?: string; headers?: Record<string, string>; url?: string };

/** A fake fetch serving robots.txt and pages by URL, recording every request. */
function fakeSite(pages: Record<string, Reply | Reply[]>, robots: Reply = { status: 404 }) {
  const requests: { url: string; init: RequestInit }[] = [];
  const queues = new Map(Object.entries(pages).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input.toString();
    requests.push({ url, init: init ?? {} });
    const reply = url.endsWith("/robots.txt")
      ? robots
      : (() => {
          const queue = queues.get(url);
          if (!queue?.length) return { status: 404 } as Reply;
          return queue.length > 1 ? queue.shift()! : queue[0]!;
        })();
    const response = new Response(reply.body ?? "", { status: reply.status, headers: reply.headers });
    Object.defineProperty(response, "url", { value: reply.url ?? url });
    return response;
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

function clock() {
  let t = 1_000_000;
  const waits: number[] = [];
  return {
    now: () => t,
    wait: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    waits,
  };
}

function fetcherFor(site: ReturnType<typeof fakeSite>, c = clock(), delayMs?: number) {
  return createPoliteFetcher({
    userAgent: UA,
    hosts: [HOST],
    delayMs,
    fetchImpl: site.fetchImpl,
    now: c.now,
    wait: c.wait,
  });
}

describe("polite fetcher", () => {
  it("sends an honest user agent, GET only, no credentials, and returns the page", async () => {
    const site = fakeSite({ [`https://${HOST}/jobs`]: { status: 200, body: "<title>Jobs</title>" } });
    const page = await fetcherFor(site).get(`https://${HOST}/jobs`);
    expect(page.text).toContain("Jobs");
    const request = site.requests.find((r) => r.url.endsWith("/jobs"))!;
    const headers = request.init.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(UA);
    expect(UA).toMatch(/^DoorstepBot\/\S+ \(.*\+https:\/\/doorstep\.example\/bot\)$/);
    expect(request.init.method).toBe("GET");
    expect(request.init.credentials).toBe("omit");
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain("cookie");
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain("authorization");
  });

  it("refuses non-https, undeclared hosts and credentials in the URL without any request", async () => {
    const site = fakeSite({});
    const fetcher = fetcherFor(site);
    for (const [url, reason] of [
      [`http://${HOST}/jobs`, "not_https"],
      ["https://other.example.com/jobs", "host_not_declared"],
      [`https://user:pw@${HOST}/jobs`, "credentials_in_url"],
      ["not a url", "bad_url"],
    ] as const) {
      await expect(fetcher.get(url)).rejects.toMatchObject({ name: "RefusedError", reason });
    }
    expect(site.requests).toHaveLength(0);
  });

  it("obeys robots.txt: disallowed paths are never requested", async () => {
    const site = fakeSite(
      { [`https://${HOST}/private/x`]: { status: 200 } },
      { status: 200, body: "User-agent: *\nDisallow: /private" },
    );
    await expect(fetcherFor(site).get(`https://${HOST}/private/x`)).rejects.toMatchObject({
      reason: "robots_txt",
    });
    expect(site.requests.map((r) => r.url)).toEqual([`https://${HOST}/robots.txt`]);
  });

  it("reads nothing when robots.txt cannot be read (5xx), everything when it is missing (404)", async () => {
    const down = fakeSite({ [`https://${HOST}/jobs`]: { status: 200 } }, { status: 503 });
    await expect(fetcherFor(down).get(`https://${HOST}/jobs`)).rejects.toMatchObject({
      reason: "robots_txt",
    });
    const missing = fakeSite({ [`https://${HOST}/jobs`]: { status: 200, body: "ok" } }, { status: 404 });
    await expect(fetcherFor(missing).get(`https://${HOST}/jobs`)).resolves.toMatchObject({ text: "ok" });
  });

  it("waits between requests to one host: adapter delay, never below the floor, robots Crawl-delay if longer", async () => {
    const site = fakeSite(
      { [`https://${HOST}/a`]: { status: 200 }, [`https://${HOST}/b`]: { status: 200 } },
      { status: 200, body: "User-agent: *\nCrawl-delay: 12" },
    );
    const c = clock();
    const fetcher = fetcherFor(site, c, 100); // asks for 100 ms: raised to the floor, then to Crawl-delay
    await fetcher.get(`https://${HOST}/a`);
    await fetcher.get(`https://${HOST}/b`);
    expect(Math.max(...c.waits)).toBe(12_000);
    expect(c.waits.every((w) => w >= SCRAPER.minDelayMs)).toBe(true);
  });

  it("stops on a block: 403 blocks the host and later requests fail without being sent", async () => {
    const site = fakeSite({ [`https://${HOST}/a`]: { status: 403 }, [`https://${HOST}/b`]: { status: 200 } });
    const fetcher = fetcherFor(site);
    await expect(fetcher.get(`https://${HOST}/a`)).rejects.toMatchObject({
      name: "BlockedError",
      reason: "http_403",
    });
    const sent = site.requests.length;
    await expect(fetcher.get(`https://${HOST}/b`)).rejects.toBeInstanceOf(BlockedError);
    expect(site.requests.length).toBe(sent);
  });

  it("backs off on 429 using Retry-After, then succeeds", async () => {
    const site = fakeSite({
      [`https://${HOST}/a`]: [
        { status: 429, headers: { "retry-after": "30" } },
        { status: 200, body: "ok" },
      ],
    });
    const c = clock();
    await expect(fetcherFor(site, c).get(`https://${HOST}/a`)).resolves.toMatchObject({ text: "ok" });
    expect(c.waits).toContain(30_000);
  });

  it("treats repeated 429 or a very long Retry-After as a block", async () => {
    const repeated = fakeSite({ [`https://${HOST}/a`]: { status: 429 } });
    await expect(fetcherFor(repeated).get(`https://${HOST}/a`)).rejects.toMatchObject({ reason: "http_429" });
    const pages = repeated.requests.filter((r) => r.url.endsWith("/a")).length;
    expect(pages).toBe(SCRAPER.maxTries);
    const long = fakeSite({ [`https://${HOST}/a`]: { status: 503, headers: { "retry-after": "86400" } } });
    await expect(fetcherFor(long).get(`https://${HOST}/a`)).rejects.toMatchObject({ reason: "http_503" });
  });

  it("never follows a login wall or a challenge page", async () => {
    const login = fakeSite({ [`https://${HOST}/a`]: { status: 200, url: `https://${HOST}/login?next=/a` } });
    await expect(fetcherFor(login).get(`https://${HOST}/a`)).rejects.toMatchObject({ reason: "login_wall" });
    const away = fakeSite({ [`https://${HOST}/a`]: { status: 200, url: "https://elsewhere.example/a" } });
    await expect(fetcherFor(away).get(`https://${HOST}/a`)).rejects.toMatchObject({
      reason: "redirect_off_site",
    });
    const challenge = fakeSite({
      [`https://${HOST}/a`]: { status: 200, body: "<title>Just a moment...</title>" },
    });
    await expect(fetcherFor(challenge).get(`https://${HOST}/a`)).rejects.toMatchObject({
      reason: "challenge",
    });
    const header = fakeSite({
      [`https://${HOST}/a`]: { status: 403, headers: { "cf-mitigated": "challenge" } },
    });
    await expect(fetcherFor(header).get(`https://${HOST}/a`)).rejects.toBeInstanceOf(BlockedError);
  });

  it("does not mistake a reCAPTCHA notice on a real job page for a block", async () => {
    const site = fakeSite({
      [`https://${HOST}/a`]: {
        status: 200,
        body: "<title>Engineer</title><p>This form is protected by reCAPTCHA</p>",
      },
    });
    await expect(fetcherFor(site).get(`https://${HOST}/a`)).resolves.toMatchObject({ status: 200 });
  });

  it("refuses oversized pages and reports other errors as HTTP errors", async () => {
    const big = fakeSite({
      [`https://${HOST}/a`]: { status: 200, body: "x".repeat(SCRAPER.maxResponseBytes + 1) },
    });
    await expect(fetcherFor(big).get(`https://${HOST}/a`)).rejects.toMatchObject({ reason: "too_large" });
    const gone = fakeSite({ [`https://${HOST}/a`]: { status: 404 } });
    await expect(fetcherFor(gone).get(`https://${HOST}/a`)).rejects.toBeInstanceOf(SourceHttpError);
  });

  it("names refusals with RefusedError, distinct from blocks", () => {
    expect(new RefusedError("robots_txt")).not.toBeInstanceOf(BlockedError);
  });
});

// ---------------------------------------------------------------- gate and approvals

function adapter(
  id: string,
  pages: Record<string, JobPage | Error> = {},
): ScraperAdapter & { calls: string[] } {
  const calls: string[] = [];
  return {
    id,
    hosts: [HOST],
    calls,
    async crawl({ cursor }) {
      calls.push(cursor ?? "");
      const page = pages[cursor ?? ""];
      if (page instanceof Error) throw page;
      return page ?? { jobs: [] };
    },
  };
}

const APPROVED: ScraperApproval = {
  id: "site-a",
  approvedOn: "2026-12-20",
  legalAdvice: "Counsel, 2026-12-18",
};

describe("gate", () => {
  it("runs nothing when the flag is empty", () => {
    expect(parseEnabledIds("")).toEqual([]);
    expect(parseEnabledIds(undefined)).toEqual([]);
    expect(resolveAdapters([], [adapter("site-a")], [APPROVED]).run).toEqual([]);
  });

  it("needs flag, adapter, approval and legal advice together", () => {
    const adapters = [adapter("site-a"), adapter("site-b"), adapter("site-c")];
    const approvals = [APPROVED, { id: "site-c", approvedOn: "2026-12-20", legalAdvice: "none" }];
    const result = resolveAdapters(
      parseEnabledIds(" Site-A, site-b,site-c,unknown,site-a,Bad Id"),
      adapters,
      approvals,
    );
    expect(result.run.map((a) => a.id)).toEqual(["site-a"]);
    expect(result.refused).toEqual([
      { id: "site-b", reason: "not_approved" },
      { id: "site-c", reason: "no_legal_advice" },
      { id: "unknown", reason: "unknown_adapter" },
      { id: "site-a", reason: "duplicate" },
      { id: "(invalid)", reason: "bad_id" },
    ]);
  });

  it("every approval in code is recorded in docs/Memory.md section 4", () => {
    const memory = readFileSync("docs/Memory.md", "utf8").replace(/\r\n/g, "\n");
    const section = memory.slice(memory.indexOf("## 4. Scraping approvals"), memory.indexOf("## 5."));
    const rows = section.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| Source"));
    for (const approval of APPROVED_SCRAPER_SOURCES) {
      const row = rows.find((r) => r.split("|")[1]?.trim() === approval.id);
      expect(row, `no Memory.md row for ${approval.id}`).toBeDefined();
      expect(row).toContain(approval.approvedOn);
    }
  });

  it("adapter ids are unique and every adapter declares at least one host", () => {
    const ids = ADAPTERS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ADAPTERS) expect(a.hosts.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- runner

/** In-memory store following migration 0014: a finished sweep is not due again until the interval passes. */
function memoryStore() {
  const jobs = new Map<string, HashedJob>();
  const records: PageRecord[] = [];
  let cursor: string | null = null;
  let finished = false;
  const store: SyncStore & { expireCalls: number } = {
    expireCalls: 0,
    async claim() {
      return finished ? null : { cursor };
    },
    async upsertJobs(batch) {
      for (const j of batch) jobs.set(`${j.source}|${j.sourceJobId}`, j);
      return { inserted: batch.length, updated: 0, skipped: 0 };
    },
    async recordPage(page) {
      records.push(page);
      cursor = page.done ? null : page.nextCursor;
      finished = page.done;
      return { deactivated: 0 };
    },
    async expireStale() {
      store.expireCalls += 1;
      return 0;
    },
  };
  return { store, jobs, records };
}

function job(id: string, overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    source: "anything",
    sourceKind: "api",
    sourceJobId: id,
    title: `Engineer ${id}`,
    companyName: "Acme",
    description: "Build things",
    applyUrl: `https://${HOST}/jobs/${id}`,
    raw: { board: "acme", html: "<div>full page</div>" },
    ...overrides,
  };
}

const noFetcher = () => ({ get: vi.fn() });

describe("runner", () => {
  it("reads pages until the sweep ends, through the shared sync path, as scraper jobs with only allowed fields", async () => {
    const a = adapter("site-a", {
      "": { jobs: [job("1"), job("bad", { applyUrl: "https://evil.example/x" })], nextCursor: "p2" },
      p2: { jobs: [job("2")], completedScope: "acme" },
    });
    const { store, jobs, records } = memoryStore();
    const [result] = await runScrapers({ adapters: [a], storeFor: () => store, fetcherFor: noFetcher });
    expect(result).toMatchObject({ source: "site-a", status: "done", pages: 2, fetched: 2, inserted: 2 });
    expect(a.calls).toEqual(["", "p2"]);
    const saved = [...jobs.values()];
    expect(saved.map((j) => [j.source, j.sourceKind])).toEqual([
      ["site-a", "scraper"],
      ["site-a", "scraper"],
    ]);
    expect(saved[0]!.raw).toEqual({ board: "acme" });
    expect(saved[0]!.dedupeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(records[0]!.errorSummary).toContain("dropped 1 invalid jobs");
    expect(records[1]!.completedScope).toBe("acme");
    expect(store.expireCalls).toBe(0);
  });

  it("ends the sweep on a block and records it, without reading on", async () => {
    const a = adapter("site-a", {
      "": { jobs: [job("1")], nextCursor: "p2" },
      p2: new BlockedError("http_403"),
    });
    const { store, records } = memoryStore();
    const [result] = await runScrapers({ adapters: [a], storeFor: () => store, fetcherFor: noFetcher });
    expect(result).toMatchObject({ status: "blocked", pages: 2 });
    expect(records[1]).toMatchObject({ done: true, completedScope: null, errorSummary: "blocked: http_403" });
    // The next run finds the source not due (the cooldown is the sweep interval).
    const [next] = await runScrapers({ adapters: [a], storeFor: () => store, fetcherFor: noFetcher });
    expect(next!.status).toBe("not_due");
    expect(a.calls).toEqual(["", "p2"]);
  });

  it("stops after a failed page and keeps the cursor for the next run", async () => {
    const a = adapter("site-a", {
      "": { jobs: [job("1")], nextCursor: "p2" },
      p2: new SourceHttpError(500, HOST),
    });
    const { store, records } = memoryStore();
    const [result] = await runScrapers({ adapters: [a], storeFor: () => store, fetcherFor: noFetcher });
    expect(result).toMatchObject({ status: "failed", pages: 2 });
    expect(result!.reasons).toContain("http_500");
    expect(records[1]).toMatchObject({ done: false, nextCursor: "p2" });
    expect(a.calls).toEqual(["", "p2"]);
  });

  it("respects the page cap", async () => {
    const pages: Record<string, JobPage> = {};
    for (let i = 0; i < 10; i++)
      pages[i === 0 ? "" : `p${i}`] = { jobs: [job(String(i))], nextCursor: `p${i + 1}` };
    const a = adapter("site-a", pages);
    const [result] = await runScrapers({
      adapters: [a],
      storeFor: () => memoryStore().store,
      fetcherFor: noFetcher,
      maxPagesPerSource: 3,
    });
    expect(result).toMatchObject({ status: "paused", pages: 3 });
  });

  it("keeps one failing source from stopping the others", async () => {
    const broken = adapter("site-a");
    const good = adapter("site-b", { "": { jobs: [job("1")] } });
    const results = await runScrapers({
      adapters: [broken, good],
      storeFor: (x) =>
        x.id === "site-a"
          ? { ...memoryStore().store, claim: async () => Promise.reject(new Error("db down")) }
          : memoryStore().store,
      fetcherFor: noFetcher,
    });
    expect(results.map((r) => r.status)).toEqual(["failed", "done"]);
  });

  it("sanitizeJob drops jobs without a title, company, id or https link on a declared host", () => {
    const a = adapter("site-a");
    expect(sanitizeJob(a, job("1", { title: "  " }))).toBeNull();
    expect(sanitizeJob(a, job("1", { companyName: "" }))).toBeNull();
    expect(sanitizeJob(a, job("", {}))).toBeNull();
    expect(sanitizeJob(a, job("1", { applyUrl: `http://${HOST}/jobs/1` }))).toBeNull();
    const kept = sanitizeJob(a, job("1", { title: "x".repeat(1000), country: "usa" }))!;
    expect(kept.title).toHaveLength(SCRAPER.maxTitleChars);
    expect(kept.country).toBeUndefined();
  });
});

// ---------------------------------------------------------------- config, rpc, entry

describe("worker config and entry", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is off with the flag empty and needs nothing else", () => {
    expect(readWorkerConfig({})).toEqual({ config: { enabled: false }, problems: [] });
  });

  it("names missing settings without their values", () => {
    const { problems } = readWorkerConfig({
      SCRAPER_SOURCES_ENABLED: "site-a",
      SUPABASE_SERVICE_ROLE_KEY: "secret-value",
    });
    expect(problems.join(" ")).toMatch(/SUPABASE_URL/);
    expect(problems.join(" ")).toMatch(/SCRAPER_CONTACT_URL/);
    expect(problems.join(" ")).not.toContain("secret-value");
  });

  it("main() with the flag empty contacts nothing and exits 0", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    await expect(main({})).resolves.toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("main() refuses sources without an approval and contacts nothing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const code = await main({
      SCRAPER_SOURCES_ENABLED: "any-site",
      SUPABASE_URL: "https://ref.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "k",
      SCRAPER_CONTACT_URL: "https://doorstep.example/bot",
    });
    expect(code).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rpc posts to PostgREST with the service key and returns only the error code", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ code: "42501", message: "row values" }), { status: 403 }),
    );
    const client = createRestRpcClient(
      "https://ref.supabase.co/",
      "service-key",
      fetchImpl as unknown as typeof fetch,
    );
    const { data, error } = await client.rpc("upsert_jobs", { p_jobs: [] });
    expect(data).toBeNull();
    expect(error).toEqual({ code: "42501" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ref.supabase.co/rest/v1/rpc/upsert_jobs");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer service-key");
  });
});
