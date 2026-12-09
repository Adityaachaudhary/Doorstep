import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { buildSourceList } from "@/lib/jobs-sources/catalog";
import type { HashedJob } from "@/lib/jobs-sources/dedupe";
import { SourceHttpError } from "@/lib/jobs-sources/http";
import { runSync, syncErrorReason, type PageRecord, type SyncStore } from "@/lib/jobs-sources/sync";
import {
  createSupabaseSyncStore,
  SyncStoreError,
  toJobRow,
  type RpcClient,
} from "@/lib/jobs-sources/sync-store";
import type { JobPage, JobSource, NormalizedJob } from "@/lib/jobs-sources/types";

function job(id: string, title: string, board = "acme"): NormalizedJob {
  return {
    source: "test",
    sourceKind: "ats_public",
    sourceJobId: id,
    title,
    companyName: "Acme",
    companyDomain: "acme.example",
    location: "Remote",
    description: `${title} description`,
    applyUrl: `https://acme.example/jobs/${id}`,
    postedAt: new Date("2026-12-01T00:00:00Z"),
    raw: { board, id },
  };
}

/** A crawl source that serves fixed pages by cursor ("" is the first page). */
function pagedSource(id: string, pages: Record<string, JobPage | Error>): JobSource & { calls: string[] } {
  const calls: string[] = [];
  return {
    id,
    kind: "ats_public",
    calls,
    async crawl({ cursor }) {
      calls.push(cursor ?? "");
      const page = pages[cursor ?? ""];
      if (!page) return { jobs: [] };
      if (page instanceof Error) throw page;
      return { ...page, jobs: page.jobs.map((j) => ({ ...j, source: id })) };
    },
  };
}

/** In-memory store with the same rules as migration 0014 (claim, upsert keys, cursor). */
function memoryStore(overrides: Partial<SyncStore> = {}) {
  const jobs = new Map<string, HashedJob>(); // key: source|sourceJobId
  const cursors = new Map<string, string | null>();
  const records: PageRecord[] = [];
  const upsertCalls: number[] = [];
  const store: SyncStore = {
    async claim(source) {
      return { cursor: cursors.get(source) ?? null };
    },
    async upsertJobs(batch) {
      upsertCalls.push(batch.length);
      let inserted = 0;
      let updated = 0;
      for (const j of batch) {
        const key = `${j.source}|${j.sourceJobId}`;
        if (jobs.has(key)) updated += 1;
        else inserted += 1;
        jobs.set(key, j);
      }
      return { inserted, updated, skipped: 0 };
    },
    async recordPage(page) {
      records.push(page);
      cursors.set(page.source, page.done ? null : page.nextCursor);
      return { deactivated: page.completedScope ? 1 : 0 };
    },
    async expireStale() {
      return 0;
    },
    ...overrides,
  };
  return { store, jobs, records, upsertCalls };
}

