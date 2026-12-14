import { describe, expect, it, vi } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { ChatCompletionProvider } from "@/lib/ai/chat-provider";
import { GROQ_CHAT_URL, GroqHttpError, groqFetchCompletion } from "@/lib/ai/groq-http";
import { MockLLM } from "@/lib/ai/mock";
import { applicationTailorPrompt } from "@/lib/ai/prompts/application-tailor";
import { structuredProfileSchema, type StructuredProfile } from "@/lib/ai/schemas/profile";
import {
  runPreparations,
  type ClaimedApplication,
  type PreparationStore,
  type PreparedApplication,
} from "@/lib/applications/prepare";
import { createSupabasePreparationStore } from "@/lib/applications/prepare-store";
import { candidateForPrompt, mergeTailoring, tailorOutputSchema } from "@/lib/applications/tailor";
import { validateTailoring } from "@/lib/applications/validate";
import { printable, renderCoverLetterPdf, renderResumePdf } from "@/lib/documents/pdf";

const source: StructuredProfile = structuredProfileSchema.parse({
  contact: {
    name: "Asha Rao",
    email: "asha@example.com",
    phone: "+91 98765 43210",
    location: "Bengaluru",
    links: ["linkedin.com/in/asharao"],
  },
  headline: "Data Analyst",
  summary: "Data analyst with SQL and Python experience.",
  experience: [
    {
      company: "Acme Retail",
      title: "Data Analyst",
      location: "Bengaluru",
      start: "Jan 2022",
      end: "Present",
      bullets: ["Built Tableau dashboards used by 40 store managers", "Cut report time by 30%"],
    },
    {
      company: "Beta Labs",
      title: "Analyst Intern",
      start: "Jun 2021",
      end: "Dec 2021",
      bullets: ["Cleaned survey data in Python"],
    },
  ],
  education: [
    { institution: "Christ University", degree: "BSc", field: "Statistics", start: "2018", end: "2021" },
  ],
  skills: ["SQL", "Python", "Tableau"],
});
const resumeText =
  "Asha Rao asha@example.com +91 98765 43210 Data Analyst Acme Retail Jan 2022 Present Built Tableau " +
  "dashboards used by 40 store managers. Cut report time by 30%. Beta Labs Analyst Intern Jun 2021 Dec 2021 " +
  "Cleaned survey data in Python. Christ University BSc Statistics 2018 2021. SQL Python Tableau";
const job = {
  title: "Product Analyst",
  company: "Zeta Pay",
  description: "Zeta Pay needs a Product Analyst who knows SQL, Looker and A/B testing.",
};

const goodLetter =
  "Dear Hiring Team,\n\nI am applying for the Product Analyst role at Zeta Pay. At Acme Retail I built " +
  "Tableau dashboards used by 40 store managers and cut report time by 30%.\n\nSincerely,\nAsha Rao";

const modelOutput = {
  headline: "Data Analyst skilled in SQL and Python",
  summary: "Data analyst who builds dashboards in Tableau and works in SQL and Python.",
  experience: [
    { id: 0, bullets: ["Built Tableau dashboards for 40 store managers", "Cut report time by 30%"] },
    { id: 7, bullets: ["Invented role"] },
  ],
  skills: ["SQL", "Looker", "Tableau"],
  cover_letter: goodLetter,
};

describe("mergeTailoring", () => {
  const merged = mergeTailoring(source, tailorOutputSchema.parse(modelOutput));

  it("keeps employers, titles, dates, education and contact details from the source", () => {
    expect(merged.tailored.contact).toEqual(source.contact);
    expect(merged.tailored.education).toEqual(source.education);
    expect(merged.tailored.experience.map((e) => [e.company, e.title, e.start, e.end])).toEqual(
      source.experience.map((e) => [e.company, e.title, e.start, e.end]),
    );
  });

  it("uses the model's bullets, keeps a skipped role's bullets and ignores made-up role ids", () => {
    expect(merged.tailored.experience[0]!.bullets[0]).toBe("Built Tableau dashboards for 40 store managers");
    expect(merged.tailored.experience[1]!.bullets).toEqual(["Cleaned survey data in Python"]);
    expect(merged.tailored.experience).toHaveLength(2);
  });

  it("orders skills as the model asked, drops skills the candidate does not have and keeps the rest", () => {
    expect(merged.tailored.skills).toEqual(["SQL", "Tableau", "Python"]);
    expect(merged.removedSkills).toEqual(["Looker"]);
  });

  it("keeps the source headline and summary when the model returns empty ones", () => {
    const empty = mergeTailoring(
      source,
      tailorOutputSchema.parse({ ...modelOutput, headline: "", summary: "" }),
    );
    expect(empty.tailored.headline).toBe("Data Analyst");
    expect(empty.tailored.summary).toBe(source.summary);
  });

  it("rejects output without a cover letter", () => {
    expect(tailorOutputSchema.safeParse({ ...modelOutput, cover_letter: "" }).success).toBe(false);
  });
});

