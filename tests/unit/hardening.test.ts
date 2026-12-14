import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { redact } from "@/lib/logger";
import { enforceUserRateLimit, resetRateLimits } from "@/lib/rate-limit";

/** T31: log review, rate limit review and output safety, checked on the source so they stay true. */

const ROOT = path.resolve(import.meta.dirname, "../..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === "node_modules" || name === "_shared") continue;
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const files = [...sourceFiles(path.join(ROOT, "src")), ...sourceFiles(path.join(ROOT, "supabase/functions"))];
const read = (f: string) => readFileSync(f, "utf8");

/** Every logger call with its argument text (calls span several lines). */
function loggerCalls(): Array<{ file: string; call: string }> {
  const calls: Array<{ file: string; call: string }> = [];
  for (const file of files) {
    const text = read(file);
    const re = /logger\.(debug|info|warn|error)\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      let depth = 1;
      let i = m.index + m[0].length;
      for (; i < text.length && depth > 0; i++) {
        if (text[i] === "(") depth++;
        else if (text[i] === ")") depth--;
      }
      calls.push({ file: path.relative(ROOT, file), call: text.slice(m.index, i) });
    }
  }
  return calls;
}

describe("logger redaction", () => {
  it("redacts sensitive keys, email addresses and nested values", () => {
    const out = redact({
      email: "ann@example.com",
      body: "Hi there",
      note: "contact ann.lee@example.com now",
      nested: { refreshToken: "x", list: ["bob@example.org", { password: "p" }] },
      err: new Error("failed for carl@example.net"),
    });
    expect(out.email).toBe("[redacted]");
    expect(out.body).toBe("[redacted]");
    expect(out.note).toBe("contact a***@example.com now");
    expect(out.nested).toEqual({
      refreshToken: "[redacted]",
      list: ["b***@example.org", { password: "[redacted]" }],
    });
    expect(out.err).toBe("failed for c***@example.net");
  });

  it("cuts long strings and deep nesting", () => {
    const out = redact({ long: "x".repeat(1000), deep: { a: { b: { c: { d: { e: 1 } } } } } });
    expect((out.long as string).length).toBe(300);
    expect(JSON.stringify(out.deep)).toContain("[nested]");
  });
});

describe("log review", () => {
  const calls = loggerCalls();

  it("finds the logger calls", () => {
    expect(calls.length).toBeGreaterThan(50);
  });

  it("never logs message content, resume text, addresses, names or raw error messages", () => {
    const forbidden =
      /\.(body|subject|parsed_text|text|email|google_email|full_name|fullName|refresh_token|cover_letter|tailored_resume)\b(?!\.length|\s*\?\.length)|\b(storageError|uploadError|deleteError)\.message|error\?\.message/;
    // Boolean(x) logs only whether a value exists.
    const bad = calls
      .filter(({ call }) => forbidden.test(call.replace(/Boolean\([^)]*\)/g, "")))
      .map(({ file, call }) => `${file}: ${call}`);
    expect(bad).toEqual([]);
  });

  it("Edge Functions log event names, counts and error names only", () => {
    const edge = files.filter((f) => f.includes(`${path.sep}functions${path.sep}`) && f.endsWith("index.ts"));
    expect(edge.length).toBeGreaterThan(0);
    for (const file of edge) {
      const text = read(file);
      expect(text).not.toMatch(/console\.(log|error|warn)\([^)]*(error\.message|\.body|\.email)/);
    }
  });
});

describe("output safety", () => {
  it("never renders HTML from data", () => {
    const hits = files.filter((f) => read(f).includes("dangerouslySetInnerHTML"));
    expect(hits).toEqual([]);
  });
});

describe("rate limits", () => {
  it("allows the configured number per minute, then refuses with RATE_LIMITED", () => {
    resetRateLimits();
    for (let i = 0; i < RATE_LIMITS.outreachDraft; i++) enforceUserRateLimit("outreachDraft", "u1");
    expect(() => enforceUserRateLimit("outreachDraft", "u1")).toThrowError(AppError);
    try {
      enforceUserRateLimit("outreachDraft", "u1");
    } catch (e) {
      expect((e as AppError).code).toBe("RATE_LIMITED");
    }
    // Other users and other scopes are counted separately.
    expect(() => enforceUserRateLimit("outreachDraft", "u2")).not.toThrow();
    expect(() => enforceUserRateLimit("resumeRead", "u1")).not.toThrow();
    resetRateLimits();
  });

  it("covers every action that calls the AI, reads files or queues work", () => {
    const expectations: Record<string, string[]> = {
      "src/server/actions/outreach.ts": ["outreachDraft", "outreachApprove"],
      "src/server/actions/applications.ts": ["applicationPrepare", "applicationRegenerate"],
      "src/server/actions/resumes.ts": ["resumeUpload", "resumeRead"],
      "src/server/actions/linkedin.ts": ["linkedinImport"],
    };
    for (const [file, scopes] of Object.entries(expectations)) {
      const text = read(path.join(ROOT, file));
      for (const scope of scopes)
        expect(text, `${file} uses ${scope}`).toContain(`enforceUserRateLimit("${scope}"`);
    }
    const authText = read(path.join(ROOT, "src/server/actions/auth.ts"));
    for (const scope of ["login", "signup", "forgot", "reset", "google"]) {
      expect(authText).toContain(`clientKey("${scope}"`);
    }
    expect(read(path.join(ROOT, "src/app/api/optout/route.ts"))).toContain("rateLimit(");
    expect(read(path.join(ROOT, "src/server/services/ats.ts"))).toContain("rateLimit(");
  });
});