describe("runSync", () => {
  it("syncs one page per source, saves the cursor and logs the counts", async () => {
    const source = pagedSource("greenhouse", {
      "": { jobs: [job("1", "Analyst"), job("2", "Engineer")], nextCursor: "1", completedScope: "acme" },
    });
    const { store, records, jobs } = memoryStore();
    const summary = await runSync({ sources: [source], store });
    expect(source.calls).toEqual([""]);
    expect(jobs.size).toBe(2);
    expect(summary.sources[0]).toMatchObject({
      source: "greenhouse",
      status: "synced",
      fetched: 2,
      inserted: 2,
      deactivated: 1,
      errors: 0,
      sweepDone: false,
    });
    expect(records[0]).toEqual({
      source: "greenhouse",
      nextCursor: "1",
      done: false,
      fetched: 2,
      inserted: 2,
      updated: 0,
      errors: 0,
      errorSummary: null,
      completedScope: "acme",
    });
  });

  it("continues from the saved cursor and closes the sweep on the last page", async () => {
    const source = pagedSource("lever", {
      "": { jobs: [job("1", "Analyst")], nextCursor: "1:0", completedScope: "acme" },
      "1:0": { jobs: [job("2", "Engineer", "beta")], completedScope: "beta" },
    });
    const { store, records } = memoryStore();
    await runSync({ sources: [source], store });
    const second = await runSync({ sources: [source], store });
    expect(source.calls).toEqual(["", "1:0"]);
    expect(second.sources[0]!.sweepDone).toBe(true);
    expect(records[1]).toMatchObject({ nextCursor: null, done: true, completedScope: "beta" });
  });

  it("a failing source does not stop the others", async () => {
    const broken = pagedSource("greenhouse", { "": new Error("boom") });
    const healthy = pagedSource("lever", { "": { jobs: [job("1", "Analyst")] } });
    const { store, records, jobs } = memoryStore();
    const summary = await runSync({ sources: [broken, healthy], store });
    expect(summary.sources.map((s) => [s.source, s.status, s.errors])).toEqual([
      ["greenhouse", "synced", 1],
      ["lever", "synced", 0],
    ]);
    expect(jobs.size).toBe(1);
    // A crawl that threw keeps its place and retries next call; it is not a finished sweep.
    expect(records[0]).toMatchObject({ source: "greenhouse", nextCursor: null, done: false, errors: 1 });
    expect(records[0]!.errorSummary).toBe("crawl: unexpected");
  });

  it("isolates a failed claim, a failed save and a failed record", async () => {
    const a = pagedSource("a", { "": { jobs: [job("1", "One")], nextCursor: "1", completedScope: "acme" } });
    const b = pagedSource("b", { "": { jobs: [job("2", "Two")] } });
    const c = pagedSource("c", { "": { jobs: [job("3", "Three")] } });
    const base = memoryStore();
    const { store, records } = memoryStore({
      claim: async (source) => {
        if (source === "c") throw new SyncStoreError("claim_sync_source", "57014");
        return { cursor: null };
      },
      upsertJobs: async (batch) => {
        if (batch[0]!.source === "a") throw new SyncStoreError("upsert_jobs", "40P01");
        return base.store.upsertJobs(batch);
      },
      recordPage: async (page) => {
        if (page.source === "b") throw new SyncStoreError("record_sync_page", "08006");
        records.push(page);
        return { deactivated: 0 };
      },
    });
    const summary = await runSync({ sources: [a, b, c], store });
    const [ra, rb, rc] = summary.sources;
    // a: save failed -> error recorded, cursor still moves on, the board is NOT treated as complete.
    expect(ra).toMatchObject({ status: "synced", errors: 1, errorSummary: ["save: db_40P01"] });
    expect(records.find((r) => r.source === "a")).toMatchObject({ nextCursor: "1", completedScope: null });
    // b: saved, but logging failed.
    expect(rb).toMatchObject({ status: "failed", inserted: 1, errorSummary: ["record: db_08006"] });
    // c: never claimed, never crawled.
    expect(rc).toMatchObject({ status: "failed", errorSummary: ["claim: db_57014"] });
    expect(c.calls).toEqual([]);
  });

  it("rerunning the same page is idempotent", async () => {
    const pages = { "": { jobs: [job("1", "Analyst"), job("2", "Engineer")] } };
    const { store, jobs } = memoryStore();
    const first = await runSync({ sources: [pagedSource("greenhouse", pages)], store });
    const second = await runSync({ sources: [pagedSource("greenhouse", pages)], store });
    expect(first.sources[0]).toMatchObject({ inserted: 2, updated: 0 });
    expect(second.sources[0]).toMatchObject({ inserted: 0, updated: 2 });
    expect(jobs.size).toBe(2);
  });

  it("keeps board failures in the summary, merges duplicates and saves in batches", async () => {
    const source = pagedSource("greenhouse", {
      "": {
        jobs: [job("1", "A"), job("2", "B"), job("3", "C"), job("4", "D"), job("5", "E"), job("6", "A")],
        nextCursor: "2",
        errors: 1,
        errorSummary: ["board gone: http_404"],
      },
    });
    const { store, upsertCalls, records } = memoryStore();
    const summary = await runSync({ sources: [source], store, batchSize: 2 });
    expect(upsertCalls).toEqual([2, 2, 1]); // 6 fetched, 5 after merging the duplicate "A"
    expect(summary.sources[0]).toMatchObject({ fetched: 6, inserted: 5, errors: 1 });
    expect(records[0]!.errorSummary).toBe("board gone: http_404");
  });

  it("skips sources that are not due and sources that cannot crawl", async () => {
    const searchOnly: JobSource = { id: "adzuna", kind: "api", search: vi.fn() };
    const crawl = pagedSource("greenhouse", { "": { jobs: [job("1", "A")] } });
    const { store } = memoryStore({ claim: async () => null });
    const summary = await runSync({ sources: [searchOnly, crawl], store });
    expect(summary.sources).toHaveLength(1);
    expect(summary.sources[0]).toMatchObject({ source: "greenhouse", status: "not_due", fetched: 0 });
    expect(crawl.calls).toEqual([]);
    expect(searchOnly.search).not.toHaveBeenCalled();
  });

  it("expires stale jobs once per call and survives a failure there", async () => {
    const expireStale = vi.fn(async () => 7);
    const ok = await runSync({ sources: [], store: memoryStore({ expireStale }).store, staleAfterDays: 30 });
    expect(expireStale).toHaveBeenCalledWith(30);
    expect(ok).toEqual({ sources: [], expired: 7, expireFailed: false });
    const failed = await runSync({
      sources: [],
      store: memoryStore({ expireStale: async () => Promise.reject(new Error("x")) }).store,
    });
    expect(failed.expireFailed).toBe(true);
  });
});

