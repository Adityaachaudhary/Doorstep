import { Badge } from "@/components/ui/badge";
import {
  CATEGORY_LABELS,
  scoreLabel,
  type AtsCategory,
  type AtsCheck,
  type AtsReport as Report,
  type AtsStatus,
} from "@/lib/documents/ats";
import { Notice } from "../notice";

const STATUS: Record<AtsStatus, { label: string; tone: "success" | "accent" | "danger" | "neutral" }> = {
  pass: { label: "Passed", tone: "success" },
  warn: { label: "Could be better", tone: "accent" },
  fail: { label: "Fix this", tone: "danger" },
  skipped: { label: "Not checked", tone: "neutral" },
};

const ORDER: AtsCategory[] = ["keywords", "sections", "contact", "formatting", "length"];

function scoreTone(score: number) {
  if (score >= 80) return "success" as const;
  if (score >= 60) return "info" as const;
  return "danger" as const;
}

/** Fixed format and time zone, so the server and the browser render the same text. */
function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function CheckRow({ check }: { check: AtsCheck }) {
  const status = STATUS[check.status];
  return (
    <li className="flex flex-col gap-1.5 border-t border-line py-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-fg">{check.label}</p>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <p className="text-body-sm text-fg-muted">{check.detail}</p>
      {check.fix ? <p className="text-body-sm text-fg">{check.fix}</p> : null}
    </li>
  );
}

/** The stored ATS report: score, checks by area with fixes, keywords and optional AI suggestions. */
export function AtsReport({
  score,
  report,
  createdAt,
}: {
  score: number;
  report: Report;
  createdAt: string;
}) {
  const keywords = report.keywords;
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="ats-score-heading"
        className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-6"
      >
        <h2 id="ats-score-heading" className="text-h4">
          ATS score
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-h1 tabular-nums text-fg">
            {score}
            <span className="text-h4 font-normal text-fg-muted"> / 100</span>
          </p>
          <Badge tone={scoreTone(score)}>{scoreLabel(score)}</Badge>
        </div>
        <p className="text-body-sm text-fg-muted">
          Checked on {formatDate(createdAt)}
          {report.job
            ? `, against ${report.job.title}${report.job.company ? ` at ${report.job.company}` : ""}.`
            : ", against your target roles."}
        </p>
      </section>

      {report.suggestionsStatus === "done" && report.suggestions.length > 0 ? (
        <section aria-labelledby="ats-suggestions-heading" className="flex flex-col gap-3">
          <h2 id="ats-suggestions-heading" className="text-h4">
            Suggestions
          </h2>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-body-sm text-fg">
            {report.suggestions.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p className="text-caption text-fg-muted">
            Written by AI from your resume. Change only what is true for you.
          </p>
        </section>
      ) : null}
      {report.suggestionsStatus === "failed" ? (
        <Notice>
          <p>AI suggestions could not be written this time. The checks below are complete.</p>
        </Notice>
      ) : null}

      {keywords && (keywords.found.length > 0 || keywords.missing.length > 0) ? (
        <section aria-labelledby="ats-keywords-heading" className="flex flex-col gap-3">
          <h2 id="ats-keywords-heading" className="text-h4">
            {keywords.source === "job" ? "Keywords from the job" : "Your target roles"}
          </h2>
          {keywords.found.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-caption font-semibold text-fg-muted">In your resume</p>
              <ul className="flex flex-wrap gap-2">
                {keywords.found.map((k) => (
                  <li key={k}>
                    <Badge tone="success">{k}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {keywords.missing.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-caption font-semibold text-fg-muted">Not in your resume</p>
              <ul className="flex flex-wrap gap-2">
                {keywords.missing.map((k) => (
                  <li key={k}>
                    <Badge tone="neutral">{k}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {ORDER.map((category) => {
        const checks = report.checks.filter((c) => c.category === category);
        if (!checks.length) return null;
        const applied = checks.filter((c) => c.status !== "skipped");
        const earned = applied.reduce((s, c) => s + c.points, 0);
        const max = applied.reduce((s, c) => s + c.maxPoints, 0);
        return (
          <section
            key={category}
            aria-labelledby={`ats-${category}-heading`}
            className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`ats-${category}-heading`} className="text-h4">
                {CATEGORY_LABELS[category]}
              </h2>
              {max > 0 ? (
                <p className="text-body-sm tabular-nums text-fg-muted">
                  {earned} of {max} points
                </p>
              ) : null}
            </div>
            <ul className="flex flex-col">
              {checks.map((c) => (
                <CheckRow key={c.id} check={c} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
