import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashUserId, logger, redact, setErrorReporter } from "@/lib/logger";
import {
  buildAlertText,
  runOpsAlerts,
  safeCode,
  validWebhookUrl,
  type AlertStore,
} from "@/lib/observability/alerts";
import { buildEvent, createEnvelopeReporter, parseDsn } from "@/lib/observability/envelope";
import { scrubEvent, scrubUrl } from "@/lib/observability/scrub";
import { sentryOptions } from "@/lib/observability/sentry-options";

// Task T32: error tracking (D-054) must not carry personal data, and alerts must say only what failed.

describe("logger", () => {
  afterEach(() => setErrorReporter(null));

  it("hashes user ids instead of printing them", () => {
    const id = "6f1c2c43-6b1e-4f43-9d1d-2d0f7d5d8e11";
    const out = redact({ userId: id, user_id: id });
    expect(out.userId).toBe(hashUserId(id));
    expect(out.user_id).toBe(hashUserId(id));
    expect(String(out.userId)).toMatch(/^u_[0-9a-f]{8}$/);
    expect(JSON.stringify(out)).not.toContain(id);
  });

  it("sends error lines to the reporter, redacted, and nothing else", () => {
    const seen: Array<[string, Record<string, unknown>]> = [];
    setErrorReporter((event, fields) => seen.push([event, fields]));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    logger.info("a.info", { n: 1 });
    logger.error("a.failed", { email: "ann@example.com", note: "from ann@example.com" });
    expect(seen).toHaveLength(1);
    expect(seen[0]![0]).toBe("a.failed");
    expect(JSON.stringify(seen[0]![1])).not.toContain("ann@example.com");
    expect(info).toHaveBeenCalledTimes(1);
    err.mockRestore();
    info.mockRestore();
  });

  it("keeps logging when the reporter throws", () => {
    setErrorReporter(() => {
      throw new Error("down");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => logger.error("b.failed")).not.toThrow();
    err.mockRestore();
  });
});

describe("Sentry event scrubbing", () => {
  it("drops user, cookies, headers, body and query strings", () => {
    const event = scrubEvent({
      user: { email: "ann@example.com", ip_address: "1.2.3.4" },
      server_name: "host-1",
      request: {
        url: "https://app.test/optout/secret-token?x=1",
        method: "GET",
        headers: { cookie: "sb=1" },
        cookies: { sb: "1" },
        data: { resume: "text" },
        query_string: "code=abc",
      },
    });
    expect(event.user).toBeUndefined();
    expect(event.server_name).toBeUndefined();
    expect(event.request).toEqual({ method: "GET", url: "https://app.test/optout/[token]" });
  });

  it("masks emails in messages and exceptions and redacts extra fields", () => {
    const event = scrubEvent({
      message: "send to ann@example.com failed",
      exception: { values: [{ type: "Error", value: "bad address bob@example.org" }] },
      extra: { token: "t", email: "x@y.com", userId: "abc" },
    });
    const text = JSON.stringify(event);
    expect(text).not.toContain("ann@example.com");
    expect(text).not.toContain("bob@example.org");
    expect(event.extra).toMatchObject({
      token: "[redacted]",
      email: "[redacted]",
      userId: hashUserId("abc"),
    });
  });

  it("drops console breadcrumbs and strips urls from the rest", () => {
    const event = scrubEvent({
      breadcrumbs: [
        { category: "console", message: "resume text here" },
        { category: "fetch", data: { url: "https://api.test/x?key=secret", method: "POST", body: "b" } },
      ],
    });
    expect(event.breadcrumbs).toEqual([
      { category: "fetch", data: { url: "https://api.test/x", method: "POST" } },
    ]);
  });

  it("scrubs urls", () => {
    expect(scrubUrl("https://a.test/applications/1?session_id=cs_1#x")).toBe("https://a.test/applications/1");
    expect(scrubUrl("/optout/abc")).toBe("/optout/[token]");
  });

  it("Sentry options are off without a DSN and never send default PII", () => {
    const off = sentryOptions({ dsn: undefined, environment: "test", tracesSampleRate: 0 });
    expect(off.enabled).toBe(false);
    expect(off.sendDefaultPii).toBe(false);
    const on = sentryOptions({
      dsn: "https://k@o1.ingest.sentry.io/1",
      environment: "test",
      tracesSampleRate: 0,
    });
    expect(on.enabled).toBe(true);
    expect(on.beforeBreadcrumb({ category: "console", message: "x" })).toBeNull();
  });

  it("no session replay or extra integrations are set up", () => {
    for (const file of ["src/instrumentation.ts", "src/instrumentation-client.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/replayIntegration|feedbackIntegration|sendDefaultPii:\s*true/);
    }
  });
});

describe("Edge Function reporter", () => {
  it("parses DSNs", () => {
    expect(parseDsn("https://pub@o12.ingest.sentry.io/345")).toMatchObject({
      publicKey: "pub",
      projectId: "345",
      envelopeUrl: "https://o12.ingest.sentry.io/api/345/envelope/",
    });
    expect(parseDsn("not a dsn")).toBeNull();
    expect(parseDsn("https://o12.ingest.sentry.io/345")).toBeNull();
    expect(parseDsn(undefined)).toBeNull();
  });

  it("sends the error type and event name, never the error message", () => {
    const event = buildEvent(
      {
        service: "send-outreach",
        event: "outreach.send.failed",
        error: new TypeError("row for ann@example.com"),
      },
      { environment: "test" },
    );
    const text = JSON.stringify(event);
    expect(text).not.toContain("ann@example.com");
    expect(text).toContain("TypeError");
    expect(text).toContain("outreach.send.failed");
  });

  it("is off without a DSN and never throws when Sentry is down", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network");
    });
    const off = createEnvelopeReporter({ dsn: undefined, service: "x", fetch: fetchMock as never });
    expect(off.enabled).toBe(false);
    expect(await off.capture("x.failed")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const on = createEnvelopeReporter({
      dsn: "https://pub@o1.ingest.sentry.io/2",
      service: "x",
      fetch: fetchMock as never,
    });
    expect(await on.capture("x.failed", new Error("e"))).toBe(false);
    on.logReporter("y.failed", {});
    await on.flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("posts an envelope with the public key only", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200 });
    });
    const reporter = createEnvelopeReporter({
      dsn: "https://pub@o1.ingest.sentry.io/2",
      service: "sync-jobs",
      fetch: fetchMock as never,
    });
    expect(await reporter.capture("jobs.sync.failed", new Error("boom"))).toBe(true);
    expect(calls[0]!.url).toBe("https://o1.ingest.sentry.io/api/2/envelope/");
    const lines = String(calls[0]!.init.body).trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[2]!).tags).toMatchObject({ function: "sync-jobs", event: "jobs.sync.failed" });
  });
});

