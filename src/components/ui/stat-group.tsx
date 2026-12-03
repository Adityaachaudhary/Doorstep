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
    <ul className={cn("grid grid-cols-2 divide-line sm:flex sm:divide-x", className)}>
      {items.map((item) => (
        <li key={item.label} className="flex-1 sm:px-4 sm:first:pl-0">
          <Link
            href={item.href}
            className="flex flex-col rounded-control px-4 py-3 hover:bg-surface-muted sm:px-0 sm:py-0 sm:hover:bg-transparent sm:hover:underline"
          >
            <span className="tabular text-h2">{item.value}</span>
            <span className="text-body-sm text-fg-muted">{item.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
