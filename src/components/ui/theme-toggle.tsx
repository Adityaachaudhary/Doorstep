"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import * as React from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

function useMounted() {
  return React.useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}

/** Top bar control: cycles light, dark, system. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const current = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[2];
  const next =
    OPTIONS[(OPTIONS.findIndex((o) => o.value === current.value) + 1) % OPTIONS.length] ?? OPTIONS[0];

  return (
    <button
      type="button"
      onClick={() => setTheme(next.value)}
      aria-label={`Theme: ${mounted ? current.label : "System"}. Switch to ${next.label}.`}
      className="inline-flex size-10 items-center justify-center rounded-control text-fg-muted hover:bg-surface-muted hover:text-fg"
    >
      {mounted ? (
        <current.Icon className="size-5" strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <span className="size-5" />
      )}
    </button>
  );
}

/** Settings control: segmented Light, Dark, System. */
export function ThemeSelect() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="inline-flex rounded-control border border-line-strong bg-surface p-0.5"
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(value)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-tag px-3 text-body-sm font-semibold",
              active ? "bg-primary-soft text-primary" : "text-fg-muted hover:text-fg",
            )}
          >
            <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
