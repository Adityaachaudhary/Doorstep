import { describe, expect, it, vi } from "vitest";
import { JOB_SEARCH } from "@/config/constants";
import { SyncStoreError, type RpcClient } from "@/lib/jobs-sources/sync-store";
import type { JobSearchQuery, JobSource, NormalizedJob } from "@/lib/jobs-sources/types";
import {
  isSearchActive,
  matchesText,
  searchFailureText,
  searchProgressSteps,
} from "@/lib/jobs/search-progress";
import {
  matchTerms,
  parseSearchInput,
  processSearchRun,
  queryHash,
  runSearchBatch,
  type CandidateJob,
  type RunFinish,
  type SearchRunStore,
} from "@/lib/matching/run-search";
import { mentionsSkill, NO_TITLE_MATCH_CAP, scoreJob } from "@/lib/matching/score";
import { createSupabaseSearchStore } from "@/lib/matching/search-store";

const NOW = new Date("2026-12-09T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

const INPUT = {
  search_profile: {
    titles: ["Product Analyst", "Data Analyst"],
    skills: ["SQL", "Python", "Tableau"],
    keywords: ["analyst", "SQL"],
    locations: ["Bengaluru", "Remote"],
    seniority: "entry",
    queries: [
      { keywords: ["Product Analyst"], locations: ["Bengaluru", "Remote"] },
      { keywords: ["Data Analyst"], locations: ["Bengaluru", "Remote"] },
    ],
  },
  search_profile_ready: true,
  target_roles: ["Product Analyst"],
  target_locations: ["Bengaluru", "Remote"],
  work_modes: ["hybrid", "remote"],
  job_types: ["full_time"],
  experience_level: "entry",
};

function candidate(id: string, title: string, extra: Partial<CandidateJob> = {}): CandidateJob {
  return {
    id,
    title,
    description: "Work with SQL, Python and Tableau dashboards.",
    location: "Bengaluru, India",
    workMode: "hybrid",
    jobType: "full_time",
    experienceLevel: "entry",
    postedAt: daysAgo(1),
    ...extra,
  };
}

const STRONG = candidate("j-strong", "Product Analyst");
const WEAK = candidate("j-weak", "Head Chef", {
  description: "Run the kitchen.",
  location: "Paris",
  workMode: "onsite",
  jobType: "part_time",
  experienceLevel: "senior",
  postedAt: daysAgo(50),
});

function memoryStore(overrides: Partial<SearchRunStore> = {}) {
  const finishes: Array<{ runId: string } & RunFinish> = [];
  const stages: string[] = [];
  const cache = new Set<string>();
  const saved: Array<{ jobId: string; score: number }> = [];
  const upserted: number[] = [];
  const store: SearchRunStore = {
    getInput: async () => INPUT,
    setStage: async (_id, stage) => void stages.push(stage),
    isQueryFresh: async (source, hash) => cache.has(`${source}|${hash}`),
    recordQuery: async (source, hash) => void cache.add(`${source}|${hash}`),
    upsertJobs: async (jobs) => {
      upserted.push(jobs.length);
      return { inserted: jobs.length, updated: 0, skipped: 0 };
    },
    candidates: async () => [STRONG, WEAK],
    saveMatches: async (_user, matches) => {
      saved.push(...matches);
      return matches.length;
    },
    finish: async (runId, result) => void finishes.push({ runId, ...result }),
    recoverStuck: async () => {},
    queueScheduled: async () => 0,
    claim: async () => [],
    ...overrides,
  };
  return { store, finishes, stages, cache, saved, upserted };
}

function querySource(id: string, impl?: (q: JobSearchQuery) => Promise<NormalizedJob[]>) {
  const calls: JobSearchQuery[] = [];
  const source: JobSource = {
    id,
    kind: "api",
    async search(query) {
      calls.push(query);
      const jobs = impl ? await impl(query) : [];
      return { jobs };
    },
  };
  return { source, calls };
}

const run = { id: "run-1", userId: "user-1" };

describe("search input", () => {
  it("needs a confirmed search profile", () => {
    expect(parseSearchInput({ ...INPUT, search_profile_ready: false })).toBeNull();
    expect(parseSearchInput(null)).toBeNull();
    expect(parseSearchInput(INPUT)?.preferences.workModes).toEqual(["hybrid", "remote"]);
  });

  it("drops bad fields instead of failing", () => {
    const parsed = parseSearchInput({
      ...INPUT,
      search_profile: { titles: ["Analyst"], skills: "SQL", seniority: "wizard", queries: [{ keywords: 5 }] },
      work_modes: ["moon"],
    })!;
    expect(parsed.profile.titles).toEqual(["Analyst"]);
    expect(parsed.profile.skills).toEqual([]);
    expect(parsed.profile.seniority).toBeNull();
    expect(parsed.preferences.workModes).toEqual([]);
  });

  it("matches on the target titles, falling back to target roles", () => {
    expect(matchTerms(parseSearchInput(INPUT)!)).toEqual(["Product Analyst", "Data Analyst"]);
    const noTitles = parseSearchInput({ ...INPUT, search_profile: { ...INPUT.search_profile, titles: [] } })!;
    expect(matchTerms(noTitles)).toEqual(["Product Analyst"]);
  });

  it("hashes the same query the same way, whatever the order or case", async () => {
    const a = await queryHash("adzuna", { keywords: ["Data Analyst"], locations: ["Remote", "Pune"] });
    const b = await queryHash("adzuna", { keywords: [" data  analyst"], locations: ["pune", "REMOTE"] });
    const c = await queryHash("other", { keywords: ["Data Analyst"], locations: ["Remote", "Pune"] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("processSearchRun", () => {
  it("scores candidates, saves the good ones best first, and finishes the run", async () => {
    const { store, finishes, stages, saved } = memoryStore();
    const outcome = await processSearchRun(run, { sources: [], store, now: NOW });
    expect(stages).toEqual(["searching", "matching"]);
    expect(saved.map((m) => m.jobId)).toEqual(["j-strong"]); // the chef job scores below the minimum
    expect(saved[0]!.score).toBeGreaterThanOrEqual(JOB_SEARCH.minMatchScore);
    expect(outcome).toEqual({
      runId: "run-1",
      status: "completed",
      candidates: 2,
      matchesCreated: 1,
      errorCode: null,
    });
    expect(finishes[0]).toMatchObject({
      status: "completed",
      jobsFound: 1,
      matchesCreated: 1,
      errorCode: null,
    });
    expect(finishes[0]!.query).toMatchObject({ terms: ["Product Analyst", "Data Analyst"], candidates: 2 });
  });

  it("keeps at most the best matches per run", async () => {
    const many = Array.from({ length: JOB_SEARCH.maxMatchesPerRun + 20 }, (_, i) =>
      candidate(`j${i}`, "Product Analyst"),
    );
    const { store, saved } = memoryStore({ candidates: async () => many });
    await processSearchRun(run, { sources: [], store, now: NOW });
    expect(saved).toHaveLength(JOB_SEARCH.maxMatchesPerRun);
  });

  it("sends each profile query to query sources once, then uses the cache", async () => {
    const adzuna = querySource("adzuna", async (q) => [
      {
        source: "adzuna",
        sourceKind: "api",
        sourceJobId: q.keywords.join("-"),
        title: q.keywords[0]!,
        companyName: "Beta",
        description: "SQL",
        applyUrl: "https://beta.example/1",
        raw: {},
      },
    ]);
    const crawlOnly: JobSource = { id: "greenhouse", kind: "ats_public", crawl: vi.fn() };
    const { store, upserted, finishes } = memoryStore();
    await processSearchRun(run, { sources: [adzuna.source, crawlOnly], store, now: NOW });
    expect(adzuna.calls).toHaveLength(2);
    expect(upserted).toEqual([1, 1]);
    await processSearchRun(run, { sources: [adzuna.source], store, now: NOW });
    expect(adzuna.calls).toHaveLength(2); // both queries were cached
    expect(finishes[1]!.query).toMatchObject({
      sources: [{ source: "adzuna", queries: 2, cached: 2, fetched: 0, errors: 0 }],
    });
    expect(crawlOnly.crawl).not.toHaveBeenCalled();
  });

  it("a failing source does not fail the search", async () => {
    const broken = querySource("adzuna", async () => Promise.reject(new Error("down")));
    const { store, finishes } = memoryStore();
    const outcome = await processSearchRun(run, { sources: [broken.source], store, now: NOW });
    expect(outcome.status).toBe("completed");
    expect(finishes[0]!.query).toMatchObject({ sources: [{ source: "adzuna", errors: 2 }] });
  });

  it("fails without a confirmed profile", async () => {
    const { store, finishes, stages } = memoryStore({
      getInput: async () => ({ ...INPUT, search_profile_ready: false }),
    });
    const outcome = await processSearchRun(run, { sources: [], store });
    expect(outcome).toMatchObject({ status: "failed", errorCode: "no_profile" });
    expect(finishes[0]).toMatchObject({ status: "failed", errorCode: "no_profile" });
    expect(stages).toEqual([]);
  });

  it("fails with a short code when the database fails, never a message", async () => {
    const { store, finishes } = memoryStore({
      candidates: async () => Promise.reject(new SyncStoreError("search_candidate_jobs", "57014")),
    });
    const outcome = await processSearchRun(run, { sources: [], store });
    expect(outcome).toMatchObject({ status: "failed", errorCode: "db_57014" });
    expect(finishes[0]).toMatchObject({ status: "failed", errorCode: "db_57014", matchesCreated: 0 });
  });

  it("saves nothing when no candidate passes", async () => {
    const saveMatches = vi.fn();
    const { store, finishes } = memoryStore({ candidates: async () => [WEAK], saveMatches });
    await processSearchRun(run, { sources: [], store, now: NOW });
    expect(saveMatches).not.toHaveBeenCalled();
    expect(finishes[0]).toMatchObject({ status: "completed", matchesCreated: 0 });
  });
});

describe("runSearchBatch", () => {
  it("does housekeeping, then processes the claimed runs", async () => {
    const recoverStuck = vi.fn(async () => {});
    const queueScheduled = vi.fn(async () => 2);
    const claim = vi.fn(async () => [run, { id: "run-2", userId: "user-2" }]);
    const { store, finishes } = memoryStore({ recoverStuck, queueScheduled, claim });
    const summary = await runSearchBatch({ sources: [], store });
    expect(recoverStuck).toHaveBeenCalledWith(JOB_SEARCH.runStuckMinutes, expect.any(Number));
    expect(queueScheduled).toHaveBeenCalledWith(JOB_SEARCH.scheduledRefreshHours, JOB_SEARCH.scheduledBatch);
    expect(claim).toHaveBeenCalledWith(JOB_SEARCH.runsPerCall);
    expect(summary.queuedScheduled).toBe(2);
    expect(summary.runs.map((r) => r.status)).toEqual(["completed", "completed"]);
    expect(finishes.map((f) => f.runId)).toEqual(["run-1", "run-2"]);
  });

  it("still processes runs when housekeeping fails", async () => {
    const { store } = memoryStore({
      recoverStuck: async () => Promise.reject(new Error("x")),
      claim: async () => [run],
    });
    const summary = await runSearchBatch({ sources: [], store });
    expect(summary.housekeepingFailed).toBe(true);
    expect(summary.runs).toHaveLength(1);
  });
});

describe("Supabase search store", () => {
  function fakeClient(answers: Record<string, unknown>, error?: { code: string; message: string }) {
    const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
    const client: RpcClient = {
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return error ? { data: null, error } : { data: answers[fn] ?? null, error: null };
      },
    };
    return { client, calls };
  }

  it("maps candidate rows and claimed runs", async () => {
    const { client, calls } = fakeClient({
      search_candidate_jobs: [
        {
          id: "j1",
          title: "Analyst",
          description: null,
          location: "Pune",
          work_mode: "remote",
          job_type: null,
          experience_level: "mid",
          posted_at: "2026-12-01T00:00:00Z",
        },
        { id: null, title: "broken" },
      ],
      claim_queued_search_runs: [{ id: "r1", user_id: "u1", status: "running" }, { id: "r2" }],
      save_job_matches: 3,
      query_cache_fresh: true,
    });
    const store = createSupabaseSearchStore(client);
    expect(await store.candidates(["Analyst"], 10, 60)).toEqual([
      {
        id: "j1",
        title: "Analyst",
        description: "",
        location: "Pune",
        workMode: "remote",
        jobType: null,
        experienceLevel: "mid",
        postedAt: new Date("2026-12-01T00:00:00Z"),
      },
    ]);
    expect(await store.claim(3)).toEqual([{ id: "r1", userId: "u1" }]);
    expect(await store.saveMatches("u1", [{ jobId: "j1", score: 80 }])).toBe(3);
    expect(await store.isQueryFresh("adzuna", "h", 6)).toBe(true);
    expect(calls.find((c) => c.fn === "save_job_matches")!.args).toEqual({
      p_user_id: "u1",
      p_matches: [{ job_id: "j1", score: 80 }],
    });
  });

  it("passes on the error code only", async () => {
    const { client } = fakeClient({}, { code: "42501", message: "permission denied for user secret@x.test" });
    const error = await createSupabaseSearchStore(client)
      .getInput("u1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SyncStoreError);
    expect(String(error)).not.toContain("secret");
  });
});

describe("search progress", () => {
  const base = { errorCode: null, matchesCreated: 0 };

  it("moves through the steps", () => {
    const states = (r: Parameters<typeof searchProgressSteps>[0]) =>
      searchProgressSteps(r).map((s) => s.state);
    expect(states({ ...base, status: "queued", stage: null })).toEqual([
      "current",
      "pending",
      "pending",
      "pending",
    ]);
    expect(states({ ...base, status: "running", stage: "searching" })).toEqual([
      "done",
      "current",
      "pending",
      "pending",
    ]);
    expect(states({ ...base, status: "running", stage: "matching" })).toEqual([
      "done",
      "done",
      "current",
      "pending",
    ]);
    expect(states({ ...base, status: "completed", stage: null })).toEqual(["done", "done", "done", "done"]);
  });

  it("shows where a search failed and why", () => {
    const steps = searchProgressSteps({
      status: "failed",
      stage: "matching",
      errorCode: "timeout",
      matchesCreated: 0,
    });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "failed", "pending"]);
    expect(steps[2]!.detail).toBe(searchFailureText("timeout"));
    expect(searchFailureText("no_profile")).toMatch(/target roles/);
    expect(searchFailureText("db_57014")).toMatch(/Nothing was counted/);
  });

  it("knows when a search is active and words the result", () => {
    expect(isSearchActive(null)).toBe(false);
    expect(isSearchActive({ ...base, status: "queued", stage: null })).toBe(true);
    expect(isSearchActive({ ...base, status: "failed", stage: null })).toBe(false);
    expect(matchesText(0)).toMatch(/No new matches/);
    expect(matchesText(1)).toBe("We found 1 new job for you.");
    expect(matchesText(12)).toBe("We found 12 new jobs for you.");
  });
});

describe("scoring for the search", () => {
  it("puts a fitting job above the minimum and an unrelated one below", () => {
    const input = parseSearchInput(INPUT)!;
    expect(scoreJob(STRONG, input.profile, input.preferences, NOW).score).toBeGreaterThanOrEqual(
      JOB_SEARCH.minMatchScore,
    );
    expect(scoreJob(WEAK, input.profile, input.preferences, NOW).score).toBeLessThan(
      JOB_SEARCH.minMatchScore,
    );
  });

  it("matches skills as whole words", () => {
    expect(mentionsSkill("we use go, rust and node.js", "Go")).toBe(true);
    expect(mentionsSkill("a good team", "Go")).toBe(false);
    expect(mentionsSkill("strong c++ skills", "C++")).toBe(true);
    expect(mentionsSkill("node.js services", "Node.js")).toBe(true);
    expect(mentionsSkill("javascript", "Java")).toBe(false);
  });

  it("keeps a job whose title shares no word with the targets below the minimum", () => {
    const input = parseSearchInput(INPUT)!;
    const offTitle = { ...STRONG, title: "Talent Partner" };
    const result = scoreJob(offTitle, input.profile, input.preferences, NOW);
    expect(result.score).toBeLessThanOrEqual(NO_TITLE_MATCH_CAP);
    expect(result.score).toBeLessThan(JOB_SEARCH.minMatchScore);
  });
});

describe("jobs at the user's own target companies (T40)", () => {
  it("adds them to the pool with a bonus, without counting a job twice", async () => {
    const BORDERLINE = candidate("j-target", "Business Operations Associate", {
      description: "Reporting with SQL.",
      location: "Pune",
      workMode: "onsite",
      postedAt: daysAgo(20),
    });
    const base = scoreJob(
      BORDERLINE,
      parseSearchInput(INPUT)!.profile,
      parseSearchInput(INPUT)!.preferences,
      NOW,
    ).score;
    const { store, saved, finishes } = memoryStore({
      targetCompanyJobs: async (userId, limit) => {
        expect(userId).toBe("user-1");
        expect(limit).toBe(200);
        return [STRONG, BORDERLINE];
      },
    });
    await processSearchRun(run, { sources: [], store, now: NOW });
    const target = saved.find((m) => m.jobId === "j-target");
    if (base + 10 >= JOB_SEARCH.minMatchScore) expect(target?.score).toBe(Math.min(100, base + 10));
    else expect(target).toBeUndefined();
    expect(saved.filter((m) => m.jobId === "j-strong")).toHaveLength(1);
    expect(finishes[0]?.query).toMatchObject({ targetJobs: 2 });
  });

  it("a failing target query does not fail the run", async () => {
    const { store, finishes } = memoryStore({
      targetCompanyJobs: async () => Promise.reject(new Error("db down")),
    });
    await processSearchRun(run, { sources: [], store, now: NOW });
    expect(finishes[0]).toMatchObject({ status: "completed", query: { targetJobs: 0 } });
  });

  it("the store reads target_company_jobs", async () => {
    const calls: Array<{ fn: string; args: unknown }> = [];
    const client: RpcClient = {
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return { data: [{ id: "j1", title: "Analyst", posted_at: null }], error: null };
      },
    };
    const jobs = await createSupabaseSearchStore(client).targetCompanyJobs!("u1", 200, 60);
    expect(jobs.map((j) => j.id)).toEqual(["j1"]);
    expect(calls).toEqual([
      { fn: "target_company_jobs", args: { p_user_id: "u1", p_limit: 200, p_max_age_days: 60 } },
    ]);
  });
});
