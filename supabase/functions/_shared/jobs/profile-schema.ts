// GENERATED from src/lib/ai/schemas/profile.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";

/** Structured profile used for resumes, LinkedIn data, and tailored resumes (docs/DATABASE.md section 3.2). */

const experienceSchema = z.object({
  company: z.string().default(""),
  title: z.string().default(""),
  location: z.string().default(""),
  start: z.string().default(""),
  end: z.string().default(""),
  bullets: z.array(z.string()).default([]),
});

const educationSchema = z.object({
  institution: z.string().default(""),
  degree: z.string().default(""),
  field: z.string().default(""),
  start: z.string().default(""),
  end: z.string().default(""),
});

const projectSchema = z.object({
  name: z.string().default(""),
  description: z.string().default(""),
  link: z.string().default(""),
});

const contactSchema = z.object({
  name: z.string().default(""),
  email: z.string().default(""),
  phone: z.string().default(""),
  location: z.string().default(""),
  links: z.array(z.string()).default([]),
});

export const structuredProfileSchema = z.object({
  contact: contactSchema.default(() => contactSchema.parse({})),
  headline: z.string().default(""),
  summary: z.string().default(""),
  experience: z.array(experienceSchema).default([]),
  education: z.array(educationSchema).default([]),
  skills: z.array(z.string()).default([]),
  projects: z.array(projectSchema).default([]),
  certifications: z.array(z.string()).default([]),
});

export type StructuredProfile = z.infer<typeof structuredProfileSchema>;

export function emptyProfile(): StructuredProfile {
  return structuredProfileSchema.parse({});
}
