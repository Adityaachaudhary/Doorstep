import type { Metadata } from "next";
import Link from "next/link";
import { StartCta } from "@/components/features/marketing/landing-content";
import { HIRING_LISTS } from "@/lib/hiring/lists";

export const metadata: Metadata = {
  title: "Companies hiring this week",
  description: "Lists of companies with public job boards and jobs posted this week, updated every hour.",
};

/** Index of the public hiring lists (task T44, D-071). */
export default function HiringIndexPage() {
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Companies hiring this week</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Companies whose public job board has new jobs in the last 7 days. Each list links to the
        company&apos;s own website. Updated every hour from the job boards Doorstep reads.
      </p>
      <ul className="mt-8 flex flex-col divide-y divide-line border-y border-line">
        {HIRING_LISTS.map((list) => (
          <li key={list.slug} className="py-4">
            <Link
              href={`/hiring/${list.slug}`}
              className="text-h4 text-primary underline-offset-4 hover:underline"
            >
              {list.title}
            </Link>
            <p className="mt-1 text-body-sm text-fg-muted">{list.description}</p>
          </li>
        ))}
      </ul>
      <StartCta />
    </div>
  );
}
