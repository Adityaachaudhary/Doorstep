import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { mockEmailFinder } from "./mock";
import type { EmailFinder } from "./types";

/** Add real providers here. The provider is a placeholder until the founder chooses one (task T15). */
export function getEmailFinder(): EmailFinder {
  const id = getServerEnv().EMAIL_FINDER_PROVIDER;
  if (id === "mock") return mockEmailFinder;
  throw new AppError("FEATURE_DISABLED", `Email finder provider "${id}" is not implemented yet.`);
}

export type { EmailFinder, FoundContact } from "./types";