describe("syncErrorReason", () => {
  it("gives short codes only", () => {
    expect(syncErrorReason(new SourceHttpError(503, "lever"))).toBe("http_503");
    expect(syncErrorReason(new SyncStoreError("upsert_jobs", "23505"))).toBe("db_23505");
    expect(syncErrorReason({ code: "not a code; drop table" })).toBe("unexpected");
    expect(syncErrorReason(new Error("Key (dedupe_hash)=(secret) exists"))).toBe("unexpected");
  });
});

describe("Supabase sync store", () => {
  const settings = { sweepIntervalMinutes: 180, lockMinutes: 5 };

  function fakeClient(
    answers: Record<string, { data: unknown; error: { code?: string; message?: string } | null }>,
  ) {
    const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
    const client: RpcClient = {
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return answers[fn] ?? { data: null, error: null };
      },
    };
    return { client, calls };
  }

  it("calls the 0014 functions with the right arguments", async () => {
    const { client, calls } = fakeClient({
      claim_sync_source: { data: [{ source: "lever", cursor: "1:100" }], error: null },
      upsert_jobs: { data: { inserted: 1, updated: 2, skipped: 3 }, error: null },
      record_sync_page: { data: 4, error: null },
      expire_stale_jobs: { data: 5, error: null },
    });
    const store = createSupabaseSyncStore(client, settings);
    expect(await store.claim("lever")).toEqual({ cursor: "1:100" });
    const hashed = { ...job("1", "Analyst"), dedupeHash: "h1" };
    expect(await store.upsertJobs([hashed])).toEqual({ inserted: 1, updated: 2, skipped: 3 });
    expect(await store.upsertJobs([])).toEqual({ inserted: 0, updated: 0, skipped: 0 });
    const record: PageRecord = {
      source: "lever",
      nextCursor: "2:0",
      done: false,
      fetched: 1,
      inserted: 1,
      updated: 0,
      errors: 0,
      errorSummary: null,
      completedScope: "acme",
    };
    expect(await store.recordPage(record)).toEqual({ deactivated: 4 });
    expect(await store.expireStale(30)).toBe(5);
    expect(calls.map((c) => c.fn)).toEqual([
      "claim_sync_source",
      "upsert_jobs",
      "record_sync_page",
      "expire_stale_jobs",
    ]);
    expect(calls[0]!.args).toEqual({ p_source: "lever", p_interval_minutes: 180, p_lock_minutes: 5 });
    expect(calls[2]!.args).toMatchObject({ p_cursor: "2:0", p_done: false, p_completed_scope: "acme" });
  });

  it("returns no claim when the function returns no row", async () => {
    const { client } = fakeClient({ claim_sync_source: { data: [], error: null } });
    expect(await createSupabaseSyncStore(client, settings).claim("lever")).toBeNull();
  });

  it("passes on the error code, never the database message", async () => {
    const { client } = fakeClient({
      upsert_jobs: {
        data: null,
        error: { code: "23505", message: "Key (dedupe_hash)=(abc) already exists" },
      },
    });
    const error = await createSupabaseSyncStore(client, settings)
      .upsertJobs([{ ...job("1", "A"), dedupeHash: "h" }])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SyncStoreError);
    expect((error as SyncStoreError).code).toBe("23505");
    expect(String((error as Error).message)).not.toContain("abc");
  });

  it("maps a job to the row upsert_jobs reads", () => {
    const row = toJobRow({ ...job("9", "Analyst"), workMode: "remote", dedupeHash: "h9" });
    expect(row).toEqual({
      source: "test",
      source_kind: "ats_public",
      source_job_id: "9",
      company_name: "Acme",
      company_domain: "acme.example",
      title: "Analyst",
      location: "Remote",
      country: null,
      work_mode: "remote",
      job_type: null,
      experience_level: null,
      description: "Analyst description",
      apply_url: "https://acme.example/jobs/9",
      posted_at: "2026-12-01T00:00:00.000Z",
      dedupe_hash: "h9",
      raw: { board: "acme", id: "9" },
    });
  });
});

describe("source catalog for the sync", () => {
  it("never runs the fixture source against the shared database", () => {
    const warn = vi.fn();
    const ids = buildSourceList(
      { JOB_SOURCES_ENABLED: "Mock, greenhouse, lever", ADZUNA_COUNTRY: "in" },
      { userAgent: "t" },
      { allowMock: false, warn },
    ).map((s) => s.id);
    expect(ids).toEqual(["greenhouse", "lever"]);
    expect(warn).toHaveBeenCalledWith("jobs.source.unknown", "mock");
  });
});

describe("Edge Function copies", () => {
  it("supabase/functions/_shared/jobs matches src (run node scripts/build-edge-shared.mjs)", () => {
    expect(() =>
      execFileSync(process.execPath, ["scripts/build-edge-shared.mjs", "--check"], { stdio: "pipe" }),
    ).not.toThrow();
  });
});
