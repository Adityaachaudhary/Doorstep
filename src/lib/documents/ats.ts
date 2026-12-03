import { AppError } from "@/lib/errors";

/** TODO(T11): deterministic ATS checks plus optional LLM suggestions. */
export async function scoreAts(): Promise<never> {
  throw new AppError("NOT_BUILT", "The ATS check is built in task T11. See docs/Task.md.");
}
