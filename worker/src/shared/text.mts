// GENERATED from src/lib/text.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Text helpers with no dependencies, so they also run in Edge Functions (copied into
 * supabase/functions/_shared/jobs by scripts/build-edge-shared.mjs).
 */

/** Lowercase, trimmed, collapsed whitespace. Used for hashing and comparisons. */
export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}
