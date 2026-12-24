/**
 * Comparison pages (task T44, D-071). Each fact about another product is what its public pages or a public listing
 * said on `checkedOn`, with the source linked. No prices: they change and were not confirmed. `reviewed` stays
 * false until the founder checks a page before launch; an unreviewed page is not indexed by search engines.
 */

export interface Comparison {
  slug: string;
  name: string;
  title: string;
  description: string;
  checkedOn: string;
  reviewed: boolean;
  /** One paragraph on what the other product is, in its own terms. */
  summary: string;
  rows: Array<{ topic: string; them: string; doorstep: string }>;
  /** When the other product is the better choice. */
  chooseThem: string[];
  sources: Array<{ label: string; url: string }>;
}

const DOORSTEP = {
  jobs: "Searches public company job boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Keka) and public job APIs, and matches jobs to your profile.",
  email:
    "Drafts an email to a person it found at the company, from your resume details only. You approve every email; it sends from your own Gmail.",
  apply:
    "When it finds no one to email, it tailors your resume and writes a cover letter. You review them and apply on the employer's site yourself.",
  submits: "Never. Doorstep does not submit applications and never asks for job site passwords.",
};

export const COMPARISONS: Comparison[] = [
  {
    slug: "backdoor",
    name: "Backdoor",
    title: "Doorstep and Backdoor compared",
    description:
      "How Doorstep and Backdoor differ: which jobs they find, who you email, and what you approve.",
    checkedOn: "2026-12-24",
    reviewed: false,
    summary:
      "Backdoor (also listed as Hiring Right Now) is described in public listings as an AI agent that picks startups each morning, drafts emails to their founders, and sends the first email from your Gmail after you approve it. The listing says follow-ups in a thread are handled automatically.",
    rows: [
      {
        topic: "Which companies",
        them: "Startups, from pre-seed to Series C, per its listing.",
        doorstep: `Any company with a public job board, startup or not. ${DOORSTEP.jobs}`,
      },
      {
        topic: "Outreach",
        them: "Drafts emails to founders; you approve the first email in each thread, per its listing.",
        doorstep: DOORSTEP.email,
      },
      {
        topic: "Follow-ups",
        them: "Handled automatically within the thread, per its listing.",
        doorstep: "Doorstep drafts a follow-up when it is due. You approve it like any other email.",
      },
      {
        topic: "When there is no one to email",
        them: "Not described in the listing.",
        doorstep: DOORSTEP.apply,
      },
    ],
    chooseThem: [
      "You only want founder outreach at early-stage startups.",
      "You are happy for follow-ups to go out without approving each one.",
    ],
    sources: [
      {
        label: "AIToolly listing for Hiring Right Now",
        url: "https://aitoolly.com/product/hiring-right-now",
      },
      { label: "Dodo Payments index entry for Backdoor", url: "https://index.dodopayments.com/backdoor" },
    ],
  },
  {
    slug: "nextgenapply",
    name: "NextGenApply",
    title: "Doorstep and application services such as NextGenApply",
    description: "Doorstep compared with services where people apply to jobs for you, such as NextGenApply.",
    checkedOn: "2026-12-24",
    reviewed: false,
    summary:
      "NextGenApply is one of the services where a person or team applies to jobs on your behalf. We could not confirm its current details from public pages on the date below, so this page compares how that kind of service generally works, not NextGenApply's exact offer.",
    rows: [
      {
        topic: "Who applies",
        them: "Someone else submits applications in your name, usually with your job site logins.",
        doorstep: `You do. ${DOORSTEP.submits}`,
      },
      {
        topic: "Volume",
        them: "Often many applications a week, chosen by the service.",
        doorstep:
          "Fewer, chosen with you: jobs that match your profile, each with a tailored resume and cover letter or an email to a real person.",
      },
      { topic: "Outreach", them: "Usually not part of the service.", doorstep: DOORSTEP.email },
      {
        topic: "What you check",
        them: "Varies by service; you may not see each application before it is sent.",
        doorstep: "Every email before it is sent, and every resume and cover letter before you use it.",
      },
    ],
    chooseThem: [
      "You want someone else to spend the time submitting applications.",
      "You are comfortable sharing job site logins with a service.",
    ],
    sources: [],
  },
  {
    slug: "naukri",
    name: "Naukri",
    title: "Doorstep and Naukri compared",
    description: "How Doorstep differs from Naukri, the Indian job board, and how to use both.",
    checkedOn: "2026-12-24",
    reviewed: false,
    summary:
      "Naukri is a large Indian job board. You keep a profile there, apply to jobs listed on Naukri, and recruiters search its resume database. It sells paid services that it says make your profile more visible to recruiters; it does not promise interviews.",
    rows: [
      {
        topic: "Which jobs",
        them: "Jobs posted on Naukri.",
        doorstep: `${DOORSTEP.jobs} Doorstep does not show Naukri jobs.`,
      },
      {
        topic: "How you apply",
        them: "Apply on Naukri, or wait for recruiters to find your profile.",
        doorstep: `${DOORSTEP.apply} Or email a person at the company. ${DOORSTEP.email}`,
      },
      {
        topic: "Reaching a person",
        them: "Recruiters contact you through Naukri.",
        doorstep:
          "Doorstep looks for a founder, hiring manager or recruiter at the company, and drafts your email to them.",
      },
    ],
    chooseThem: [
      "You want the many jobs posted only on Naukri.",
      "You want recruiters to find you through a resume database.",
    ],
    sources: [{ label: "Naukri", url: "https://www.naukri.com/" }],
  },
];

export function findComparison(slug: string): Comparison | null {
  return COMPARISONS.find((c) => c.slug === slug) ?? null;
}
