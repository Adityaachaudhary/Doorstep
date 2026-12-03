# Doorstep: Design System

Status: v0.2 (2026-11-28). Audience: the founder and AI coding tools. AI tools must use these tokens and rules exactly and must not invent colours, fonts, shadows or new component styles.

---

## 1. Design direction

**Subject.** Doorstep helps people get through a door: the first step toward an employer. The audience is job seekers (students, early and mid-career) who are anxious, short on time, and sharing sensitive data (resume, Gmail access). The product must feel calm, competent and trustworthy, like a well-run professional service, not like a flashy AI toy.

**Concept: threshold.** Clear, solid fields of colour; confident structure; one deep green as the brand colour and a small amount of brass (door hardware) as the single accent. The brand mark is a simple arched doorway.

**Principles**
1. **Solid colour only.** No gradients, no glow, no glassmorphism, no blur, no decorative illustrations or blobs.
2. **Structure carries information.** Use borders, background steps and spacing to group content. Do not wrap every piece of content in an identical rounded card with a shadow.
3. **Quiet by default, one memorable element.** The product's memorable element is the status timeline (outreach: draft, approved, sent; applications: preparing, ready for review, approved, applied). Everything else stays restrained.
4. **Plain language.** Short, specific, sentence-case copy (Section 10).
5. **Dense where it helps.** Lists and tables for jobs, outreach and applications; generous spacing only on onboarding and marketing.
6. **Both themes are first-class.** Light and dark are designed together and tested together.

## 2. Colour tokens

All colours are solid hex values. Use tokens, never raw hex in components. Contrast targets: text and controls at least WCAG AA (4.5:1 for body text, 3:1 for large text and UI boundaries). Verify with a contrast checker during task T01 and adjust the hex values (not the rules) if a pair fails.

### 2.1 Light theme

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#F3F5F6` | App background |
| `--surface` | `#FFFFFF` | Panels, inputs, tables, modals |
| `--surface-muted` | `#E9EDEF` | Table headers, hover rows, subtle fills |
| `--border` | `#D5DBDF` | Default borders and dividers |
| `--border-strong` | `#83898D` | Input borders, emphasised dividers |
| `--text` | `#1A2523` | Primary text |
| `--text-muted` | `#4F5D5A` | Secondary text |
| `--text-subtle` | `#677270` | Placeholders and disabled text only |
| `--primary` | `#0F5C4D` | Primary buttons, links, active nav, focus ring |
| `--primary-hover` | `#0B4A3E` | Primary hover |
| `--primary-active` | `#083A31` | Primary pressed |
| `--primary-soft` | `#DDEBE7` | Selected rows, subtle highlights, info panels |
| `--on-primary` | `#FFFFFF` | Text on primary |
| `--accent` | `#8E6300` | Brass: attention states ("needs your review"), recommended-plan badge |
| `--accent-soft` | `#F5ECD3` | Background for accent badges and notices |
| `--success` | `#2C774B` | Sent, applied, valid |
| `--success-soft` | `#DCEEE3` | |
| `--danger` | `#B3261E` | Errors, failed, destructive actions |
| `--danger-soft` | `#F8DEDB` | |
| `--info` | `#2B5FA8` | Neutral information |
| `--info-soft` | `#DEE8F5` | |

### 2.2 Dark theme

| Token | Hex |
|---|---|
| `--bg` | `#141A1C` |
| `--surface` | `#1B2224` |
| `--surface-muted` | `#232B2E` |
| `--border` | `#2F3A3D` |
| `--border-strong` | `#6A7477` |
| `--text` | `#E6EBEA` |
| `--text-muted` | `#A5B1AF` |
| `--text-subtle` | `#7D8A88` |
| `--primary` | `#5FB89D` |
| `--primary-hover` | `#7CCBB3` |
| `--primary-active` | `#94D8C3` |
| `--primary-soft` | `#1D302B` |
| `--on-primary` | `#0C1A16` |
| `--accent` | `#D9A441` |
| `--accent-soft` | `#33291A` |
| `--success` | `#63BE8A` |
| `--success-soft` | `#1B2F25` |
| `--danger` | `#F0877F` |
| `--danger-soft` | `#3A1F1D` |
| `--info` | `#82AEE8` |
| `--info-soft` | `#1C2A3E` |