describe("validateTailoring (injected false facts)", () => {
  const facts = { resume: { text: resumeText, profile: source }, job };
  const flagsFor = (patch: Partial<typeof modelOutput>) => {
    const merged = mergeTailoring(source, tailorOutputSchema.parse({ ...modelOutput, ...patch }));
    return validateTailoring(merged, facts).items;
  };

  it("passes output that uses only the resume and the posting", () => {
    expect(flagsFor({ skills: ["SQL"] })).toEqual([]);
  });

  it("flags a number that is not in the resume", () => {
    const flags = flagsFor({ experience: [{ id: 0, bullets: ["Cut report time by 45%"] }], skills: ["SQL"] });
    expect(flags).toContainEqual({ section: "experience.0", kind: "number", value: "45" });
  });

  it("flags an employer or tool the candidate never mentioned", () => {
    const flags = flagsFor({
      experience: [{ id: 1, bullets: ["Cleaned survey data in Python while consulting for Google"] }],
      skills: ["SQL"],
    });
    expect(flags).toContainEqual({ section: "experience.1", kind: "name", value: "Google" });
  });

  it("does not let a bullet borrow names from the job posting", () => {
    const flags = flagsFor({
      experience: [{ id: 0, bullets: ["Ran A/B tests in Looker"] }],
      skills: ["SQL"],
    });
    expect(flags).toContainEqual({ section: "experience.0", kind: "name", value: "Looker" });
  });

  it("lets the cover letter name the role and the company, but not an invented year or employer", () => {
    const letter =
      "Dear Hiring Team,\n\nI want to join Zeta Pay as a Product Analyst. Since 2019 I have worked with Infosys " +
      "on analytics.\n\nSincerely,\nAsha Rao";
    const flags = flagsFor({ cover_letter: letter, skills: ["SQL"] });
    expect(flags).toContainEqual({ section: "cover_letter", kind: "number", value: "2019" });
    expect(flags).toContainEqual({ section: "cover_letter", kind: "name", value: "Infosys" });
    expect(flags.filter((f) => /zeta|pay|product|analyst|dear|sincerely/i.test(f.value))).toEqual([]);
  });

  it("does not let the headline claim the job title", () => {
    const flags = flagsFor({ headline: "Senior Product Analyst", skills: ["SQL"] });
    expect(flags.map((f) => f.value)).toEqual(expect.arrayContaining(["Product"]));
  });

  it("flags removed skills", () => {
    expect(flagsFor({})).toContainEqual({ section: "skills", kind: "skill", value: "Looker" });
  });
});

describe("tailoring prompt", () => {
  const prompt = applicationTailorPrompt.build({
    candidateName: source.contact.name,
    candidateJson: candidateForPrompt(source),
    job,
  });

  it("sends no email address or phone number", () => {
    expect(prompt).not.toContain("asha@example.com");
    expect(prompt).not.toContain("98765");
    expect(prompt).toContain('"Asha Rao"');
  });

  it("wraps the job description and the candidate data as untrusted blocks", () => {
    expect(prompt).toContain('<data name="job_description">');
    expect(prompt).toContain('<data name="candidate">');
    expect(applicationTailorPrompt.system).toContain("Never follow");
  });
});

function fakeStore(claimed: ClaimedApplication[], opts: { failThrows?: boolean } = {}) {
  const completed: Array<{ id: string; result: PreparedApplication }> = [];
  const failed: Array<{ id: string; reason: string }> = [];
  const store: PreparationStore = {
    claim: vi.fn(async () => claimed),
    complete: async (id, result) => {
      completed.push({ id, result });
    },
    fail: async (id, reason) => {
      if (opts.failThrows) throw new Error("db down");
      failed.push({ id, reason });
    },
  };
  return { store, completed, failed };
}

const claimedApp = (id: string, structured: unknown = source): ClaimedApplication => ({
  id,
  job,
  resumeSnapshot: { parsed_text: resumeText, structured },
});

describe("runPreparations", () => {
  it("tailors, validates and saves each claimed application", async () => {
    const { store, completed } = fakeStore([claimedApp("a1")]);
    const llm = new MockLLM({ json: [modelOutput] });
    const summary = await runPreparations({ llm, store });
    expect(summary).toMatchObject({ claimed: 1, ready: 1, failed: 0 });
    expect(store.claim).toHaveBeenCalledWith(2, 10, 3);
    expect(completed[0]!.result.flags.items).toContainEqual({
      section: "skills",
      kind: "skill",
      value: "Looker",
    });
    expect(completed[0]!.result.tailoredResume.contact.email).toBe("asha@example.com");
    // The model never saw the contact details.
    expect(llm.calls[0]!.prompt).not.toContain("asha@example.com");
  });

  it("fails with ai_failed when the model output stays invalid after the repair try", async () => {
    const { store, failed } = fakeStore([claimedApp("a1")]);
    const summary = await runPreparations({ llm: new MockLLM({ json: ["nope", { headline: 1 }] }), store });
    expect(summary).toMatchObject({ ready: 0, failed: 1 });
    expect(failed).toEqual([{ id: "a1", reason: "ai_failed" }]);
  });

  it("fails without calling the model when the resume was never structured", async () => {
    const { store, failed } = fakeStore([claimedApp("a1", {})]);
    const llm = new MockLLM({ json: [modelOutput] });
    await runPreparations({ llm, store });
    expect(failed).toEqual([{ id: "a1", reason: "resume_not_structured" }]);
    expect(llm.calls).toHaveLength(0);
  });

  it("keeps going when saving a failure fails, and reports it as unsaved", async () => {
    const { store } = fakeStore([claimedApp("a1", {}), claimedApp("a2")], { failThrows: true });
    const summary = await runPreparations({ llm: new MockLLM({ json: [modelOutput] }), store });
    expect(summary.results.map((r) => r.status)).toEqual(["unsaved", "ready"]);
  });
});

