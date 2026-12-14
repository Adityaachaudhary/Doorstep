// GENERATED from src/lib/errors.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "PLAN_LIMIT"
  | "CAPACITY_FULL"
  | "RATE_LIMITED"
  | "EMAIL_BLOCKED"
  | "GMAIL_NOT_CONNECTED"
  | "GMAIL_SEND_FAILED"
  | "AI_FAILED"
  | "PROVIDER_FAILED"
  | "FEATURE_DISABLED"
  | "NOT_BUILT"
  | "CONFLICT"
  | "INTERNAL";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;

  constructor(code: ErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
  }
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; fieldErrors?: Record<string, string[]> } };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(
  code: ErrorCode,
  message: string,
  fieldErrors?: Record<string, string[]>,
): ActionResult<never> {
  return { ok: false, error: { code, message, fieldErrors } };
}

/** Convert anything thrown into a safe ActionResult. Unknown errors become a generic INTERNAL message. */
export function toFailure(error: unknown, log?: (e: unknown) => void): ActionResult<never> {
  if (error instanceof AppError) return fail(error.code, error.message);
  log?.(error);
  return fail("INTERNAL", "Something went wrong on our side. Please try again.");
}

/** Placeholder result for screens and actions that belong to a later task. */
export function notBuilt(taskId: string): ActionResult<never> {
  return fail("NOT_BUILT", `This is built in task ${taskId}. See docs/Task.md.`);
}