### 2.3 Colour usage rules
- One primary colour. The accent (brass) appears sparingly: at most one accent element per screen region.
- Status colours always pair with text or an icon; never convey status by colour alone.
- Pure black and pure white are not used for text. `--surface` is the only white.
- Links use `--primary` with an underline on hover and focus. Inline links in body text are always underlined.
- Never add new colours. If something is missing, ask the founder.

### 2.4 CSS variables (put in `src/app/globals.css`)

```css
:root {
  --bg: #F3F5F6;
  --surface: #FFFFFF;
  --surface-muted: #E9EDEF;
  --border: #D5DBDF;
  --border-strong: #83898D;
  --text: #1A2523;
  --text-muted: #4F5D5A;
  --text-subtle: #677270;
  --primary: #0F5C4D;
  --primary-hover: #0B4A3E;
  --primary-active: #083A31;
  --primary-soft: #DDEBE7;
  --on-primary: #FFFFFF;
  --accent: #8E6300;
  --accent-soft: #F5ECD3;
  --success: #2C774B;
  --success-soft: #DCEEE3;
  --danger: #B3261E;
  --danger-soft: #F8DEDB;
  --info: #2B5FA8;
  --info-soft: #DEE8F5;

  --radius-control: 6px;   /* buttons, inputs, selects */
  --radius-panel: 8px;     /* panels, tables, popovers */
  --radius-overlay: 12px;  /* dialogs, drawers */
  --radius-tag: 4px;       /* badges */

  --shadow-popover: 0 4px 16px rgba(20, 26, 28, 0.12);
}

.dark {
  --bg: #141A1C;
  --surface: #1B2224;
  --surface-muted: #232B2E;
  --border: #2F3A3D;
  --border-strong: #6A7477;
  --text: #E6EBEA;
  --text-muted: #A5B1AF;
  --text-subtle: #7D8A88;
  --primary: #5FB89D;
  --primary-hover: #7CCBB3;
  --primary-active: #94D8C3;
  --primary-soft: #1D302B;
  --on-primary: #0C1A16;
  --accent: #D9A441;
  --accent-soft: #33291A;
  --success: #63BE8A;
  --success-soft: #1B2F25;
  --danger: #F0877F;
  --danger-soft: #3A1F1D;
  --info: #82AEE8;
  --info-soft: #1C2A3E;

  --shadow-popover: 0 4px 16px rgba(0, 0, 0, 0.5);
}
```

The scaffold maps these variables in `src/app/globals.css` (Tailwind 4 `@theme inline`). Utility names: `bg-canvas`, `bg-surface`, `bg-surface-muted`, `border-line`, `border-line-strong`, `text-fg`, `text-fg-muted`, `text-fg-subtle`, `bg-primary`, `text-primary`, `bg-primary-soft`, `text-on-primary`, `bg-accent-soft`, `text-accent`, `bg-success-soft`, `text-success`, `bg-danger-soft`, `text-danger`, `bg-info-soft`, `text-info`, `rounded-control`, `rounded-panel`, `rounded-overlay`, `rounded-tag`, `shadow-popover`. Type scale utilities: `text-display`, `text-h1`, `text-h2`, `text-h3`, `text-h4`, `text-body`, `text-body-sm`, `text-caption`. Dark mode uses the `dark` class set by `next-themes`. Preview everything at `/dev/ui` in development.

## 3. Typography

