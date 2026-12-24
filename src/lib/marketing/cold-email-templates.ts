/**
 * Free cold email templates for job seekers (task T44, D-071). Written for Doorstep; placeholders are in square
 * brackets. Each one asks for one thing and fits on a phone screen.
 */

export interface ColdEmailTemplate {
  slug: string;
  title: string;
  when: string;
  subject: string;
  body: string;
}

export const COLD_EMAIL_TEMPLATES: ColdEmailTemplate[] = [
  {
    slug: "posted-job-hiring-manager",
    title: "To the hiring manager for a posted job",
    when: "The job is on the company's site and you found the person the role reports to.",
    subject: "[Job title] role: [one result you are proud of]",
    body: `Hi [first name],

I saw the [job title] role on [company]'s careers page. In my last role at [previous company] I [result with a number, for example "cut page load time by 40%"], which looks close to what the posting asks for in [area from the job description].

I have applied through the site as well. Would you be open to a 15-minute call next week, or should I speak with someone else on your team?

Thanks,
[your name]
[link to your resume or portfolio]`,
  },
  {
    slug: "founder-small-startup",
    title: "To a founder at a small startup",
    when: "The company is small enough that a founder still reads hiring email.",
    subject: "[Your role] who has [done the thing they need]",
    body: `Hi [first name],

[Company]'s [product or recent launch] caught my eye because [one specific, honest reason]. I am a [your role] with [years] years of [relevant experience], most recently [one result].

If you are hiring for [role] now or soon, I would like to help with [one thing they are likely working on]. My resume is here: [link].

Happy to send more detail, or to stop here if the timing is wrong.

[your name]`,
  },
  {
    slug: "after-funding-news",
    title: "After the company announced funding",
    when: "The company announced a funding round and is likely to grow the team.",
    subject: "Congratulations on the [round] — [your role] here",
    body: `Hi [first name],

Congratulations on the [round] announced on [date]. Teams often grow [team or function] after a round, and that is where I work: [one-line summary of your experience].

At [previous company] I [result]. If a [role] is in your plans, I would be glad to talk. My resume: [link].

Best,
[your name]`,
  },
  {
    slug: "follow-up",
    title: "One follow-up, a week later",
    when: "You had no reply after about a week. Send one follow-up, then stop.",
    subject: "Re: [your original subject]",
    body: `Hi [first name],

Following up once on my note about the [job title] role. Since then I [one small new thing, for example "finished a project that uses the same stack"].

If it is not a fit, no reply needed. Thank you for reading.

[your name]`,
  },
];

export const COLD_EMAIL_TIPS: string[] = [
  "Write to one person by name, about one job or one need. Generic emails sent to many people get few replies.",
  "Lead with a result you can back up. Only claim what your resume shows.",
  "Ask for one small thing, such as a short call or the right person to contact.",
  "Keep it short: about 120 words.",
  "Follow up once, about a week later, then stop.",
  "Send from your own email address, and only to work addresses the company or person has published.",
];
