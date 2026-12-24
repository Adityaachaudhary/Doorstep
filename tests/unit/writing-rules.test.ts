import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

import { MockLLM } from "@/lib/ai/mock";
import { outreachDraftPrompt } from "@/lib/ai/prompts/outreach-draft";
import { structuredProfileSchema } from "@/lib/ai/schemas/profile";
import { base64ToBytes, base64UrlToBytes } from "@/lib/base64";
import { MAX_ATTACHMENT_BYTES, assertAttachment, buildRawMessage, mimeBoundary } from "@/lib/gmail/mime";
import { generateDraft, type DraftSource } from "@/lib/outreach/draft";
import { buildOutgoingRaw, runSends, type ClaimedSend, type SendStore } from "@/lib/outreach/send";
import { attachmentFileName, isPdf } from "@/server/services/resume-attachment";
import { writingRuleSchema } from "@/server/services/writing-rules";

/** T41: writing rules and the resume attachment. */

const PDF = new TextEncoder().encode("%PDF-1.7\nhello pdf\n%%EOF");
const decode = (raw: string) => new TextDecoder().decode(base64UrlToBytes(raw));

const baseMail = {
  from: "Ann Rao <ann@gmail.example>",
  to: "priya@acme.example",
  subject: "Product Analyst role",
  body: "Hello Priya,\nI would like to talk.",
  optOutUrl: "https://doorstep.example/o/tok",
};

describe("multipart email with a resume", () => {
  it("builds multipart/mixed with the text part and a base64 PDF part", () => {
    const raw = decode(
      buildRawMessage({ ...baseMail, attachment: { filename: "Ann Rao - Resume.pdf", data: PDF } }, "=_b1"),
    );
    expect(raw).toContain('Content-Type: multipart/mixed; boundary="=_b1"');
    expect(raw).toContain('Content-Disposition: attachment; filename="Ann Rao - Resume.pdf"');
    expect(raw).toContain("Content-Type: application/pdf");
    expect(raw.trimEnd().endsWith("--=_b1--")).toBe(true);
    const parts = raw.split("--=_b1");
    const text = parts[1]!.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
    expect(new TextDecoder().decode(base64ToBytes(text))).toContain("Hello Priya");
    const file = parts[2]!.split("\r\n\r\n")[1]!.replace(/\r\n/g, "");
    expect(Array.from(base64ToBytes(file))).toEqual(Array.from(PDF));
    // Every base64 line stays within the 76-character limit.
    for (const line of raw.split("\r\n")) expect(line.length).toBeLessThanOrEqual(998);
  });

  it("sends plain text when nothing is attached", () => {
    const raw = decode(buildRawMessage(baseMail));
    expect(raw).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(raw).not.toContain("multipart");
  });

  it("rejects bad names, oversized files and files that are not PDFs", () => {
    expect(() => assertAttachment({ filename: 'x".pdf\r\nBcc: a@b.c', data: PDF })).toThrow();
    expect(() => assertAttachment({ filename: "resume.exe", data: PDF })).toThrow();
    expect(() =>
      assertAttachment({ filename: "r.pdf", data: new TextEncoder().encode("hello world") }),
    ).toThrow();
    const big = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    big.set(PDF);
    expect(() => assertAttachment({ filename: "r.pdf", data: big })).toThrow();
    expect(assertAttachment({ filename: "r.pdf", data: PDF }).filename).toBe("r.pdf");
  });

  it("makes a boundary without base64 characters that could collide", () => {
    expect(mimeBoundary(() => "ab-cd")).toBe("=_doorstep_abcd");
  });
});

function claimed(over: Partial<ClaimedSend> = {}): ClaimedSend {
  return {
    id: "m1",
    userId: "u1",
    idempotencyKey: "k1",
    subject: "Product Analyst role",
    body: "Hello Priya",
    to: "priya@acme.example",
    fromEmail: "ann@gmail.example",
    fromName: "Ann Rao",
    refreshTokenEncrypted: "v1.x.y",
    optOutToken: "tok1",
    isFollowup: false,
    threadId: null,
    inReplyTo: null,
    references: [],
    ...over,
  };
}

function store(attach: { attach: boolean; path: string | null; name: string | null } | null) {
  const calls: string[] = [];
  let claimedOnce = false;
  const s: SendStore & { calls: string[] } = {
    calls,
    async claim() {
      if (claimedOnce) return [];
      claimedOnce = true;
      return [claimed()];
    },
    async complete(id) {
      calls.push(`complete:${id}`);
    },
    async fail(id, _key, code, unknown) {
      calls.push(`fail:${id}:${code}:${unknown}`);
    },
    async release(id) {
      calls.push(`release:${id}`);
    },
    async attachment() {
      return attach ? { ...attach, bytes: PDF.byteLength } : null;
    },
  };
  return s;
}

