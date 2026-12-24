/**
 * Public hiring lists (task T44, D-071): companies with an active public job board and jobs posted this week.
 * Company names, job counts and a link to the company's own website only: never contacts, never job pages.
 */

export interface HiringList {
  slug: string;
  title: string;
  description: string;
  ats: string | null;
  country: string | null;
  days: number;
}

const ATS_LABELS: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
  smartrecruiters: "SmartRecruiters",
  keka: "Keka",
};

export const HIRING_LISTS: HiringList[] = [
  {
    slug: "india-this-week",
    title: "Indian companies hiring this week",
    description: "Companies in India with a public job board and jobs posted in the last 7 days.",
    ats: null,
    country: "IN",
    days: 7,
  },
  ...["greenhouse", "lever", "ashby", "keka"].map((ats) => ({
    slug: `india-${ats}-this-week`,
    title: `Indian companies hiring on ${ATS_LABELS[ats]} this week`,
    description: `Companies in India whose ${ATS_LABELS[ats]} job board has jobs posted in the last 7 days.`,
    ats,
    country: "IN",
    days: 7,
  })),
  ...["greenhouse", "lever", "ashby", "workable", "smartrecruiters"].map((ats) => ({
    slug: `${ats}-this-week`,
    title: `Companies hiring on ${ATS_LABELS[ats]} this week`,
    description: `Companies anywhere whose ${ATS_LABELS[ats]} job board has jobs posted in the last 7 days.`,
    ats,
    country: null,
    days: 7,
  })),
];

export function findHiringList(slug: string): HiringList | null {
  return HIRING_LISTS.find((l) => l.slug === slug) ?? null;
}

export function atsLabel(ats: string): string {
  return ATS_LABELS[ats] ?? ats;
}

export interface HiringCompany {
  name: string;
  website: string;
  ats: string;
  country: string | null;
  jobCount: number;
}

/** Only https links to a plain host: the list never links anywhere else. */
export function safeWebsite(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.username) return null;
    return url.origin;
  } catch {
    return null;
  }
}
