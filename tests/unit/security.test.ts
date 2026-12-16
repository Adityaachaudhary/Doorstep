import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "@/lib/gmail/crypto";
import { assertSafeHeader, buildOptOutFooter, buildRawMessage, encodeHeader } from "@/lib/gmail/mime";
import { parseLinkedInProfileUrl } from "@/lib/linkedin/url";
import { redact } from "@/lib/logger";
import { resetRateLimits, rateLimit } from "@/lib/rate-limit";
import { checkLimit } from "@/lib/billing/limits";
import { PLANS } from "@/config/plans";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("token encryption", () => {
  it("round-trips and does not expose the plaintext", async () => {
    const encrypted = await encryptToken("refresh-token-123", KEY);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain("refresh-token-123");
    expect(await decryptToken(encrypted, KEY)).toBe("refresh-token-123");
  });
  it("uses a fresh IV each time", async () => {
    expect(await encryptToken("x", KEY)).not.toBe(await encryptToken("x", KEY));
  });
  it("fails with the wrong key or tampered data", async () => {
    const encrypted = await encryptToken("secret", KEY);
    await expect(decryptToken(encrypted, Buffer.alloc(32, 9).toString("base64"))).rejects.toThrow();
    const parts = encrypted.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -2)}AA`;
    await expect(decryptToken(tampered, KEY)).rejects.toThrow();
  });
  it("rejects a key of the wrong length", async () => {
    await expect(encryptToken("x", Buffer.alloc(16).toString("base64"))).rejects.toThrow();
  });
});

describe("MIME builder", () => {
  const decode = (raw: string) => {
    const message = Buffer.from(raw, "base64url").toString("utf8");
    const [headers = "", body = ""] = message.split("\r\n\r\n");
    return { headers, body: Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8") };
  };

  it("includes headers, the body and the opt-out footer", () => {
    const raw = buildRawMessage({
      from: "Ann <ann@example.com>",
      to: "priya@acme.example",
      subject: "Product Analyst role",
      body: "Hello Priya,\nI would like to talk.",
      optOutUrl: "https://doorstep.example/optout/abc123",
    });
    const { headers, body } = decode(raw);
    expect(headers).toContain("To: priya@acme.example");
    expect(headers).toContain("Subject: Product Analyst role");
    expect(headers).toContain("List-Unsubscribe: <https://doorstep.example/optout/abc123>");
    expect(body).toContain("I would like to talk.");
    expect(body).toContain("https://doorstep.example/optout/abc123");
  });
  it("encodes non-ASCII subjects", () => {
    expect(encodeHeader("Résumé for the role")).toMatch(/^=\?UTF-8\?B\?.+\?=$/);
    expect(encodeHeader("Plain subject")).toBe("Plain subject");
  });
  it("blocks header injection", () => {
    expect(() => assertSafeHeader("a@b.com\r\nBcc: x@y.com", "To")).toThrow();
    expect(() =>
      buildRawMessage({
        from: "a@b.com",
        to: "c@d.com\r\nBcc: z@z.com",
        subject: "s",
        body: "b",
        optOutUrl: "https://x.example/o",
      }),
    ).toThrow();
    expect(encodeHeader("line one\r\nBcc: z@z.com")).not.toMatch(/[\r\n]/);
  });
  it("builds a footer with the link", () => {
    expect(buildOptOutFooter("https://x.example/o")).toContain("https://x.example/o");
  });
});

describe("LinkedIn URL validation", () => {
  it("accepts profile URLs", () => {
    expect(parseLinkedInProfileUrl("https://www.linkedin.com/in/ann-rao/")).toMatchObject({
      ok: true,
      slug: "ann-rao",
    });
    expect(parseLinkedInProfileUrl("https://in.linkedin.com/in/ann-rao")).toMatchObject({ ok: true });
  });
  it("rejects everything else", () => {
    for (const bad of [
      "http://www.linkedin.com/in/ann",
      "https://evil.example/in/ann",
      "https://linkedin.com.evil.example/in/ann",
      "https://www.linkedin.com/company/acme",
      "https://www.linkedin.com/in/ann/extra",
      "not a url",
      "",
    ]) {
      expect(parseLinkedInProfileUrl(bad)).toEqual({ ok: false });
    }
  });
});

describe("logger redaction", () => {
  it("redacts sensitive keys and email addresses", () => {
    const out = redact({
      refreshToken: "abc",
      body: "hello",
      note: "contact priya@acme.example now",
      userId: "u1",
    });
    expect(out.refreshToken).toBe("[redacted]");
    expect(out.body).toBe("[redacted]");
    expect(out.note).toBe("contact p***@acme.example now");
    // User ids are logged as a short hash since T32 (Architecture.md 13).
    expect(out.userId).toMatch(/^u_[0-9a-f]{8}$/);
  });
});

describe("rate limiter", () => {
  it("allows up to the limit then blocks", () => {
    resetRateLimits();
    expect(rateLimit("k", 2, 1000).allowed).toBe(true);
    expect(rateLimit("k", 2, 1000).allowed).toBe(true);
    expect(rateLimit("k", 2, 1000).allowed).toBe(false);
    expect(rateLimit("other", 2, 1000).allowed).toBe(true);
  });
});

describe("plan limits", () => {
  it("blocks at the limit and reports remaining", () => {
    const limit = PLANS.free.limits.job_searches!;
    expect(checkLimit("free", "job_searches", limit - 1)).toMatchObject({ allowed: true, remaining: 1 });
    expect(checkLimit("free", "job_searches", limit)).toMatchObject({ allowed: false, remaining: 0 });
  });
  it("free plan sends at most 10 emails a month (D-062)", () => {
    expect(checkLimit("free", "outreach_sent", 9).allowed).toBe(true);
    expect(checkLimit("free", "outreach_sent", 10).allowed).toBe(false);
    expect(PLANS.free.maxDailySendCap).toBe(2);
  });
  it("unknown plans fall back to free", () => {
    expect(checkLimit("nonsense", "job_searches", 0).limit).toBe(PLANS.free.limits.job_searches);
  });
});
