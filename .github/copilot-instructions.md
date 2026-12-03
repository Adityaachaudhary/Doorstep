# Doorstep: instructions for GitHub Copilot

Doorstep is a Next.js and Supabase web app that finds jobs for a job seeker and helps them go after each job as **Outreach** (AI drafts an email to a found contact, the user approves it, it sends from the user's Gmail) or **Apply directly** (AI tailors the resume and writes a cover letter, the user reviews once and applies on the employer site). There is ONE role: user. No admin, no operator, no human in the loop.

## Read the project docs first

Before suggesting or writing code, use these files as the source of truth, in this order:
`docs/Memory.md`, `docs/rules.md`, `docs/PRD.md`, `docs/appflow.md`, `docs/Architecture.md`, `docs/DATABASE.md`, `docs/design.md`, `docs/Task.md`.

## Working rules

- Work on one task from `docs/Task.md` at a time; do not add features outside it.
- TypeScript strict, App Router, Server Components by default, Server Actions for mutations, Zod validation on the server.
- Keep third-party integrations behind the interfaces in `docs/Architecture.md` (Groq LLM, email finder, job sources, Gmail, Stripe).
- Use only the approved libraries in `docs/rules.md`. Ask before adding others.
- Follow the error handling pattern (`ActionResult`, `AppError`) in `docs/rules.md`.
- Use design tokens and components from `docs/design.md`. Solid colours only, no gradients, no emoji, light and dark themes.

## Never do

- Send an email without the user's explicit per-email approval.
- Submit job applications on employer sites or store job-portal passwords.
- Add a manual or URL-based way to add jobs.
- Disable Row Level Security, expose the service role key or Gmail tokens to the client, or log secrets, resume text, email bodies or full email addresses.
- Invent resume facts in AI output.
- Enable any scraping adapter without an approval recorded in `docs/Memory.md`.
- Use host-specific features (Vercel-only or Cloudflare-only); hosting is undecided.
