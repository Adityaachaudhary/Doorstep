import { describe, expect, it } from "vitest";
import { PLANS } from "@/config/plans";
import { base64ToBytes, base64UrlToBytes, bytesToBase64, bytesToBase64Url } from "@/lib/base64";
import { encryptToken } from "@/lib/gmail/crypto";
import { formatAddress } from "@/lib/gmail/mime";
import { classifySendStatus, createGmailSender, type MailSender, type SendOutcome } from "@/lib/gmail/send";
import {
  buildOutgoingRaw,
  canRetrySend,
  optOutUrl,
  planCaps,
  runSends,
  sendFailureMessage,
  type ClaimedSend,
  type SendStore,
} from "@/lib/outreach/send";

const KEY = bytesToBase64(new Uint8Array(32).fill(5));

function decodeRaw(raw: string) {
  const message = new TextDecoder().decode(base64UrlToBytes(raw));
  const [headers = "", body = ""] = message.split("\r\n\r\n");
  return { headers, body: new TextDecoder().decode(base64ToBytes(body.replace(/\r\n/g, ""))) };
}

function message(n: number, over: Partial<ClaimedSend> = {}): ClaimedSend {
  return {
    id: `m${n}`,
    userId: `u${n}`,
    idempotencyKey: `k${n}`,
    subject: "Product Analyst role",
    body: "Hello Priya,\nI would like to talk.",
    to: "priya@acme.example",
    fromEmail: "ann@gmail.example",
    fromName: "Ann Rao",
    refreshTokenEncrypted: "v1.x.y",
    optOutToken: `tok${n}`,
    isFollowup: false,
    threadId: null,
    inReplyTo: null,
    references: [],
    ...over,
  };
}

/** In-memory version of the claim and its compare-and-set: only approved rows are claimed, once. */
function fakeStore(rows: Array<ClaimedSend & { status: string }>) {
  const calls: string[] = [];
  const store: SendStore & { rows: typeof rows; calls: string[] } = {
    rows,
    calls,
    async claim(options) {
      const due = rows.filter((r) => r.status === "approved").slice(0, options.limit);
      for (const r of due) r.status = "sending";
      return due.map(({ status: _status, ...rest }) => rest);
    },
    async complete(id, key) {
      const row = rows.find((r) => r.id === id && r.idempotencyKey === key && r.status === "sending");
      if (row) row.status = "sent";
      calls.push(`complete:${id}`);
    },
    async fail(id, key, code, unknown) {
      const row = rows.find((r) => r.id === id && r.idempotencyKey === key && r.status === "sending");
      if (row) row.status = "failed";
      calls.push(`fail:${id}:${code}:${unknown}`);
    },
    async release(id, key) {
      const row = rows.find((r) => r.id === id && r.idempotencyKey === key && r.status === "sending");
      if (row) row.status = "approved";
      calls.push(`release:${id}`);
    },
  };
  return store;
}

function mockSender(outcomes: SendOutcome[]): MailSender & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    async send(mail) {
      sent.push(mail.raw);
      return outcomes.shift() ?? { status: "sent", messageId: "g1", threadId: "t1" };
    },
  };
}

const APP = "https://doorstep.example/";

