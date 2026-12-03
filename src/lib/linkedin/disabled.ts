import { AppError } from "@/lib/errors";
import type { LinkedInProfileProvider } from "./types";

export const disabledLinkedInProvider: LinkedInProfileProvider = {
  id: "disabled",
  async fetchProfile(): Promise<never> {
    throw new AppError(
      "FEATURE_DISABLED",
      "Fetching from a LinkedIn link is not available yet. Upload your LinkedIn profile PDF or paste your profile text instead.",
    );
  },
};
