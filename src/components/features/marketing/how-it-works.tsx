/** The two ways Doorstep handles a job (task T28). Numbered lists only where the order matters. */

export const OUTREACH_STEPS = [
  "Doorstep finds a hiring contact at the company and checks that their work email can be delivered.",
  "It drafts a short email from your real experience, marked as a suggested draft.",
  "You edit it if you want, then approve it. Nothing is sent before you approve.",
  "It sends from your Gmail at a spaced-out time within your daily limit, with an opt-out line at the end.",
];

export const APPLY_STEPS = [
  "Doorstep tailors your resume to the job and writes a cover letter, using only your own information.",
  "You review both once, fix anything flagged, and approve them.",
  "You download the PDFs and apply on the employer's site yourself.",
  "You mark the job as applied so it shows on your dashboard.",
];

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="mt-4 flex flex-col gap-3">
      {steps.map((step, index) => (
        <li key={step} className="flex gap-3">
          <span className="tabular flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-caption font-semibold text-fg">
            {index + 1}
          </span>
          <span className="text-fg-muted">{step}</span>
        </li>
      ))}
    </ol>
  );
}

export function TwoCategories({ headingLevel = "h2" }: { headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <div className="grid gap-10 md:grid-cols-2">
      <div>
        <Heading className={headingLevel === "h2" ? "text-h2" : "text-h3"}>Outreach</Heading>
        <p className="mt-2 max-w-prose text-fg-muted">
          For jobs where Doorstep can find the right person to write to.
        </p>
        <Steps steps={OUTREACH_STEPS} />
      </div>
      <div>
        <Heading className={headingLevel === "h2" ? "text-h2" : "text-h3"}>Apply directly</Heading>
        <p className="mt-2 max-w-prose text-fg-muted">For jobs where no contact is found.</p>
        <Steps steps={APPLY_STEPS} />
      </div>
    </div>
  );
}