describe("send runner", () => {
  it("sends only claimed (approved) emails, once, with the opt-out footer", async () => {
    const store = fakeStore([
      { ...message(1), status: "approved" },
      { ...message(2), status: "draft" },
      { ...message(3), status: "cancelled" },
    ]);
    const sender = mockSender([]);
    const summary = await runSends({ store, sender, appUrl: APP });
    expect(summary).toMatchObject({ claimed: 1, sent: 1, failed: 0 });
    expect(sender.sent).toHaveLength(1);
    const { headers, body } = decodeRaw(sender.sent[0]!);
    expect(headers).toContain('From: "Ann Rao" <ann@gmail.example>');
    expect(headers).toContain("To: priya@acme.example");
    expect(headers).toContain("List-Unsubscribe: <https://doorstep.example/optout/tok1>");
    expect(body).toContain("I would like to talk.");
    expect(body).toContain("opt out here");
    expect(body).toContain("https://doorstep.example/optout/tok1");
    expect(store.rows.map((r) => r.status)).toEqual(["sent", "draft", "cancelled"]);
  });

  it("does not send twice when it runs again", async () => {
    const store = fakeStore([{ ...message(1), status: "approved" }]);
    const sender = mockSender([]);
    await runSends({ store, sender, appUrl: APP });
    const again = await runSends({ store, sender, appUrl: APP });
    expect(again.claimed).toBe(0);
    expect(sender.sent).toHaveLength(1);
  });

  it("fails an unknown outcome and never sends it again", async () => {
    const store = fakeStore([{ ...message(1), status: "approved" }]);
    const sender = mockSender([{ status: "unknown" }]);
    const first = await runSends({ store, sender, appUrl: APP });
    expect(first).toMatchObject({ unknown: 1, sent: 0, released: 0 });
    expect(store.calls).toEqual(["fail:m1:send_unknown:true"]);
    await runSends({ store, sender, appUrl: APP });
    expect(sender.sent).toHaveLength(1);
    expect(store.rows[0]!.status).toBe("failed");
  });

  it("treats a sender that throws as an unknown outcome", async () => {
    const store = fakeStore([{ ...message(1), status: "approved" }]);
    const sender: MailSender = {
      send: () => Promise.reject(new Error("boom")),
    };
    const summary = await runSends({ store, sender, appUrl: APP });
    expect(summary.unknown).toBe(1);
    expect(store.calls).toEqual(["fail:m1:send_unknown:true"]);
  });

  it("releases a temporary refusal and fails a definite one with a refund", async () => {
    const store = fakeStore([
      { ...message(1), status: "approved" },
      { ...message(2), status: "approved" },
    ]);
    const sender = mockSender([
      { status: "not_sent", code: "google_unavailable", retry: true },
      { status: "not_sent", code: "gmail_auth", retry: false },
    ]);
    const summary = await runSends({ store, sender, appUrl: APP });
    expect(summary).toMatchObject({ released: 1, failed: 1 });
    expect(store.calls).toEqual(["release:m1", "fail:m2:gmail_auth:false"]);
    expect(store.rows.map((r) => r.status)).toEqual(["approved", "failed"]);
  });

  it("fails an email whose headers are unsafe without sending it", async () => {
    const store = fakeStore([
      { ...message(1, { to: "a@b.example\r\nBcc: x@y.example" }), status: "approved" },
    ]);
    const sender = mockSender([]);
    const summary = await runSends({ store, sender, appUrl: APP });
    expect(sender.sent).toHaveLength(0);
    expect(summary.failed).toBe(1);
    expect(store.calls).toEqual(["fail:m1:invalid_message:false"]);
  });

  it("keeps going when a result cannot be saved, and reports it", async () => {
    const store = fakeStore([
      { ...message(1), status: "approved" },
      { ...message(2), status: "approved" },
    ]);
    store.complete = async (id) => {
      if (id === "m1") throw new Error("db down");
    };
    const summary = await runSends({ store, sender: mockSender([]), appUrl: APP });
    expect(summary.results.map((r) => r.status)).toEqual(["unsaved", "sent"]);
    expect(summary.sent).toBe(1);
  });

  it("logs codes only, never addresses or text", async () => {
    const store = fakeStore([{ ...message(1), status: "approved" }]);
    const summary = await runSends({ store, sender: mockSender([]), appUrl: APP });
    const text = JSON.stringify(summary);
    expect(text).not.toContain("priya");
    expect(text).not.toContain("talk");
    expect(text).not.toContain("m1");
  });
});

describe("claim options", () => {
  it("passes each plan's daily and monthly caps", () => {
    const caps = planCaps();
    // Free can send a few real emails (D-062): 10 a month, at most 2 a day.
    expect(caps.free).toEqual({ daily: 2, monthly: 10 });
    expect(caps.pro).toEqual({
      daily: PLANS.pro.maxDailySendCap,
      monthly: PLANS.pro.limits.outreach_sent,
    });
  });
  it("builds the opt-out link from the app URL", () => {
    expect(optOutUrl("https://d.example//", "abc")).toBe("https://d.example/optout/abc");
  });
  it("explains every failure and blocks retry only for blocked recipients", () => {
    expect(sendFailureMessage("send_unknown")).toContain("Sent folder");
    expect(sendFailureMessage("nope")).toContain("not sent");
    expect(canRetrySend("recipient_blocked")).toBe(false);
    expect(canRetrySend("gmail_auth")).toBe(true);
  });
  it("uses the real sender name, encoded when needed", () => {
    expect(formatAddress("Ann Rao", "ann@x.example")).toBe('"Ann Rao" <ann@x.example>');
    expect(formatAddress("", "ann@x.example")).toBe("ann@x.example");
    expect(formatAddress('Ann "x"\r\nBcc: y', "ann@x.example")).not.toMatch(/[\r\n]/);
    expect(formatAddress("Anaïs", "a@x.example")).toMatch(/^=\?UTF-8\?B\?.+\?= <a@x\.example>$/);
    expect(() => formatAddress("A", "a@x.example\r\nBcc: z")).toThrow();
  });
  it("builds the same raw email for the same claim", () => {
    expect(buildOutgoingRaw(message(1), APP)).toBe(buildOutgoingRaw(message(1), APP));
  });
});

