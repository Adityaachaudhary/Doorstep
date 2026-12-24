import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { buildDigestEmail, digestOneClickUrl, digestUnsubscribeUrl } from "@/lib/digest/email";
import { mailerFromEnv, resendMailer, type TransactionalMail } from "@/lib/digest/mailer";
import { runDigests, type ClaimedDigest } from "@/lib/digest/run";
import { answersToPreferences, decodeAnswers, encodeAnswers, previewAnswersSchema } from "@/lib/preview/quiz";
import { hashNetworkAddress } from "@/server/services/preview";

/** T42: the public preview quiz and the daily digest. */

const answers = previewAnswersSchema.parse({
  role: "  Data   Analyst ",
  level: "entry",
  location: "Pune",
  remote: "any",
  region: "india",
});

describe("preview quiz", () => {
  it("cleans and validates the five answers", () => {
    expect(answers).toEqual({
      role: "Data Analyst",
      level: "entry",
      location: "Pune",
      remote: "any",
      region: "india",
    });
    expect(previewAnswersSchema.safeParse({ ...answers, role: "x" }).success).toBe(false);
    expect(previewAnswersSchema.safeParse({ ...answers, level: "intern" }).success).toBe(false);
    expect(previewAnswersSchema.safeParse({ ...answers, remote: "" }).success).toBe(false);
    expect(
      previewAnswersSchema.parse({ role: "Designer", level: "mid", remote: "yes", region: "any" }).location,
    ).toBe("");
  });

  it("round-trips the cookie and ignores a changed one", () => {
    const value = encodeAnswers(answers);
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeAnswers(value)).toEqual(answers);
    expect(decodeAnswers(encodeAnswers({ ...answers, role: "Zoë Analyst" }))?.role).toBe("Zoë Analyst");
    expect(decodeAnswers("not-base64!")).toBeNull();
    expect(decodeAnswers(btoa(JSON.stringify({ ...answers, level: "boss" })))).toBeNull();
    expect(decodeAnswers(undefined)).toBeNull();
    expect(decodeAnswers("a".repeat(3000))).toBeNull();
  });

  it("fills onboarding step 1 from the answers", () => {
    expect(answersToPreferences(answers)).toEqual({
      targetRoles: ["Data Analyst"],
      targetLocations: ["Pune", "India", "Remote"],
      workModes: [],
      experienceLevel: "entry",
    });
    expect(answersToPreferences({ ...answers, location: "", remote: "yes", region: "any" })).toMatchObject({
      targetLocations: ["Remote"],
      workModes: ["remote"],
    });
    expect(answersToPreferences({ ...answers, remote: "no" }).workModes).toEqual(["hybrid", "onsite"]);
  });

  it("hashes the network address and never keeps it", () => {
    const hash = hashNetworkAddress("203.0.113.7");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("203");
    expect(hashNetworkAddress(" 203.0.113.7 ")).toBe(hash);
    expect(hashNetworkAddress("203.0.113.8")).not.toBe(hash);
  });
});

const APP = "https://doorstep.example/";
const job = (n: number) => ({
  id: `j${n}`,
  title: `Analyst ${n}`,
  company: `Co ${n}`,
  location: n % 2 ? "Pune" : null,
  score: 80 - n,
});

describe("digest email", () => {
  it("lists the jobs, links to the feed and has an unsubscribe link", () => {
    const unsub = digestUnsubscribeUrl(APP, "0b6a3f1e-3a43-4a38-9d2b-2d0d8a8f6c11");
    const { subject, text } = buildDigestEmail({
      name: "Asha Rao",
      total: 12,
      jobs: [job(1), job(2)],
      appUrl: APP,
      unsubscribeUrl: unsub,
    });
    expect(subject).toBe("12 new job matches on Doorstep");
    expect(text).toContain("Hi Asha,");
    expect(text).toContain("- Analyst 1 at Co 1 (Pune)");
    expect(text).toContain("- Analyst 2 at Co 2\n");
    expect(text).toContain("- and 10 more");
    expect(text).toContain("https://doorstep.example/jobs");
    expect(text).toContain(`Stop these emails: ${unsub}`);
    expect(unsub).toBe("https://doorstep.example/digest/unsubscribe/0b6a3f1e-3a43-4a38-9d2b-2d0d8a8f6c11");
    expect(digestOneClickUrl(APP, "tok")).toBe("https://doorstep.example/api/digest/unsubscribe?token=tok");
  });

  it("keeps job text on one line and uses the singular for one job", () => {
    const { subject, text } = buildDigestEmail({
      name: null,
      total: 1,
      jobs: [{ ...job(1), title: "Analyst\r\nBcc: x@y.example" }],
      appUrl: APP,
      unsubscribeUrl: "https://doorstep.example/u",
    });
    expect(subject).toBe("1 new job match on Doorstep");
    expect(text.startsWith("Hi,")).toBe(true);
    expect(text).toContain("- Analyst Bcc: x@y.example at Co 1");
    expect(text).not.toMatch(/\r/);
  });
});

