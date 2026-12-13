import type { Metadata } from "next";
import Link from "next/link";
import { JobFiltersPanel } from "@/components/features/jobs/job-filters";
import { RefreshJobsButton } from "@/components/features/job-search/refresh-jobs-button";
import { JobRow } from "@/components/features/jobs/job-row";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { filtersToSearchParams, parseJobFilters, type Category } from "@/lib/jobs/filters";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { loadSearchOverview } from "@/server/services/job-search";
import { getJobFeed } from "@/server/services/jobs";

export const metadata: Metadata = { title: "Jobs" };

const TABS: Array<{ id: Category; label: string }> = [
  { id: "all", label: "All" },
  { id: "outreach", label: "Outreach" },
  { id: "direct_apply", label: "Apply directly" },
  { id: "pending", label: "Checking" },
];

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const filters = parseJobFilters(await searchParams);
  const [feed, searchOverview] = await Promise.all([getJobFeed(filters), loadSearchOverview(user.id)]);
  const totalPages = Math.max(1, Math.ceil(feed.total / feed.pageSize));

  const hrefFor = (patch: Partial<typeof filters>) => {
    const sp = filtersToSearchParams({ ...filters, page: 1, ...patch });
    const qs = sp.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  };

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Jobs matched to your profile. Each one is either Outreach or Apply directly."
        action={<RefreshJobsButton overview={searchOverview} />}
      />

      <nav aria-label="Job categories" className="mb-6 flex gap-6 overflow-x-auto border-b border-line">
        {TABS.map((tab) => {
          const active = filters.category === tab.id;
          return (
            <Link
              key={tab.id}
              href={hrefFor({ category: tab.id })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 text-body-sm font-semibold",
                active ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {tab.label}
              <span className="tabular text-caption text-fg-muted">{feed.counts[tab.id]}</span>
            </Link>
          );
        })}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside>
          <details className="rounded-panel border border-line bg-surface p-4 lg:open:block" open>
            <summary className="cursor-pointer text-body-sm font-semibold lg:hidden">Filters</summary>
            <div className="mt-4 lg:mt-0">
              <JobFiltersPanel filters={filters} />
            </div>
          </details>
        </aside>

        <section aria-label="Job results">
          {feed.items.length === 0 ? (
            <EmptyState
              title={feed.counts.all === 0 ? "No jobs yet" : "No jobs match these filters"}
              description={
                feed.counts.all === 0
                  ? "Your jobs appear after your profile is complete and your first search runs. Broaden your roles or locations if nothing shows up."
                  : "Clear a filter or two to see more jobs."
              }
              action={
                <Link
                  href={feed.counts.all === 0 ? "/onboarding" : "/jobs"}
                  className={cn(buttonVariants({ variant: "secondary" }))}
                >
                  {feed.counts.all === 0 ? "Open setup" : "Clear filters"}
                </Link>
              }
            />
          ) : (
            <>
              <ul className="overflow-hidden rounded-panel border border-line bg-surface">
                {feed.items.map((item) => (
                  <JobRow key={item.job_id} item={item} />
                ))}
              </ul>
              <div className="mt-4 flex items-center justify-between text-body-sm text-fg-muted">
                <span className="tabular">
                  Page {filters.page} of {totalPages}, {feed.total} jobs
                </span>
                <span className="flex gap-3">
                  {filters.page > 1 ? (
                    <Link
                      className="text-primary underline underline-offset-4"
                      href={hrefFor({ page: filters.page - 1 })}
                    >
                      Previous
                    </Link>
                  ) : null}
                  {filters.page < totalPages ? (
                    <Link
                      className="text-primary underline underline-offset-4"
                      href={hrefFor({ page: filters.page + 1 })}
                    >
                      Show more
                    </Link>
                  ) : null}
                </span>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