describe("failure alerts", () => {
  const summary = {
    windowStart: "2026-12-15T10:00:00.000Z",
    windowEnd: "2026-12-15T10:15:00.000Z",
    failures: [
      { kind: "send-outreach", code: "gmail_auth", count: 2 },
      { kind: "sync-jobs", code: "greenhouse", count: 1 },
      { kind: "send-outreach", code: "send_unknown", count: 3 },
    ],
  };

  it("builds one short message grouped by job", () => {
    const text = buildAlertText(summary)!;
    expect(text.split("\n")[0]).toBe(
      "Doorstep: 6 background failures between 2026-12-15 10:00 UTC and 2026-12-15 10:15 UTC.",
    );
    expect(text).toContain("- send-outreach: send_unknown x3, gmail_auth x2");
    expect(text).toContain("- sync-jobs: greenhouse x1");
    expect(buildAlertText({ ...summary, failures: [] })).toBeNull();
  });

  it("keeps only safe tokens from database codes", () => {
    expect(safeCode("Board X: <script>ann@example.com")).not.toMatch(/[<>@ ]/);
    expect(safeCode("")).toBe("unknown");
    expect(safeCode("http_500")).toBe("http_500");
  });

  it("accepts only https webhooks", () => {
    expect(validWebhookUrl("https://hooks.slack.com/services/x")).not.toBeNull();
    expect(validWebhookUrl("http://hooks.test/x")).toBeNull();
    expect(validWebhookUrl("")).toBeNull();
  });

  function store(failures = summary.failures) {
    const marked: string[] = [];
    const s: AlertStore = {
      summary: async () => ({ ...summary, failures }),
      markChecked: async (until) => {
        marked.push(until);
      },
    };
    return { s, marked };
  }

  it("does nothing without a webhook and keeps the window", async () => {
    const { s, marked } = store();
    const result = await runOpsAlerts({ store: s, webhookUrl: undefined });
    expect(result.status).toBe("disabled");
    expect(marked).toEqual([]);
  });

  it("moves the window when there is nothing to report", async () => {
    const { s, marked } = store([]);
    const fetchMock = vi.fn();
    const result = await runOpsAlerts({
      store: s,
      webhookUrl: "https://hooks.test/x",
      fetch: fetchMock as never,
    });
    expect(result.status).toBe("quiet");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(marked).toEqual([summary.windowEnd]);
  });

  it("posts, then moves the window; a failed post keeps it for the next run", async () => {
    const ok = store();
    const posted: string[] = [];
    const fetchOk = vi.fn(async (_url: string, init: RequestInit) => {
      posted.push(String(init.body));
      return new Response("ok", { status: 200 });
    });
    const sent = await runOpsAlerts({
      store: ok.s,
      webhookUrl: "https://hooks.test/x",
      fetch: fetchOk as never,
    });
    expect(sent).toMatchObject({ status: "sent", failures: 6 });
    expect(ok.marked).toEqual([summary.windowEnd]);
    const body = JSON.parse(posted[0]!);
    expect(body.text).toBe(body.content);

    const bad = store();
    const fetchBad = vi.fn(async () => new Response("no", { status: 404 }));
    const failed = await runOpsAlerts({
      store: bad.s,
      webhookUrl: "https://hooks.test/x",
      fetch: fetchBad as never,
    });
    expect(failed).toMatchObject({ status: "post_failed", httpStatus: 404 });
    expect(bad.marked).toEqual([]);
  });
});
