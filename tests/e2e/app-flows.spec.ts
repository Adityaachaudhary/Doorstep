import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { MailSender, OutgoingMail, SendOutcome } from "@/lib/gmail/send";
import { defaultClaimOptions, runSends } from "@/lib/outreach/send";
import { createSupabaseSendStore } from "@/lib/outreach/send-store";
import { expectNoA11yViolations } from "./helpers/a11y";
import { readE2EProject } from "./helpers/env";
import { TestProject } from "./helpers/test-project";

// Signed-in flows (task T31). They need a separate Supabase test project and an app started against it;
// they never run against production (helpers/env.ts). Runbook: docs/Memory.md, "Running the e2e tests".
// They run one after another: each makes its own throwaway user and removes it at the end.

const config = readE2EProject();
test.describe.configure({ mode: "serial" });
test.skip(!config.ok, config.ok ? "" : config.reason);

const RESUME_FIXTURE = path.join(__dirname, "..", "fixtures", "resumes", "analyst-one-page.pdf");

let tp: TestProject;
test.beforeAll(() => {
  if (config.ok) tp = new TestProject(config.project);
});
test.afterAll(async () => {
  if (tp) await tp.cleanup();
});

async function logIn(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("sign up, log out and log in again", async ({ page }) => {
  const email = `e2e-signup-${Date.now()}@doorstep.test`;
  const password = `E2e-${Date.now()}-pass`;
  await page.goto("/signup");
  await page.getByLabel("Full name").fill("E2E Signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();

  // A test project with email confirmation on shows "Check your email"; with it off, onboarding opens.
  await expect(
    page.getByRole("heading", { name: "Check your email" }).or(page.getByLabel("Onboarding steps")),
  ).toBeVisible();
  await tp.trackUserByEmail(email);
  test.skip(
    page.url().includes("/signup"),
    "Email confirmation is on in the test project: sign-up stops here.",
  );

  await page.getByRole("button", { name: /Open account menu/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login|\/$/);
  await logIn(page, { email, password });
});

test("onboarding: preferences and resume upload", async ({ page }) => {
  const user = await tp.createUser();
  await logIn(page, user);
  await page.goto("/onboarding?step=1");

  await page.getByLabel("Roles you want").fill("Data Analyst");
  await page.keyboard.press("Enter");
  await page.getByLabel("Locations").fill("Remote");
  await page.keyboard.press("Enter");
  await page.getByLabel("Experience level").selectOption("entry");
  await page.getByLabel("Work authorization").fill("Authorized to work in India");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/step=2/);

  await page.locator('input[type="file"]').setInputFiles(RESUME_FIXTURE);
  await page.getByRole("button", { name: "Upload resume" }).click();
  await expect(page.getByText("Resume uploaded")).toBeVisible();
});

test("job feed: search filter narrows the list", async ({ page }) => {
  const user = await tp.createUser({ onboarded: true });
  await tp.seedJobs(user.id);
  await logIn(page, user);
  await page.goto("/jobs");
  await expect(page.getByText(/E2E Marketing Lead/)).toBeVisible();

  await page.getByLabel("Search").fill("Outreach Analyst");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/q=Outreach/);
  await expect(page.getByText(/E2E Outreach Analyst/)).toBeVisible();
  await expect(page.getByText(/E2E Marketing Lead/)).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("apply directly: prepare, review, approve and mark as applied", async ({ page }) => {
  test.skip(!config.ok || !config.project.ai, "Needs E2E_AI=1: the app under test has a Groq key.");
  test.setTimeout(240_000);
  const user = await tp.createUser({ onboarded: true });
  const jobs = await tp.seedJobs(user.id);
  await logIn(page, user);

  await page.goto(`/jobs/${jobs.applyJobId}`);
  await page.getByRole("button", { name: "Prepare application" }).click();
  await expect(page).toHaveURL(/\/applications\//);

  const review = page.getByRole("form", { name: "Review documents" });
  await expect(review).toBeVisible({ timeout: 180_000 });
  await expectNoA11yViolations(page);

  // Open checks block approval; dismiss each before approving.
  const dismiss = page.getByRole("button", { name: "It is true, dismiss" });
  for (let left = await dismiss.count(); left > 0; left--) {
    await dismiss.first().click();
    await expect(dismiss).toHaveCount(left - 1);
  }
  await page.getByRole("button", { name: "Approve documents" }).click();
  await expect(
    page.getByText("Documents approved. Download the PDFs and apply on the job site."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Mark as applied" }).click();
  await page.getByRole("button", { name: "Yes, I applied" }).click();
  await expect(page.getByText("Marked as applied")).toBeVisible();
});

test("outreach: draft, approve once, sent by the send step with a fake sender", async ({ page }) => {
  test.skip(!config.ok || !config.project.ai, "Needs E2E_AI=1: the app under test has a Groq key.");
  test.setTimeout(180_000);
  const user = await tp.createUser({ onboarded: true });
  const jobs = await tp.seedJobs(user.id);
  await tp.connectFakeGmail(user.id);
  await logIn(page, user);

  await page.goto(`/jobs/${jobs.outreachJobId}`);
  await page.getByRole("button", { name: "Write email" }).click();
  await expect(page).toHaveURL(/\/outreach\//, { timeout: 90_000 });
  const draft = page.getByRole("form", { name: "Email draft" });
  await expect(draft.getByLabel("Subject")).not.toHaveValue("");
  await expectNoA11yViolations(page);

  // Nothing is scheduled before the user approves this one email.
  const messageId = page.url().split("/outreach/")[1]!.split(/[?#]/)[0]!;
  const before = await tp.admin.from("outreach_messages").select("status").eq("id", messageId).single();
  expect(before.data?.status).toBe("draft");

  await page.getByRole("button", { name: "Approve and schedule" }).click();
  await expect(page.getByText("Approved. It will send at the time shown.")).toBeVisible();

  // Make it due now, then run the real send step with a fake sender that only accepts this message.
  await tp.admin
    .from("outreach_messages")
    .update({ scheduled_for: new Date(Date.now() - 60_000).toISOString() })
    .eq("id", messageId);
  const sent: OutgoingMail[] = [];
  const contact = await tp.admin.from("contacts").select("email").eq("id", jobs.contactId).single();
  const fakeSender: MailSender = {
    async send(mail): Promise<SendOutcome> {
      const text = Buffer.from(mail.raw, "base64url").toString("utf8");
      // Another row in the test project is released untouched, never "sent".
      if (!text.includes(String(contact.data?.email))) {
        return { status: "not_sent", code: "internal", retry: true };
      }
      sent.push(mail);
      return { status: "sent", messageId: "e2e-message", threadId: "e2e-thread" };
    },
  };
  await runSends({
    store: createSupabaseSendStore(tp.admin),
    sender: fakeSender,
    appUrl: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    options: { ...defaultClaimOptions(), windowStartHourUtc: 0 },
  });
  expect(sent).toHaveLength(1);
  const after = await tp.admin.from("outreach_messages").select("status").eq("id", messageId).single();
  expect(after.data?.status).toBe("sent");
});

test("billing: Stripe checkout opens in test mode", async ({ page }) => {
  test.skip(!config.ok || !config.project.stripeTestMode, "Needs E2E_STRIPE_TEST=1 and sk_test_ keys.");
  const user = await tp.createUser({ onboarded: true });
  await logIn(page, user);
  await page.goto("/billing");
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Choose Starter" }).click();
  await expect(page).toHaveURL(/checkout\.stripe\.com/, { timeout: 30_000 });
});

test("signed-in pages have no WCAG 2.2 AA problems", async ({ page }) => {
  const user = await tp.createUser({ onboarded: true });
  await tp.seedJobs(user.id);
  await logIn(page, user);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const route of [
      "/dashboard",
      "/jobs",
      "/applications",
      "/outreach",
      "/profile",
      "/settings",
      "/billing",
    ]) {
      await page.goto(route);
      await expectNoA11yViolations(page);
    }
  }
});
