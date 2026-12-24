import type { Metadata } from "next";
import { StartQuiz } from "@/components/features/marketing/start-quiz";

export const metadata: Metadata = {
  title: "See jobs for you",
  description: "Answer five questions and see real jobs Doorstep found, before you sign up.",
};

/** Public preview before sign-up (task T42, D-069). */
export default function StartPage() {
  return (
    <div className="mx-auto max-w-180 px-4 py-16 sm:px-6">
      <h1 className="text-h1">See jobs for you</h1>
      <p className="mt-2 max-w-prose text-fg-muted">
        Answer five questions and see up to 10 real jobs Doorstep has already found. No account needed. Your
        answers are kept on this device for a week, so you do not type them again when you sign up.
      </p>
      <StartQuiz />
    </div>
  );
}