describe("base64 helpers", () => {
  it("round-trips bytes and url-safe text", () => {
    const bytes = new Uint8Array([0, 250, 255, 62, 63, 1]);
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
    const url = bytesToBase64Url(bytes);
    expect(url).not.toMatch(/[+/=]/);
    expect([...base64UrlToBytes(url)]).toEqual([...bytes]);
  });
});

describe("Gmail sender", () => {
  const reply = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  async function senderWith(handlers: Array<(url: string) => Response | Promise<Response>>) {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const handler = handlers.shift();
      if (!handler) throw new Error("unexpected call");
      return handler(url);
    }) as typeof fetch;
    const sender = createGmailSender({ clientId: "c", clientSecret: "s", encryptionKey: KEY, fetchImpl });
    const refreshTokenEncrypted = await encryptToken("refresh-1", KEY);
    return { sender, urls, mail: { refreshTokenEncrypted, raw: "cmF3" } };
  }

  it("refreshes the token and sends", async () => {
    const { sender, urls, mail } = await senderWith([
      () => reply(200, { access_token: "at" }),
      () => reply(200, { id: "gm1", threadId: "th1" }),
    ]);
    expect(await sender.send(mail)).toEqual({ status: "sent", messageId: "gm1", threadId: "th1" });
    expect(urls[0]).toContain("oauth2.googleapis.com/token");
    expect(urls[1]).toContain("/messages/send");
  });

  it("does not send when the token is revoked", async () => {
    const { sender, urls, mail } = await senderWith([() => reply(400, { error: "invalid_grant" })]);
    expect(await sender.send(mail)).toEqual({ status: "not_sent", code: "gmail_auth", retry: false });
    expect(urls).toHaveLength(1);
  });

  it("retries later when Google cannot be reached for the token (nothing sent)", async () => {
    const { sender, mail } = await senderWith([
      () => {
        throw new TypeError("network");
      },
    ]);
    expect(await sender.send(mail)).toEqual({ status: "not_sent", code: "google_unavailable", retry: true });
  });

  it("reports an unknown outcome on a send timeout or server error", async () => {
    const timeout = await senderWith([
      () => reply(200, { access_token: "at" }),
      () => {
        throw new DOMException("timeout", "TimeoutError");
      },
    ]);
    expect(await timeout.sender.send(timeout.mail)).toEqual({ status: "unknown" });
    const server = await senderWith([() => reply(200, { access_token: "at" }), () => reply(503)]);
    expect(await server.sender.send(server.mail)).toEqual({ status: "unknown" });
  });

  it("does not send with a token it cannot decrypt", async () => {
    const { sender, urls } = await senderWith([]);
    expect(await sender.send({ refreshTokenEncrypted: "v1.bad.data", raw: "x" })).toMatchObject({
      status: "not_sent",
      code: "internal",
    });
    expect(urls).toHaveLength(0);
  });

  it("classifies Gmail answers", () => {
    expect(classifySendStatus(200)).toBeNull();
    expect(classifySendStatus(429)).toEqual({ status: "not_sent", code: "google_unavailable", retry: true });
    expect(classifySendStatus(401)).toMatchObject({ code: "gmail_auth", retry: false });
    expect(classifySendStatus(403)).toMatchObject({ code: "gmail_forbidden", retry: false });
    expect(classifySendStatus(400)).toMatchObject({ code: "gmail_rejected", retry: false });
    expect(classifySendStatus(500)).toEqual({ status: "unknown" });
  });
});
