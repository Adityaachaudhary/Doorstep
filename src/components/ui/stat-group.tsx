import Link from "next/link";
import { cn } from "@/lib/utils";

export interface StatItem {
  label: string;
  value: number;
  href: string;
}

/** A row of figures separated by vertical dividers, inside one panel. Each figure links to its list. */
export function StatGroup({ items, className }: { items: StatItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 divide-line sm:flex sm:divide-x", className)}>
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          className="flex-1 px-4 py-3 first:pl-0 hover:bg-surface-muted sm:py-0 sm:hover:bg-transparent"
        >
          <dd className="tabular text-h2">{item.value}</dd>
          <dt className="text-body-sm text-fg-muted">{item.label}</dt>
        </Link>
      ))}
    </dl>
  );
}
