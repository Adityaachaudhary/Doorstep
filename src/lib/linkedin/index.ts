import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { disabledLinkedInProvider } from "./disabled";
import type { LinkedInProfileProvider } from "./types";
import { parseLinkedInProfileUrl } from "./url";

/**
 * Provider slot (task T10, rules.md section 17). GATED: add an implementation here only after the founder
 * records an approval (and legal advice) in docs/Memory.md section 4. Until then the registry is empty, so
 * setting LINKEDIN_PROFILE_FETCH alone enables nothing.
 *
 * - "provider": a licensed data provider called with LINKEDIN_PROVIDER_API_KEY.
 * - "worker": an adapter in the gated scraper worker (Architecture section 8).
 * Either must fetch only public data for the URL passed in, never log in or use fake accounts.
 */
const APPROVED_PROVIDERS: Partial<Record<"provider" | "worker", LinkedInProfileProvider>> = {};

export function getLinkedInProvider(
  mode = getServerEnv().LINKEDIN_PROFILE_FETCH,
  registry: Partial<Record<"provider" | "worker", LinkedInProfileProvider>> = APPROVED_PROVIDERS,
): LinkedInProfileProvider {
  if (mode === "disabled") return disabledLinkedInProvider;
  return registry[mode] ?? disabledLinkedInProvider;
}

export const INVALID_URL_MESSAGE =
  "Enter your LinkedIn profile link, for example https://www.linkedin.com/in/your-name.";

/**
 * Fetches the user's own profile from the link they entered. The link is checked and reduced to the
 * canonical profile URL first, and that single URL is the only thing passed to the provider.
 */
export async function fetchOwnLinkedInProfile(
  provider: LinkedInProfileProvider,
  enteredUrl: string,
): Promise<{ url: string; text: string; structured?: unknown; source: string }> {
  const parsed = parseLinkedInProfileUrl(enteredUrl);
  if (!parsed.ok) throw new AppError("VALIDATION", INVALID_URL_MESSAGE);
  const result = await provider.fetchProfile(parsed.url);
  return { url: parsed.url, ...result };
}

export type { LinkedInProfileProvider } from "./types";
export { parseLinkedInProfileUrl } from "./url";
