import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { getMergeReview } from "@/server/services/search-profile";
import { ProfileReview } from "./profile-review";

/** Onboarding step 4 (task T10). */
export async function ProfileReviewSection({ userId }: { userId: string }) {
  const review = await getMergeReview(userId);
  if (!review.resume && !review.linkedin) {
    return (
      <EmptyState
        title="Add your resume or LinkedIn information first"
        description="Doorstep needs at least one of them to know what jobs to look for."
        action={
          <Link href="/onboarding?step=2" className={cn(buttonVariants({ variant: "secondary" }))}>
            Add your resume
          </Link>
        }
      />
    );
  }
  return (
    <ProfileReview
      preferences={review.preferences}
      resume={review.resume}
      linkedin={review.linkedin}
      conflicts={review.conflicts}
      initialChoices={review.choices}
      searchProfile={review.searchProfile}
      confirmed={review.confirmed}
    />
  );
}
