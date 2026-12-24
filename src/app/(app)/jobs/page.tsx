import type { Metadata } from "next";
import Link from "next/link";
import { JobFiltersPanel } from "@/components/features/jobs/job-filters";
import { RefreshJobsButton } from "@/components/features/job-search/refresh-jobs-button";
import { LeadList } from "@/components/features/leads/lead-list";
import { TargetCompanies } from "@/components/features/leads/target-companies";
import { FeedList } from "@/components/features/jobs/feed-list";
import { MobileFilters } from "@/components/features/jobs/mobile-filters";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { filtersToSearchParams, hasActiveFilters, parseJobFilters, type Category } from "@/lib/jobs/filters";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { loadSearchOverview } from "@/server/services/job-search";
import { getJobFeed } from "@/server/services/jobs";
import { listLeads, type LeadItem } from "@/server/services/leads";
import { listTargetCompanies, type TargetCompanyItem } from "@/server/services/target-companies";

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
  const showLeads = filters.category === "outreach" && !hasActiveFilters(filters);
  const [feed, searchOverview, leads, targets] = await Promise.all([
    getJobFeed(filters),
    loadSearchOverview(user.id),
    showLeads ? listLeads(user.id).catch((): LeadItem[] => []) : Promise.resolve([] as LeadItem[]),
    showLeads
      ? listTargetCompanies(user.id).catch((): TargetCompanyItem[] => [])
      : Promise.resolve([] as TargetCompanyItem[]),
  ]);
  const query = filtersToSearchParams(filters).toString();
  const filtered = hasActiveFilters(filters);
  const activeCount = [
    filters.q,
    filters.locations.length,
    filters.workModes.length,
    filters.jobTypes.length,
    filters.experience.length,
    filters.posted !== "any",
    filters.company,
    filters.status !== "active",
  ].filter(Boolean).length;

  const hrefFor = (patch: Partial<typeof filters>) => {
    const qs = filtersToSearchParams({ ...filters, ...patch }).toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  };

  const empty =
    feed.counts.all === 0 && !filtered
      ? {
          title: "No jobs yet",
          description:
            "Your jobs appear after your profile is complete and your first search runs. Broaden your roles or locations if nothing shows up.",
          href: "/onboarding",
          label: "Open setup",
        }
      : filtered
        ? {
            title: "No jobs match these filters",
            description: "Clear a filter or two to see more jobs.",
            href: filters.category === "all" ? "/jobs" : `/jobs?category=${filters.category}`,
            label: "Clear filters",
          }
        : {
            title: "No jobs in this tab",
            description: "Jobs move here as Doorstep checks each company for a contact.",
            href: "/jobs",
            label: "Show all jobs",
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
        <aside className="hidden lg:block">
          <div className="rounded-panel border border-line bg-surface p-4">
            <JobFiltersPanel filters={filters} idPrefix="filters" />
          </div>
        </aside>

        <section aria-label="Job results" className="flex flex-col gap-4">
          <div className="lg:hidden">
            <MobileFilters activeCount={activeCount}>
              <JobFiltersPanel filters={filters} idPrefix="filters-mobile" />
            </MobileFilters>
          </div>
          {leads.length > 0 ? <LeadList items={leads} /> : null}
          {showLeads ? <TargetCompanies items={targets} /> : null}
          {feed.items.length === 0 ? (
            <EmptyState
              title={empty.title}
              description={empty.description}
              action={
                <Link href={empty.href} className={cn(buttonVariants({ variant: "secondary" }))}>
                  {empty.label}
                </Link>
              }
            />
          ) : (
            <FeedList
              key={query}
              items={feed.items}
              next={feed.next}
              query={query}
              status={filters.status}
              total={feed.counts[filters.category]}
            />
          )}
        </section>
      </div>
    </>
  );
}
