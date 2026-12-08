import { getResumeDetails } from "@/server/services/resume-parsing";
import { listResumes } from "@/server/services/resumes";
import { ResumeDetails } from "./resume-details";
import { ResumeList } from "./resume-list";
import { ResumeUpload } from "./resume-upload";

/**
 * The stored resume, its details (read from the file, then reviewed by the user) and the upload form.
 * Used by onboarding step 2 and Profile > Resume.
 */
export async function ResumeSection({
  userId,
  submitLabel = "Save resume details",
  nextHref,
}: {
  userId: string;
  submitLabel?: string;
  /** Where to go after the details are saved (onboarding moves to the next step). */
  nextHref?: string;
}) {
  const [resumes, details] = await Promise.all([listResumes(userId), getResumeDetails(userId)]);
  const hasResume = resumes.length > 0;
  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      {hasResume ? (
        <section aria-labelledby="resumes-heading" className="flex flex-col gap-3">
          <h2 id="resumes-heading" className="text-h4">
            Your resume
          </h2>
          <p className="text-body-sm text-fg-muted">
            Doorstep uses this resume to find jobs and prepare applications.
          </p>
          <ResumeList resumes={resumes} />
        </section>
      ) : null}
      {details ? (
        <section aria-labelledby="details-heading" className="flex flex-col gap-3">
          <h2 id="details-heading" className="text-h4">
            Check your resume details
          </h2>
          <p className="text-body-sm text-fg-muted">
            We read these from your resume. Correct anything that is wrong, then save.
          </p>
          <ResumeDetails
            key={details.resumeId}
            initial={details}
            submitLabel={submitLabel}
            nextHref={nextHref}
          />
        </section>
      ) : null}
      <section aria-labelledby="upload-heading" className="flex flex-col gap-3">
        <h2 id="upload-heading" className="text-h4">
          {hasResume ? "Replace your resume" : "Upload your resume"}
        </h2>
        {hasResume ? (
          <p className="text-body-sm text-fg-muted">
            Uploading a new resume replaces the current one. Your current resume stays if the upload fails.
          </p>
        ) : null}
        <ResumeUpload replacing={hasResume} />
      </section>
    </div>
  );
}
