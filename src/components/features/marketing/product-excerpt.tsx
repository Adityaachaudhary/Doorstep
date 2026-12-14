import { StatusBadge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Timeline } from "@/components/ui/timeline";
import { cn } from "@/lib/utils";

/**
 * Flat excerpt of the real product UI for the landing hero (design.md 5.3): one job as it appears in the
 * jobs list, with its category badge, match score and action, and the status timeline of its email.
 * Static and not interactive; the example job and contact are made up, and the caption says so.
 */
export function ProductExcerpt() {
  return (
    <figure className="flex flex-col gap-2">
      <div className="rounded-panel border border-line bg-surface">
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-h4">Product Analyst</p>
            <p className="truncate text-body-sm text-fg-muted">Acme Labs, Bengaluru, Hybrid</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status="outreach" />
              <span className="tabular text-caption text-fg-muted">Match 86</span>
            </div>
          </div>
          <span
            aria-hidden="true"
            className={cn(buttonVariants({ size: "sm" }), "pointer-events-none self-start")}
          >
            Write email
          </span>
        </div>
        <div className="border-t border-line px-4 py-4">
          <p className="text-caption text-fg-muted">To Priya Shah, Analytics Lead</p>
          <p className="mt-2 rounded-control bg-surface-muted p-3 text-body-sm">
            <span className="font-semibold">Suggested draft.</span> Hi Priya, I saw the Product Analyst role
            and wanted to share how my SQL and experimentation work fits your team.
          </p>
          <div className="mt-4">
            <Timeline
              steps={[
                { label: "Draft", state: "done", timestamp: "Edited by you" },
                { label: "Approved", state: "done", timestamp: "You approved this email" },
                { label: "Sent", state: "current", timestamp: "From your Gmail" },
              ]}
            />
          </div>
        </div>
      </div>
      <figcaption className="text-caption text-fg-muted">
        An example job in Doorstep. The company and contact are made up.
      </figcaption>
    </figure>
  );
}
