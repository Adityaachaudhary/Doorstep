import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { chooseEmailFinder } from "./catalog";
import type { EmailFinder } from "./types";

/** The configured email finder for server code. The provider is a placeholder until the founder chooses one. */
export function getEmailFinder(): EmailFinder {
  const env = getServerEnv();
  const { finder } = chooseEmailFinder(env);
  if (finder) return finder;
  throw new AppError(
    "FEATURE_DISABLED",
    `Email finder provider "${env.EMAIL_FINDER_PROVIDER}" is not available.`,
  );
}

export { selectContact } from "./select";
export type { EmailFinder, FoundContact } from "./types";
