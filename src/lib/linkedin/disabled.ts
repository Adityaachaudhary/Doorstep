import { AppError } from "@/lib/errors";
import type { LinkedInProfileProvider } from "./types";

export const LINKEDIN_URL_UNAVAILABLE =
  "Getting your profile from a LinkedIn link is not available right now. Use one of the other options below: your LinkedIn profile PDF, your LinkedIn data export, or pasted profile text.";

/** Default implementation (rules.md section 17): fetches nothing. */
export const disabledLinkedInProvider: LinkedInProfileProvider = {
  id: "disabled",
  async fetchProfile(): Promise<never> {
    throw new AppError("FEATURE_DISABLED", LINKEDIN_URL_UNAVAILABLE);
  },
};