describe("sending with the resume", () => {
  const sender = () => {
    const sent: string[] = [];
    return {
      sent,
      async send(mail: { raw: string }) {
        sent.push(mail.raw);
        return { status: "sent" as const, messageId: "g1", threadId: "t1" };
      },
    };
  };

  it("attaches the stored file to a first email", async () => {
    const s = store({ attach: true, path: "u1/resume/r.pdf", name: "Ann Rao - Resume.pdf" });
    const mail = sender();
    const loaded: string[] = [];
    await runSends({
      store: s,
      sender: mail,
      appUrl: "https://doorstep.example/",
      loadFile: async (path) => {
        loaded.push(path);
        return PDF;
      },
    });
    expect(loaded).toEqual(["u1/resume/r.pdf"]);
    expect(s.calls).toEqual(["complete:m1"]);
    expect(decode(mail.sent[0]!)).toContain('filename="Ann Rao - Resume.pdf"');
  });

  it("fails the email as attachment_unavailable, not unknown, when the file is gone", async () => {
    const s = store({ attach: true, path: "u1/resume/r.pdf", name: "Ann Rao - Resume.pdf" });
    const mail = sender();
    await runSends({
      store: s,
      sender: mail,
      appUrl: "https://doorstep.example/",
      loadFile: async () => null,
    });
    expect(mail.sent).toHaveLength(0);
    expect(s.calls).toEqual(["fail:m1:attachment_unavailable:false"]);
  });

  it("sends text only when the email has no attachment", async () => {
    const s = store({ attach: false, path: null, name: null });
    const mail = sender();
    await runSends({
      store: s,
      sender: mail,
      appUrl: "https://doorstep.example/",
      loadFile: async () => PDF,
    });
    expect(decode(mail.sent[0]!)).not.toContain("multipart");
  });

  it("never attaches the resume to a follow-up", () => {
    const raw = buildOutgoingRaw(
      claimed({ isFollowup: true, inReplyTo: "<a@doorstep.example>", references: ["<a@doorstep.example>"] }),
      "https://doorstep.example/",
      undefined,
      { filename: "r.pdf", data: PDF },
    );
    expect(decode(raw)).not.toContain("multipart");
  });
});

const profile = structuredProfileSchema.parse({
  contact: { name: "Asha Rao" },
  summary: "Analyst with SQL.",
  experience: [{ company: "Northwind", title: "Analyst", bullets: ["Built 14 dashboards in SQL"] }],
  skills: ["SQL"],
});

const source: DraftSource = {
  candidateName: "Asha Rao",
  resume: { text: "Asha Rao. Analyst at Northwind. Built 14 dashboards in SQL.", profile },
  linkedin: null,
  job: { title: "Product Analyst", company: "Acme Labs", description: "We need SQL." },
  contact: { name: "Priya Nair", title: "Head of Product" },
};

describe("writing rules in the draft", () => {
  it("puts the rules and the attachment line in the prompt", () => {
    const withRules = outreachDraftPrompt.build({
      candidateName: "Asha Rao",
      candidateJson: "{}",
      linkedinJson: "",
      job: source.job,
      contact: source.contact,
      rules: [
        { kind: "sign_off", text: "Warm regards, Asha" },
        { kind: "fact", text: "I am moving to Bengaluru in March" },
      ],
      resumeAttached: true,
    });
    expect(outreachDraftPrompt.version).toBe(3);
    expect(withRules).toContain('- Sign-off: "Warm regards, Asha"');
    expect(withRules).toContain("I am moving to Bengaluru in March");
    expect(withRules).toContain("resume is attached as a PDF");

    const plain = outreachDraftPrompt.build({
      candidateName: "Asha Rao",
      candidateJson: "{}",
      linkedinJson: "",
      job: source.job,
      contact: source.contact,
    });
    expect(plain).not.toContain("own writing rules");
    expect(plain).toContain("Nothing is attached");
  });

  it("treats a fact rule as true in the honesty check", async () => {
    const body =
      "Hi Priya,\n\nI built 14 dashboards at Northwind and I am moving to Bengaluru in March.\n\nAsha Rao";
    const flagged = await generateDraft(
      new MockLLM({ json: [{ subject: "Product Analyst", body }] }),
      source,
    );
    expect(flagged.flags.items).toContainEqual({ section: "body", kind: "name", value: "Bengaluru" });

    const ruled = await generateDraft(new MockLLM({ json: [{ subject: "Product Analyst", body }] }), {
      ...source,
      rules: [{ kind: "fact", text: "I am moving to Bengaluru in March" }],
    });
    expect(ruled.flags.items.filter((f) => f.value === "Bengaluru")).toEqual([]);
  });

  it("validates a rule as one line of 1 to 300 characters", () => {
    expect(writingRuleSchema.parse({ kind: "avoid", text: "  Never  say\n passionate " })).toEqual({
      kind: "avoid",
      text: "Never say passionate",
    });
    expect(writingRuleSchema.safeParse({ kind: "avoid", text: "   " }).success).toBe(false);
    expect(writingRuleSchema.safeParse({ kind: "avoid", text: "x".repeat(301) }).success).toBe(false);
    expect(writingRuleSchema.safeParse({ kind: "tone", text: "Short" }).success).toBe(false);
  });
});

describe("attachment file", () => {
  it("names the file safely and recognises a PDF", () => {
    expect(attachmentFileName("Asha Rao")).toBe("Asha Rao - Resume.pdf");
    expect(attachmentFileName('Zoë "x"/../Rao')).toBe("Zoe x..Rao - Resume.pdf");
    expect(attachmentFileName("")).toBe("Resume.pdf");
    expect(isPdf(PDF)).toBe(true);
    expect(isPdf(new TextEncoder().encode("<html>"))).toBe(false);
  });
});
