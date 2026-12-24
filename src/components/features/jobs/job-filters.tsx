import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import type { JobFilters } from "@/lib/jobs/filters";
import { SPONSOR_BADGE } from "@/lib/sponsors/badge";
import { humanize } from "@/lib/utils";
import { EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "@/types/domain";

function CheckGroup({
  legend,
  name,
  options,
  selected,
}: {
  legend: string;
  name: string;
  options: readonly string[];
  selected: string[];
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-body-sm font-semibold">{legend}</legend>
      {options.map((option) => (
        <label key={option} className="flex items-center gap-2 text-body-sm">
          <input
            type="checkbox"
            name={name}
            value={option}
            defaultChecked={selected.includes(option)}
            className="size-4 accent-[var(--primary)]"
          />
          {humanize(option)}
        </label>
      ))}
    </fieldset>
  );
}

/** Server-rendered GET form: filters live in the URL, so views are shareable and survive reloads. */
export function JobFiltersPanel({ filters, idPrefix = "f" }: { filters: JobFilters; idPrefix?: string }) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <form method="get" action="/jobs" className="flex flex-col gap-5">
      {filters.category !== "all" ? <input type="hidden" name="category" value={filters.category} /> : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("q")} className="text-body-sm font-semibold">
          Search
        </label>
        <Input id={id("q")} name="q" defaultValue={filters.q} placeholder="Title, company or skill" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("location")} className="text-body-sm font-semibold">
          Location
        </label>
        <Input
          id={id("location")}
          name="location"
          defaultValue={filters.locations.join(", ")}
          placeholder="City or country"
        />
      </div>
      <CheckGroup legend="Work mode" name="workMode" options={WORK_MODES} selected={filters.workModes} />
      <CheckGroup legend="Job type" name="jobType" options={JOB_TYPES} selected={filters.jobTypes} />
      <CheckGroup
        legend="Experience level"
        name="experience"
        options={EXPERIENCE_LEVELS}
        selected={filters.experience}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("posted")} className="text-body-sm font-semibold">
          Posted
        </label>
        <Select id={id("posted")} name="posted" defaultValue={filters.posted}>
          <option value="any">Any time</option>
          <option value="1">Last 24 hours</option>
          <option value="3">Last 3 days</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("company")} className="text-body-sm font-semibold">
          Company
        </label>
        <Input id={id("company")} name="company" defaultValue={filters.company} />
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-body-sm font-semibold">
          <input
            type="checkbox"
            name="sponsor"
            value="1"
            defaultChecked={filters.sponsor}
            aria-describedby={id("sponsor-hint")}
            className="size-4 accent-[var(--primary)]"
          />
          {SPONSOR_BADGE}
        </label>
        <p id={id("sponsor-hint")} className="text-caption text-fg-muted">
          Companies whose name is in US H-1B or UK sponsor records, in the countries you chose in your
          profile. Not a promise that a job offers sponsorship.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("status")} className="text-body-sm font-semibold">
          Status
        </label>
        <Select id={id("status")} name="status" defaultValue={filters.status}>
          <option value="active">All except hidden</option>
          <option value="new">New</option>
          <option value="saved">Saved</option>
          <option value="hidden">Hidden</option>
          <option value="acted">Acted on</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("sort")} className="text-body-sm font-semibold">
          Sort
        </label>
        <Select id={id("sort")} name="sort" defaultValue={filters.sort}>
          <option value="relevance">Relevance</option>
          <option value="newest">Newest</option>
        </Select>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit">Apply filters</Button>
        <Link href="/jobs" className="text-body-sm text-primary underline underline-offset-4">
          Clear
        </Link>
      </div>
    </form>
  );
}
