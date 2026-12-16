-- Part 26: plans Free, Pro and Max, and the startup-leads usage metric (decision D-062).
--
-- The plan_tier values are renamed in place, so every row that uses them follows: the old top plan 'pro'
-- becomes 'max' first, then the old 'starter' becomes 'pro'. Order matters: renaming 'starter' first would
-- clash with the existing 'pro'. Profiles, subscriptions and apply_stripe_subscription keep working with no
-- other change. Prices are not in the database (Stripe holds them; config/plans.ts shows them).
alter type public.plan_tier rename value 'pro' to 'max';
alter type public.plan_tier rename value 'starter' to 'pro';

-- Startup leads (T37) are counted like the other monthly limits.
alter table public.usage_counters drop constraint usage_counters_metric_check;
alter table public.usage_counters add constraint usage_counters_metric_check check (metric in
  ('job_searches', 'tailored_applications', 'drafts_generated', 'outreach_sent', 'ats_checks', 'leads_unlocked'));
