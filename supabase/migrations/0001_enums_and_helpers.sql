-- Doorstep schema, part 1: enums and shared helpers. See docs/DATABASE.md.

create type public.plan_tier as enum ('free', 'starter', 'pro');
create type public.subscription_status as enum ('active', 'trialing', 'past_due', 'canceled', 'incomplete');
create type public.work_mode as enum ('remote', 'hybrid', 'onsite');
create type public.job_type as enum ('full_time', 'part_time', 'internship', 'contract');
create type public.experience_level as enum ('student', 'entry', 'mid', 'senior');
create type public.job_route as enum ('pending', 'outreach', 'direct_apply');
create type public.match_state as enum ('new', 'saved', 'hidden');
create type public.contact_lookup_status as enum ('pending', 'found', 'not_found', 'error');
create type public.email_status as enum ('unknown', 'valid', 'risky', 'invalid');
create type public.search_run_status as enum ('queued', 'running', 'completed', 'failed');
create type public.outreach_status as enum ('draft', 'approved', 'sending', 'sent', 'failed', 'cancelled');
create type public.outreach_type as enum ('initial', 'followup');
create type public.direct_application_status as enum
  ('preparing', 'ready_for_review', 'approved', 'applied', 'failed', 'cancelled');
create type public.source_kind as enum ('api', 'ats_public', 'scraper');

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
