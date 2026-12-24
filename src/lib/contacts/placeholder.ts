import type { EmailFinder } from "./types";

/**
 * Template for another email-finder provider (task T15). Hunter is the real provider (T36, `hunter.ts`).
 * This placeholder is not registered, so it can never run. To add another provider:
 *
 * 1. Get the founder's approval for the provider and record it in docs/Memory.md (terms, cost, data use).
 * 2. Copy this file to `<provider>.ts` and implement `findContacts` with plain `fetch` (it must also run in
 *    the Deno Edge Function): send only the company domain and role hints, never user data; pass
 *    `signal` to `fetch`; never log the API key, request URL with the key, or returned addresses.
 * 3. Map the provider's verification result to `emailStatus`: only addresses the provider has verified as
 *    deliverable are "valid"; catch-all or unverified ones are "risky".
 * 4. Register it in `catalog.ts` and add it to `scripts/build-edge-shared.mjs`.
 *
 * Nothing outside `src/lib/contacts` changes: the lookup, storage and routing code only sees `EmailFinder`.
 */
export function createPlaceholderFinder(): EmailFinder {
  return {
    id: "placeholder",
    async findContacts() {
      throw new Error("The email-finder provider is not chosen yet.");
    },
  };
}