describe("digest mailer", () => {
  it("is off without an approved provider and its secrets", () => {
    expect(mailerFromEnv(() => undefined)).toBeNull();
    const env = (values: Record<string, string>) => (name: string) => values[name];
    expect(mailerFromEnv(env({ DIGEST_EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k" }))).toBeNull();
    expect(
      mailerFromEnv(env({ DIGEST_EMAIL_PROVIDER: "other", RESEND_API_KEY: "k", DIGEST_FROM: "a@b.c" })),
    ).toBeNull();
    expect(
      mailerFromEnv(
        env({
          DIGEST_EMAIL_PROVIDER: "Resend",
          RESEND_API_KEY: "k",
          DIGEST_FROM: "Doorstep <hi@doorstep.example>",
        }),
      )?.provider,
    ).toBe("resend");
  });

  it("posts plain text with a one-click unsubscribe header", async () => {
    const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
    const mailer = resendMailer({
      apiKey: "re_test",
      from: "Doorstep <hi@doorstep.example>",
      fetch: async (url, init) => {
        calls.push({ url, body: init.body, headers: init.headers });
        return { ok: true, status: 200 };
      },
    });
    const mail: TransactionalMail = {
      to: "asha@example.com",
      subject: "2 new job matches",
      text: "Hi",
      oneClickUrl: "https://doorstep.example/api/digest/unsubscribe?token=t",
    };
    expect(await mailer.send(mail)).toEqual({ ok: true });
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect(calls[0]!.headers.Authorization).toBe("Bearer re_test");
    const body = JSON.parse(calls[0]!.body);
    expect(body).toMatchObject({ to: ["asha@example.com"], subject: "2 new job matches", text: "Hi" });
    expect(body.html).toBeUndefined();
    expect(body.headers).toEqual({
      "List-Unsubscribe": "<https://doorstep.example/api/digest/unsubscribe?token=t>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(await mailer.send({ ...mail, subject: "x\r\nBcc: a@b.c" })).toEqual({
      ok: false,
      code: "invalid_mail",
      retryable: false,
    });
  });

  it("reports provider errors as codes", async () => {
    const status = (s: number) =>
      resendMailer({ apiKey: "k", from: "a@b.c", fetch: async () => ({ ok: false, status: s }) });
    const mail: TransactionalMail = {
      to: "a@b.c",
      subject: "s",
      text: "t",
      oneClickUrl: "https://x.example/u",
    };
    expect(await status(429).send(mail)).toEqual({ ok: false, code: "http_429", retryable: true });
    expect(await status(422).send(mail)).toEqual({ ok: false, code: "http_422", retryable: false });
    const down = resendMailer({
      apiKey: "k",
      from: "a@b.c",
      fetch: async () => {
        throw new Error("down");
      },
    });
    expect(await down.send(mail)).toEqual({ ok: false, code: "network", retryable: true });
  });
});

describe("digest run", () => {
  it("sends one email per claimed user and counts failures by code", async () => {
    const claimed: ClaimedDigest[] = [
      {
        userId: "u1",
        email: "one@example.com",
        name: "One",
        unsubscribeToken: "t1",
        total: 15,
        jobs: Array.from({ length: 12 }, (_, i) => job(i)),
      },
      {
        userId: "u2",
        email: "two@example.com",
        name: null,
        unsubscribeToken: "t2",
        total: 1,
        jobs: [job(1)],
      },
    ];
    const sent: TransactionalMail[] = [];
    const summary = await runDigests({
      store: { claim: async (limit) => (expect(limit).toBe(50), claimed) },
      mailer: {
        provider: "test",
        send: async (mail) => {
          sent.push(mail);
          return mail.to.startsWith("two") ? { ok: false, code: "http_500", retryable: true } : { ok: true };
        },
      },
      appUrl: APP,
    });
    expect(summary).toEqual({ claimed: 2, sent: 1, failed: 1, codes: { http_500: 1 } });
    expect(sent[0]!.text.match(/^- Analyst/gm)).toHaveLength(10);
    expect(sent[0]!.oneClickUrl).toBe("https://doorstep.example/api/digest/unsubscribe?token=t1");
    expect(JSON.stringify(summary)).not.toContain("@");
  });
});
