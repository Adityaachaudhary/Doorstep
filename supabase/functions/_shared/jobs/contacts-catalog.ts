// GENERATED from src/lib/contacts/catalog.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { mockEmailFinder } from "./contacts-mock.ts";
import type { EmailFinder } from "./contacts-types.ts";

/**
 * Chooses the email finder from settings (task T15). Runtime-neutral: the web app passes its validated env,
 * the `lookup-contacts` Edge Function passes Deno env. Returns null when lookups are off ("none" or empty)
 * or the provider is unknown; callers then leave companies unlooked-up and the pending timeout moves their
 * jobs to Apply directly. Real providers are added here (see `placeholder.ts`).
 */

export interface EmailFinderSettings {
  EMAIL_FINDER_PROVIDER?: string;
  EMAIL_FINDER_API_KEY?: string;
}

export interface EmailFinderChoice {
  finder: EmailFinder | null;
  /** Why there is no finder: "off" or "unknown_provider". */
  reason?: "off" | "unknown_provider";
}

export function chooseEmailFinder(settings: EmailFinderSettings): EmailFinderChoice {
  const id = (settings.EMAIL_FINDER_PROVIDER ?? "").trim().toLowerCase();
  if (id === "" || id === "none") return { finder: null, reason: "off" };
  if (id === "mock") return { finder: mockEmailFinder };
  return { finder: null, reason: "unknown_provider" };
}
