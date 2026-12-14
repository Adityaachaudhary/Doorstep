"use client";

/**
 * A timestamp in the reader's own time zone and locale (the server renders in UTC). The first server render
 * may differ from the browser's, so the hydration warning for this text is suppressed.
 */
export function LocalTime({ value, withDate = true }: { value: string; withDate?: boolean }) {
  const date = new Date(value);
  const text = new Intl.DateTimeFormat(undefined, {
    ...(withDate ? { weekday: "short", day: "numeric", month: "short" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return (
    <time dateTime={date.toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
