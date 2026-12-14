import { z } from "zod";
import { ACCOUNT } from "@/config/constants";

/** Settings: account forms (task T26, appflow.md 13). */

export const nameSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(120, "Use at most 120 characters."),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    password: z.string().min(8, "Use at least 8 characters.").max(128),
    confirmPassword: z.string().min(1, "Enter the new password again."),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });

/** The phrase is compared without case or surrounding spaces. */
export function isDeleteConfirmation(text: unknown): boolean {
  return typeof text === "string" && text.trim().toLowerCase() === ACCOUNT.deleteConfirmPhrase;
}

export type NameInput = z.infer<typeof nameSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