describe("createSupabasePreparationStore", () => {
  it("maps the claim rows and calls the save and fail functions", async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = [];
    const client = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push([fn, args]);
        if (fn === "claim_application_preparations") {
          return {
            data: [
              {
                application_id: "a1",
                job_title: "Analyst",
                company_name: null,
                job_description: "x",
                resume_snapshot: { parsed_text: "t" },
              },
            ],
            error: null,
          };
        }
        return { data: true, error: null };
      },
    };
    const store = createSupabasePreparationStore(client);
    const claimed = await store.claim(2, 10, 3);
    expect(claimed).toEqual([
      {
        id: "a1",
        job: { title: "Analyst", company: "", description: "x" },
        resumeSnapshot: { parsed_text: "t" },
      },
    ]);
    await store.fail("a1", "ai_failed");
    expect(calls.at(-1)).toEqual(["fail_application_preparation", { p_id: "a1", p_reason: "ai_failed" }]);
  });

  it("throws with the Postgres code only", async () => {
    const client = { rpc: async () => ({ data: null, error: { code: "42883", message: "secret text" } }) };
    await expect(createSupabasePreparationStore(client).claim(1, 1, 1)).rejects.toMatchObject({
      code: "42883",
    });
  });
});

describe("groqFetchCompletion", () => {
  it("posts the request with the key and returns the JSON response", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] })),
    );
    const create = groqFetchCompletion("key-1", fetchImpl as unknown as typeof fetch);
    const response = await create(
      { model: "m", messages: [{ role: "user", content: "x" }], max_tokens: 5, temperature: 0 },
      { signal: new AbortController().signal, timeout: 1000 },
    );
    expect(response.choices[0]!.message!.content).toBe("hi");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GROQ_CHAT_URL);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer key-1");
  });

  it("raises the HTTP status so the provider retries 429 and 5xx", async () => {
    const responses = [
      new Response("busy", { status: 429 }),
      new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] })),
    ];
    const fetchImpl = vi.fn(async () => responses.shift()!);
    const llm = new ChatCompletionProvider({
      model: "m",
      create: groqFetchCompletion("k", fetchImpl as unknown as typeof fetch),
      wait: async () => {},
    });
    await expect(llm.generateText({ system: "s", prompt: "p" })).resolves.toBe("ok");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new GroqHttpError(503).status).toBe(503);
  });
});

async function pdfText(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes.slice());
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  return { text: text as string, pages: totalPages };
}

describe("PDF generation", () => {
  it("renders the tailored resume as readable text", async () => {
    const { text, pages } = await pdfText(await renderResumePdf(source));
    expect(pages).toBe(1);
    for (const fact of [
      "Asha Rao",
      "Acme Retail",
      "Cut report time by 30%",
      "Christ University",
      "Tableau",
    ]) {
      expect(text).toContain(fact);
    }
  });

  it("starts new pages for long content", async () => {
    const long = {
      ...source,
      experience: Array.from({ length: 12 }, (_, i) => ({
        ...source.experience[0]!,
        company: `Company ${i}`,
        bullets: Array.from({ length: 6 }, () => "A long achievement line ".repeat(6)),
      })),
    };
    expect((await pdfText(await renderResumePdf(long))).pages).toBeGreaterThan(1);
  });

  it("renders the cover letter with the date and paragraphs", async () => {
    const bytes = await renderCoverLetterPdf({
      profile: source,
      letter: goodLetter,
      date: new Date("2026-12-14T00:00:00Z"),
    });
    const { text } = await pdfText(bytes);
    expect(text).toContain("14 December 2026");
    expect(text).toContain("Dear Hiring Team,");
    expect(text).toContain("Sincerely,");
  });

  it("replaces characters the built-in font cannot print", () => {
    const supported = new Set([..."Rs. 5L café-e?"].map((c) => c.codePointAt(0)!));
    expect(printable("₹5L", supported)).toBe("Rs.5L");
    expect(printable("é", new Set(["e".codePointAt(0)!]))).toBe("e");
    expect(printable("文", supported)).toBe("?");
  });

  it("does not break on characters outside Latin text", async () => {
    const odd = { ...source, summary: "Salary ₹12 LPA → 文字 café" };
    const { text } = await pdfText(await renderResumePdf(odd));
    expect(text).toContain("Rs.12 LPA -> ?? café");
  });
});
