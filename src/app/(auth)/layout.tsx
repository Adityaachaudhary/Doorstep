import { Logo } from "@/components/ui/logo";
import { Panel } from "@/components/ui/panel";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      <Panel>{children}</Panel>
    </main>
  );
}
