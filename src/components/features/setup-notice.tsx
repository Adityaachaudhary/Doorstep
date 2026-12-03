import { Panel } from "@/components/ui/panel";

/** Shown when Supabase environment variables are missing, so a fresh clone explains what to do. */
export function SetupNotice() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <Panel>
        <h1 className="text-h2">Finish setup to continue</h1>
        <p className="mt-2 text-fg-muted">
          Doorstep needs a Supabase project before accounts and data work. Copy <code>.env.example</code> to{" "}
          <code>.env.local</code> and set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>. Then apply the migrations in{" "}
          <code>supabase/migrations</code>.
        </p>
        <p className="mt-2 text-fg-muted">The README has the full steps.</p>
      </Panel>
    </main>
  );
}
