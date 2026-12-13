/**
 * What the progress screen (onboarding step 5) and the refresh button show for a search run (task T14,
 * appflow.md section 4). Pure, so it is unit tested.
 */

export interface RunLike {
  status: "queued" | "running" | "completed" | "failed";
  stage: "searching" | "matching" | null;
  errorCode: string | null;
  matchesCreated: number;
}

export interface ProgressStep {
  label: string;
  state: "done" | "current" | "pending" | "failed";
  detail?: string;
}

/** Shown when the search status cannot be loaded; the rest of the page still works. */
export const SEARCH_UNAVAILABLE = "Job search is not available right now. Try again in a moment.";

export function isSearchActive(run: RunLike | null): boolean {
  return run?.status === "queued" || run?.status === "running";
}

export function searchFailureText(errorCode: string | null): string {
  if (errorCode === "no_profile") return "Your profile has no target roles yet. Add them, then search again.";
  if (errorCode === "timeout") return "The search took too long. Nothing was counted; try again.";
  return "Something went wrong on our side. Nothing was counted; try again.";
}

export function matchesText(count: number): string {
  if (count === 0) return "No new matches this time. Try adding roles or locations to your profile.";
  return count === 1 ? "We found 1 new job for you." : `We found ${count} new jobs for you.`;
}

const LABELS = ["Waiting to start", "Searching job sources", "Matching jobs to your profile", "Jobs ready"];

export function searchProgressSteps(run: RunLike | null): ProgressStep[] {
  // Index of the current step: 0 queued, 1 searching, 2 matching, 3 done.
  let current = 0;
  if (run?.status === "running") current = run.stage === "matching" ? 2 : 1;
  if (run?.status === "completed") current = 4;
  if (run?.status === "failed") {
    const failedAt = run.stage === "matching" ? 2 : run.stage === "searching" ? 1 : 0;
    return LABELS.map((label, i) => ({
      label,
      state: i < failedAt ? "done" : i === failedAt ? "failed" : "pending",
      ...(i === failedAt ? { detail: searchFailureText(run.errorCode) } : {}),
    }));
  }
  return LABELS.map((label, i) => ({
    label,
    state: i < current ? "done" : i === current ? "current" : "pending",
  }));
}
