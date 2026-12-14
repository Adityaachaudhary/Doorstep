import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Panel } from "@/components/ui/panel";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      <Panel>{children}</Panel>
      <nav aria-label="Legal" className="mt-6 flex justify-center gap-4 text-body-sm text-fg-muted">
        <Link href="/terms" className="hover:text-fg">
          Terms
        </Link>
        <Link href="/privacy" className="hover:text-fg">
          Privacy
        </Link>
      </nav>
    </main>
  );
}
