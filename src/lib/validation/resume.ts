import { z } from "zod";

/**
 * The structured resume editor (task T09). Same shape as `structuredProfileSchema`, with length limits so
 * a saved resume stays a sensible size. Used in the browser (form) and again on the server (action).
 */
export const RESUME_EDITOR = {
  shortText: 200,
  summary: 2000,
  bullet: 500,
  bulletsPerRole: 20,
  experience: 20,
  education: 10,
  projects: 15,
  projectDescription: 1000,
  skills: 60,
  skill: 80,
  certifications: 30,
  links: 10,
  link: 300,
} as const;

const L = RESUME_EDITOR;
const text = (max: number, label: string) =>
  z.string().trim().max(max, `${label} can be up to ${max} characters.`);

export const resumeEditorSchema = z.object({
  contact: z.object({
    name: text(L.shortText, "Name"),
    email: text(L.shortText, "Email"),
    phone: text(L.shortText, "Phone"),
    location: text(L.shortText, "Location"),
    links: z.array(text(L.link, "Each link")).max(L.links, `Add up to ${L.links} links.`),
  }),
  headline: text(L.shortText, "Headline"),
  summary: text(L.summary, "Summary"),
  experience: z
    .array(
      z.object({
        company: text(L.shortText, "Company"),
        title: text(L.shortText, "Job title"),
        location: text(L.shortText, "Location"),
        start: text(L.shortText, "Start date"),
        end: text(L.shortText, "End date"),
        bullets: z
          .array(text(L.bullet, "Each line"))
          .max(L.bulletsPerRole, `Add up to ${L.bulletsPerRole} lines for each role.`),
      }),
    )
    .max(L.experience, `Add up to ${L.experience} roles.`),
  education: z
    .array(
      z.object({
        institution: text(L.shortText, "School"),
        degree: text(L.shortText, "Degree"),
        field: text(L.shortText, "Field of study"),
        start: text(L.shortText, "Start date"),
        end: text(L.shortText, "End date"),
      }),
    )
    .max(L.education, `Add up to ${L.education} entries.`),
  skills: z.array(text(L.skill, "Each skill")).max(L.skills, `Add up to ${L.skills} skills.`),
  projects: z
    .array(
      z.object({
        name: text(L.shortText, "Project name"),
        description: text(L.projectDescription, "Description"),
        link: text(L.link, "Link"),
      }),
    )
    .max(L.projects, `Add up to ${L.projects} projects.`),
  certifications: z
    .array(text(L.shortText, "Each certification"))
    .max(L.certifications, `Add up to ${L.certifications} certifications.`),
});

export type ResumeEditorInput = z.infer<typeof resumeEditorSchema>;
