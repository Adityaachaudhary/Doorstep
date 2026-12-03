import { getServerEnv } from "@/config/env";
import { disabledLinkedInProvider } from "./disabled";
import type { LinkedInProfileProvider } from "./types";

/**
 * Returns the LinkedIn profile provider. Only `disabled` exists in the scaffold. A licensed data provider
 * or a worker adapter is added in task T10, and only after an approval is recorded in docs/Memory.md.
 */
export function getLinkedInProvider(): LinkedInProfileProvider {
  const mode = getServerEnv().LINKEDIN_PROFILE_FETCH;
  if (mode === "disabled") return disabledLinkedInProvider;
  // TODO(T10): return the provider or worker implementation here when approved.
  return disabledLinkedInProvider;
}

export type { LinkedInProfileProvider } from "./types";
export { parseLinkedInProfileUrl } from "./url";