**One family: Schibsted Grotesk** (Google Fonts, variable). Load with `next/font/google` so it is self-hosted at build time. Fallback stack: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`.

If the font is unavailable, tell the founder and pick another grotesque sans with similar proportions. Do not switch to Inter, Poppins or Roboto as the primary face.

No second display family. No monospace face for interface labels or data. Use a monospace face only for actual code snippets.

### 3.1 Scale

| Style | Size / line height | Weight | Letter spacing | Use |
|---|---|---|---|---|
| Display | 48 / 52 px | 700 | -0.02em | Marketing hero only |
| H1 | 32 / 40 px | 650 | -0.015em | Page titles |
| H2 | 24 / 32 px | 650 | -0.01em | Section titles |
| H3 | 20 / 28 px | 600 | -0.005em | Panel titles |
| H4 | 16 / 24 px | 600 | 0 | Sub-headings, table titles |
| Body | 16 / 24 px | 400 | 0 | Default text |
| Body small | 14 / 20 px | 400 | 0 | Tables, helper text, metadata |
| Caption | 12 / 16 px | 500 | 0.01em | Timestamps, badge text |

Rules:
- Use sentence case everywhere. No all-caps labels, no tracked-out eyebrow labels above headings.
- Maximum line length 72 characters for reading text (job descriptions, email drafts, legal pages).
- Numbers in stats, tables and prices use `font-variant-numeric: tabular-nums`.
- Do not highlight a single word in a headline with a different colour or italic.
- Headings are one colour (`--text`). Hierarchy comes from size and weight.
- Body text on marketing pages is 18 px / 28 px.

## 4. Spacing, layout and shape

- Base unit 4 px. Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Panel padding: 20 px (compact) or 24 px (default). Page padding: 24 px on desktop, 16 px on mobile.
- Breakpoints: sm 640, md 768, lg 1024, xl 1280.
- App content max width 1120 px; reading pages (legal, long drafts) 720 px; marketing max width 1200 px.
- Radius by hierarchy (never one radius for everything): controls 6 px, panels 8 px, overlays 12 px, tags 4 px. Avatars are circles. No pill-shaped buttons.
- Elevation: none for panels and tables (use a 1 px `--border`). Only popovers, menus and dialogs may use `--shadow-popover`. No other shadows.
- Dividers are 1 px `--border`. Use them to separate rows and sections instead of boxing everything.
- Do not turn every group of content into a card. Prefer: a page section with a heading and a divider, a table, or a definition list. Use a bordered panel only for a self-contained object (a job, an email draft, a plan).

## 5. Layout

### 5.1 App shell (authenticated)

```
+----------------+------------------------------------------------------+
| Doorstep mark  |  Page title                       [theme] [user menu] |
|                +------------------------------------------------------+
| Dashboard      |                                                      |
| Jobs           |   Page content (max 1120 px, left aligned)           |
| Applications   |                                                      |
| Outreach       |                                                      |
| Profile        |                                                      |
|                |                                                      |
| Billing        |                                                      |
| Settings       |                                                      |
+----------------+------------------------------------------------------+
```
- Sidebar 248 px, solid `--surface`, 1 px right border. Active item: `--primary-soft` background, `--primary` text, 2 px left bar in `--primary`.
- Top bar 56 px, `--surface`, 1 px bottom border.
- Below `lg`, the sidebar becomes a drawer opened from a menu button.

### 5.2 Alignment
- Left-align text and content. Centre only short empty-state messages and auth forms.
- Page header: title (H1) left, primary action right, with one line of helper text under the title only if it adds information.

### 5.3 Marketing hero (landing page)
Left-aligned headline and short paragraph with two actions, and on the right a flat, accurate excerpt of the real product UI (one job with its category badge and its action ("Write email" or "Prepare application"), with a status timeline). No stock photos, no abstract shapes, no gradient backgrounds.

```
+----------------------------------------------------------------------+
| [mark] Doorstep                         How it works  Pricing  Log in |
+----------------------------------------------------------------------+
|  Headline (Display, left aligned)         +-------------------------+ |
|  One sentence of what Doorstep does.      | Job: Product Analyst    | |
|  [Start free]  [See how it works]         | Outreach   Match 86     | |
|                                           | Draft  Approved  Sent   | |
|                                           +-------------------------+ |
+----------------------------------------------------------------------+
```
Rest of the landing page: a short explanation of the two services (use a numbered list only where the order really matters, such as the steps of applying directly), a comparison of the plans, a short FAQ, and a footer with Terms, Privacy and contact. Real content only; no invented statistics, logos or testimonials.

## 6. Components

All components live in `src/components/ui`. Each supports light and dark, keyboard use, and visible focus.

### 6.1 Focus and interaction
- Focus ring: 2 px solid `--primary`, 2 px offset, on every interactive element. Never remove outlines without replacement.
- Hover changes colour only (no movement). Pressed uses the active token.
- Disabled: `--surface-muted` background, `--text-subtle` text, `cursor: not-allowed`.

### 6.2 Button
| Variant | Style |
|---|---|
| Primary | `--primary` background, `--on-primary` text |
| Secondary | `--surface` background, 1 px `--border-strong`, `--text` text |
| Ghost | transparent, `--text` text, hover `--surface-muted` |
| Destructive | `--danger` background, white text (light), dark text on `--danger` in dark theme if contrast requires |
| Link | `--primary` text, underlined on hover |

Sizes: small 32 px, medium 40 px (default), large 48 px (marketing and auth). Horizontal padding 16 px. Radius `--radius-control`. Font 14 or 16 px, weight 600. Icon-only buttons are 40 x 40 with an accessible label. One primary button per view region. Do not add arrows or chevrons to button text.

### 6.3 Inputs
Height 40 px, `--surface` background, 1 px `--border-strong`, radius control. Focus: border `--primary` plus the focus ring. Error: border `--danger` and a message under the field in `--danger` with an icon. Labels sit above the field, always visible (never placeholder-only). Helper text 14 px `--text-muted`. Textareas for email drafts use body size with 24 px line height.

### 6.4 Select, checkbox, radio, switch
Radix-based, styled to tokens. Checkbox and radio 18 px. Switch 36 x 20, on state `--primary`.

### 6.5 Badge (status)
Radius 4 px, padding 2 x 8 px, Caption style, soft background with matching text, plus a 6 px solid dot or an icon. Sentence case text.

| Status | Token pair | Label |
|---|---|---|
| Draft | surface-muted / text-muted | Draft |
| Approved | info-soft / info | Approved |
| Sending | info-soft / info | Sending |
| Sent | success-soft / success | Sent |
| Failed | danger-soft / danger | Failed |
| Cancelled | surface-muted / text-muted | Cancelled |
| Preparing | info-soft / info | Preparing |
| Ready for review | accent-soft / accent | Ready for review |
| Applied | success-soft / success | Applied |
| Category: Outreach | primary-soft / primary | Outreach |
| Category: Apply directly | surface-muted / text | Apply directly |
| Contact lookup pending | surface-muted / text-muted | Checking for a contact |
| Valid email | success-soft / success | Valid |
| Risky email | accent-soft / accent | Risky |
| Invalid email | danger-soft / danger | Invalid |

### 6.6 Table and list
Header row `--surface-muted`, Body small text, 1 px row dividers, row height 52 px (compact 44 px), row hover `--surface-muted`. Sticky header for long lists. Numeric columns right-aligned with tabular numerals. On mobile, tables become stacked lists with the same information order. Job rows: title (H4), company and location in muted text on one line, posted time right-aligned, actions at the end.

### 6.7 Panel
`--surface`, 1 px `--border`, radius 8 px, padding 20 or 24 px. No shadow. A panel header, if needed, has H3 and an optional action on the right, separated by a 1 px divider.

### 6.8 Tabs
Underline style: 2 px `--primary` bar under the active tab, muted text for inactive tabs, 40 px height, 1 px bottom border across the tab bar.

### 6.9 Dialog and drawer
`--surface`, radius 12 px, `--shadow-popover`, an overlay of solid `--text` at 40 percent opacity (no blur). Title H3, actions right-aligned with the primary action last. Escape closes. Focus is trapped.

### 6.10 Toast
Bottom-right on desktop, bottom on mobile. `--surface` background, 1 px border, left 3 px status colour bar. Use `aria-live="polite"`. Message names the action result using the same verb as the button ("Draft approved", "Documents approved"). Auto-dismiss after 5 seconds except errors.

### 6.11 Empty state
Left-aligned inside the panel, or centred in a full page: one H3 that says what is missing, one sentence on what to do, one primary action. No illustrations.
Example: "No outreach yet" / "Open an Outreach job and choose Write email to create your first draft." / [Browse jobs].

### 6.12 Skeleton and loading
Solid `--surface-muted` blocks with a gentle opacity pulse (1.2 s). No shimmer gradients. Buttons in progress show a small spinner (stroke only, current colour) and keep their width.

### 6.13 Domain components

**Status timeline (the signature element).** Vertical list, 12 px solid circles connected by a 2 px `--border` line. Completed steps: filled `--success` circle with a check. Current step: filled `--primary` circle. Pending: hollow circle with `--border-strong` outline. Each step shows a label and a timestamp (Caption, muted). Failed step: `--danger` circle with an X and the reason in text. No proof thumbnails in V1.

Timeline steps in V1: outreach (Draft, Approved, Sent) and applications (Preparing, Ready for review, Approved, Applied). Later tiers add Replied, follow-ups and proof.

**Job row and job detail.** See Table. Detail page: title H1, company and location, one action area that depends on the category ("Write email" for Outreach jobs, "Prepare application" for Apply directly jobs) with the plan limit shown in muted text beside it, then description in a 720 px reading column.

**Email draft editor.** A bordered panel with: To (contact name, title, email, Valid badge), Subject input, Body textarea, a quiet read-only footer preview showing the opt-out line, and actions: "Approve and schedule" (primary), "Save draft" (secondary), "Skip" (ghost). Shows "Will send on" date and time after approval. Word count in Caption.

**Stat blocks (dashboard).** The dashboard has two sections, Outreach and Applied directly, each a row of four figures separated by 1 px vertical dividers inside one panel (not separate cards). Number in H2 with tabular numerals, label below in Body small muted. Each figure is a link to its list.

**Plan comparison.** A table with plans as columns and features as rows; the current plan column has `--primary-soft` header. Use the accent sparingly, for example on a "Recommended" badge.

**Category tabs and filter panel (jobs feed).** Tabs: All, Outreach, Apply directly, Checking, each with a count. A left filter panel (collapsing into a drawer below `lg`) holds location, work mode, job type, experience level, posted, company, status and sort. Active filters appear as removable tags above the list. Filter state lives in the URL.

**Onboarding stepper.** A horizontal list of five steps (Preferences, Resume, LinkedIn, Review profile, Finding jobs) with completed steps checked. This is a real sequence, so numbering is appropriate here. Each step is one focused form on a 720 px column.

**Merged profile review.** Two-column comparison (Resume, LinkedIn) with conflicting fields highlighted using `--accent-soft` and a radio choice per conflict. The chosen value shows in a summary panel.

**Application review screen.** Three columns on desktop: tailored resume editor, cover letter editor, job description (read only). Below `lg` the columns become tabs. AI flags appear in an `--accent-soft` panel above the editors, each with "Fix" or "Dismiss". The action bar at the bottom: Approve documents, Download PDFs, Open job site, Mark as applied.

**Match score.** A plain number (for example 86) in tabular numerals next to the category badge. No gauges or rings.

## 7. Iconography

- Library: lucide-react. Stroke width 1.5. Sizes 16 and 20 px. Colour inherits text colour.
- Icons accompany text labels; icon-only controls need an `aria-label` and tooltip.
- No emoji anywhere in the interface. No sparkle or magic-wand icons to signal AI. AI-assisted content is labelled in plain text ("Suggested draft").

## 8. Motion

- Motion only responds to user actions: opening dialogs and menus, expanding rows, confirming actions.
- Duration 120 to 200 ms, ease-out. Opacity and a 4 px translate at most.
- No page-load entrance animations, no scroll-triggered reveals, no hover lifts on cards, no confetti.
- Respect `prefers-reduced-motion`: disable all non-essential transitions.

## 9. Logo and brand

- Wordmark: "Doorstep" in Schibsted Grotesk, weight 700, `--text` colour.
- Mark: a solid arched doorway in `--primary`, placed left of the wordmark at the cap height.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" role="img" aria-label="Doorstep">
  <path d="M4 22V11a8 8 0 0 1 16 0v11h-4.5v-5.5a3.5 3.5 0 0 0-7 0V22z" fill="currentColor"/>
</svg>
```
- The mark is an arch with a smaller arched opening (door and threshold). Favicon uses the mark on `--primary` with `--on-primary` colour in a rounded square of 6 px radius.
- Do not use gradients, shadows, outlines or effects on the logo.

