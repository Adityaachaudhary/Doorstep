import type { Metadata } from "next";
import Link from "next/link";
import { COMPARISONS } from "@/lib/marketing/comparisons";

export const metadata: Metadata = {
  title: "Doorstep compared",
  description: "Honest comparisons of Doorstep with other job search tools.",
  robots: COMPARISONS.every((c) => c.reviewed) ? undefined : { index: false },
};

/** Index of the comparison pages (task T44, D-071). */
export default function CompareIndexPage() {
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">Doorstep compared</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        What other job search tools do, what Doorstep does, and when the other tool is the better choice.
      </p>
      <ul className="mt-8 flex flex-col divide-y divide-line border-y border-line">
        {COMPARISONS.map((c) => (
          <li key={c.slug} className="py-4">
            <Link
              href={`/compare/${c.slug}`}
              className="text-h4 text-primary underline-offset-4 hover:underline"
            >
              {c.title}
            </Link>
            <p className="mt-1 text-body-sm text-fg-muted">{c.description}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
