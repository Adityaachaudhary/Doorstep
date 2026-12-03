import { AppError } from "@/lib/errors";

/** TODO(T09): choose and record PDF/DOCX extraction libraries (must run on the chosen host), then implement. */
export async function extractText(): Promise<never> {
  throw new AppError("NOT_BUILT", "Document parsing is built in task T09. See docs/Task.md.");
}