## 10. Copy and voice

Tone: calm, direct, specific, respectful. Like a competent colleague, not a marketer.

Rules:
- Sentence case for headings, buttons, labels and menus.
- Say what happens: "Approve and schedule", not "Submit". Keep the same verb through the flow: the button says "Approve and schedule", the toast says "Draft approved and scheduled".
- Name things in the user's language: "Write email", "Prepare application", "Applied", not "campaign", "pipeline", "sequence".
- Errors state what happened and what to do next. They do not apologise or blame. Example: "Your Gmail connection expired. Reconnect Gmail to send this email."
- Empty states invite an action (Section 6.11).
- Do not use hype words: unlock, supercharge, revolutionize, seamless, effortless, game-changing, next-gen.
- Do not use middle-dot strings ("A · B · C") or spaced em dashes in labels. Use separate lines or commas.
- Do not promise outcomes. Never write "get hired", "guaranteed" or invented numbers. Describe the service: "We draft the email. You approve it. It sends from your Gmail."
- AI transparency: label drafts as "Suggested draft" and tailored documents as "Tailored by Doorstep. Review before you apply.".
- Legal pages use plain English headings and short paragraphs, and are marked "Template, pending legal review" until a lawyer approves them.

Microcopy reference:
| Moment | Copy |
|---|---|
| Primary job actions | "Write email", "Prepare application", "Open job site", "Mark as applied" |
| Draft actions | "Approve and schedule", "Save draft", "Skip" |
| Plan limit reached | "You have used all drafts on your plan this month. Upgrade to create more." |
| Contact lookup pending | "Checking for a contact. This usually takes a few minutes." |
| Gmail not connected | "Connect Gmail to send emails from your own address." |
| Email blocked | "This address could not be verified, so it was not queued. Choose another contact." |
| Opt-out footer (in emails) | "If you would rather not hear from me, opt out here: [link]. I will not contact you again." |

## 11. Accessibility

- WCAG 2.2 AA minimum: contrast, focus visibility, target size at least 24 px (controls are 32 to 48 px).
- All form fields have labels, descriptions and error messages linked by `aria-describedby`.
- Keyboard: every action reachable and operable; dialogs trap focus; skip link to main content.
- Do not rely on colour alone for status (badges include text).
- Support zoom to 200 percent without loss of content.
- Dark and light themes are tested for contrast separately.

## 12. Theme behaviour

- Options: Light, Dark, System (default System). Toggle in the top bar and in Settings.
- The scaffold uses `next-themes`, which stores the choice in the browser's local storage and sets the class with an inline script before paint (no flash). Switching to a cookie (so the server knows the theme) is optional later.
- Marketing and app share the same tokens.

## 13. Self-check before finishing any UI task

1. No gradients, shadows on panels, emoji, or new colours or fonts.
2. Uses tokens and the type scale only.
3. Looks right in light and dark.
4. Focus visible and keyboard operable.
5. Copy follows Section 10.
6. Not every block is the same rounded card: radius and structure follow hierarchy.
7. Loading, empty and error states exist.
8. Works at 360 px width.
