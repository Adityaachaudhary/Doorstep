import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, STATUS_BADGES, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { StatGroup } from "@/components/ui/stat-group";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ThemeSelect } from "@/components/ui/theme-toggle";
import { Timeline } from "@/components/ui/timeline";
import { DevChoiceControls, DevOverlays } from "./dev-interactive";
import { DevToasts } from "./dev-toasts";

export const metadata: Metadata = { title: "UI primitives", robots: { index: false } };

// CSS variable names from globals.css (Tailwind's @theme inline does not emit --color-* variables).
const SWATCHES = [
  "bg",
  "surface",
  "surface-muted",
  "border",
  "border-strong",
  "text",
  "text-muted",
  "text-subtle",
  "primary",
  "primary-soft",
  "accent",
  "accent-soft",
  "success",
  "success-soft",
  "danger",
  "danger-soft",
  "info",
  "info-soft",
] as const;

/** Development only (task T02): shows every primitive. Returns 404 in production. */
export default function UiPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 py-8 sm:px-6">
      <PageHeader
        title="UI primitives"
        description="Development only. Switch the theme to check every component in light and dark."
        action={<ThemeSelect />}
      />

      <Panel>
        <PanelHeader title="Colour tokens" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map((name) => (
            <div key={name} className="flex flex-col gap-1">
              <div
                className="h-12 rounded-control border border-line"
                style={{ background: `var(--${name})` }}
              />
              <span className="text-caption text-fg-muted">{name}</span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Type scale" />
        <div className="flex flex-col gap-2">
          <p className="text-display">Display</p>
          <p className="text-h1">Heading 1</p>
          <p className="text-h2">Heading 2</p>
          <p className="text-h3">Heading 3</p>
          <p className="text-h4">Heading 4</p>
          <p className="text-body">Body text for reading.</p>
          <p className="text-body-sm">Body small for tables and helper text.</p>
          <p className="text-caption">Caption for timestamps.</p>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Buttons" />
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
          <Button disabled>Disabled</Button>
          <Button loading>Loading</Button>
          <Spinner />
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Form controls" />
        <div className="grid max-w-xl gap-4">
          <Field id="demo-text" label="Text input" hint="Helper text sits under the field.">
            <Input {...fieldProps("demo-text", { hint: "x" })} placeholder="Placeholder" />
          </Field>
          <Field id="demo-error" label="With an error" error="Enter a valid email address.">
            <Input {...fieldProps("demo-error", { error: "x" })} defaultValue="not-an-email" />
          </Field>
          <Field id="demo-select" label="Select" optional>
            <Select id="demo-select" defaultValue="mid">
              <option value="entry">Entry</option>
              <option value="mid">Mid</option>
            </Select>
          </Field>
          <Field id="demo-textarea" label="Textarea">
            <Textarea id="demo-textarea" defaultValue="Suggested draft text." />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Choice controls, tags and file drop" />
        <DevChoiceControls />
      </Panel>

      <Panel>
        <PanelHeader title="Dialog, drawer and menu" />
        <DevOverlays />
      </Panel>

      <Panel>
        <PanelHeader title="Status badges" />
        <div className="flex flex-wrap gap-2">
          {Object.keys(STATUS_BADGES).map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
          <Badge tone="neutral">Custom</Badge>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Tabs, stats, timeline" />
        <Tabs defaultValue="a">
          <TabsList className="mb-4">
            <TabsTrigger value="a">First</TabsTrigger>
            <TabsTrigger value="b">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="a">
            <StatGroup
              items={[
                { label: "Drafts", value: 6, href: "#" },
                { label: "Approved", value: 3, href: "#" },
                { label: "Sent", value: 14, href: "#" },
                { label: "Failed", value: 1, href: "#" },
              ]}
            />
          </TabsContent>
          <TabsContent value="b">
            <div className="grid gap-8 sm:grid-cols-2">
              <Timeline
                steps={[
                  { label: "Preparing", state: "done", timestamp: "2 days ago" },
                  { label: "Ready for review", state: "done", timestamp: "Yesterday" },
                  { label: "Approved", state: "current", timestamp: "Today" },
                  { label: "Applied", state: "pending" },
                ]}
              />
              <Timeline
                steps={[
                  { label: "Draft", state: "done", timestamp: "Yesterday" },
                  { label: "Approved", state: "done", timestamp: "Today, 09:10" },
                  {
                    label: "Sent",
                    state: "failed",
                    timestamp: "Today, 09:15",
                    detail: "Your Gmail connection expired. Reconnect Gmail to send this email.",
                  },
                ]}
              />
            </div>
          </TabsContent>
        </Tabs>
      </Panel>

      <Panel>
        <PanelHeader title="Table, empty state, skeleton, toast" />
        <Table>
          <THead>
            <TR>
              <TH>Job</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            <TR>
              <TD>Product Analyst</TD>
              <TD>
                <StatusBadge status="sent" />
              </TD>
            </TR>
          </TBody>
        </Table>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <EmptyState
            title="No outreach yet"
            description="Open an Outreach job and choose Write email."
            action={<Button variant="secondary">Browse jobs</Button>}
          />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
        <div className="mt-4">
          <DevToasts />
        </div>
      </Panel>
    </main>
  );
}
