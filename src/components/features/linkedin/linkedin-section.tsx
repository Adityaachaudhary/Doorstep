import { getLinkedInDetails } from "@/server/services/linkedin";
import { LinkedInImport } from "./linkedin-import";

/** LinkedIn import plus the editor. Used by onboarding step 3 and Profile > LinkedIn (task T10). */
export async function LinkedInSection({
  userId,
  savedUrl,
  submitLabel = "Save LinkedIn details",
  nextHref,
}: {
  userId: string;
  savedUrl: string | null;
  submitLabel?: string;
  nextHref?: string;
}) {
  const details = await getLinkedInDetails(userId);
  return (
    <LinkedInImport
      key={details?.importId ?? "none"}
      initial={details}
      savedUrl={savedUrl ?? ""}
      submitLabel={submitLabel}
      nextHref={nextHref}
    />
  );
}
