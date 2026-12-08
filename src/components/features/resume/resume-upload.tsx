"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { useToast } from "@/components/ui/toast";
import { FILE_LIMITS } from "@/config/constants";
import { uploadResumeAction } from "@/server/actions/resumes";

/** Upload form. The browser check is early feedback only; the server checks size and content again. */
export function ResumeUpload({ replacing }: { replacing: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | undefined>();
  const [pending, setPending] = React.useState(false);
  // Remounting the drop zone clears the chosen file after a successful upload.
  const [formKey, setFormKey] = React.useState(0);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      setError("Choose your resume file.");
      return;
    }
    setPending(true);
    setError(undefined);
    const formData = new FormData();
    formData.set("resume", file);
    const result = await uploadResumeAction(formData);
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast(replacing ? "Resume replaced" : "Resume uploaded");
    setFile(null);
    setFormKey((key) => key + 1);
    router.refresh();
  };

  return (
    <form key={formKey} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <FileDrop
        id="resume"
        name="resume"
        accept={FILE_LIMITS.resumeMimeTypes}
        typeLabel="PDF or DOCX"
        disabled={pending}
        error={error}
        onFileChange={(next) => {
          setFile(next);
          setError(undefined);
        }}
      />
      <div>
        <Button type="submit" loading={pending} disabled={!file}>
          {replacing ? "Replace resume" : "Upload resume"}
        </Button>
      </div>
    </form>
  );
}
