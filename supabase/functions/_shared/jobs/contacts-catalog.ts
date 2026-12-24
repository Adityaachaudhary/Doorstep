// GENERATED from src/lib/contacts/catalog.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { createHunterEmailFinder } from "./contacts-hunter.ts";
import { mockEmailFinder } from "./contacts-mock.ts";
import type { EmailFinder } from "./contacts-types.ts";

/**
 * Chooses the email finder from settings (tasks T15 and T36). Runtime-neutral: the web app passes its
 * validated env, the `lookup-contacts` Edge Function passes Deno env. Returns null when lookups are off
 * ("none" or empty), the provider is unknown, or its key is missing; callers then leave companies
 * unlooked-up and the pending timeout moves their jobs to Apply directly.
 */

export interface EmailFinderSettings {
  EMAIL_FINDER_PROVIDER?: string;
  EMAIL_FINDER_API_KEY?: string;
  HUNTER_API_KEY?: string;
}

export interface EmailFinderChoice {
  finder: EmailFinder | null;
  /** Why there is no finder. */
  reason?: "off" | "unknown_provider" | "missing_key";
}

export function chooseEmailFinder(
  settings: EmailFinderSettings,
  deps: { fetchImpl?: typeof fetch } = {},
): EmailFinderChoice {
  const id = (settings.EMAIL_FINDER_PROVIDER ?? "").trim().toLowerCase();
  if (id === "" || id === "none") return { finder: null, reason: "off" };
  if (id === "mock") return { finder: mockEmailFinder };
  if (id === "hunter") {
    const apiKey = (settings.HUNTER_API_KEY ?? "").trim();
    if (!apiKey) return { finder: null, reason: "missing_key" };
    return { finder: createHunterEmailFinder({ apiKey, fetchImpl: deps.fetchImpl }) };
  }
  return { finder: null, reason: "unknown_provider" };
}
