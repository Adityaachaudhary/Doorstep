import { Skeleton } from "@/components/ui/skeleton";

/** Jobs feed while it loads: header, tabs, filters and rows in the same places as the real page. */
export default function JobsLoading() {
  return (
    <div role="status" aria-label="Loading jobs" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="flex gap-6 border-b border-line pb-2">
        {[64, 80, 104, 72].map((w) => (
          <Skeleton key={w} className="h-5" style={{ width: w }} />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Skeleton className="hidden h-96 lg:block" />
        <ul className="overflow-hidden rounded-panel border border-line bg-surface">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex flex-col gap-2 border-t border-line px-4 py-4 first:border-t-0">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-40" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
