-- Part 4: companies, contacts, jobs, matches, search runs. Shared reference data is written only by service code.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text unique,
  contact_lookup_status public.contact_lookup_status not null default 'pending',
  contact_looked_up_at timestamptz,
  contact_lookup_claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index companies_lookup_status_idx on public.companies (contact_lookup_status);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  full_name text,
  title text,
  email text not null check (email = lower(email)),
  email_status public.email_status not null default 'unknown',
  source text not null,
  found_at timestamptz not null default now(),
  unique (company_id, email)
);
create index contacts_email_idx on public.contacts (email);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_kind public.source_kind not null,
  source_job_id text not null,
  company_id uuid references public.companies (id) on delete set null,
  company_name text not null,
  title text not null,
  location text,
  country text,
  work_mode public.work_mode,
  job_type public.job_type,
  experience_level public.experience_level,
  description text not null default '',
  apply_url text not null,
  posted_at timestamptz,
  fetched_at timestamptz not null default now(),
  dedupe_hash text not null unique,
  route public.job_route not null default 'pending',
  route_updated_at timestamptz,
  raw jsonb,
  is_active boolean not null default true,
  search_vector tsvector generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(company_name, '') || ' ' || coalesce(description, ''))
  ) stored,
  created_at timestamptz not null default now(),
  unique (source, source_job_id)
);
create index jobs_search_vector_idx on public.jobs using gin (search_vector);
create index jobs_posted_at_idx on public.jobs (posted_at desc);
create index jobs_route_idx on public.jobs (route);
create index jobs_work_mode_idx on public.jobs (work_mode);
create index jobs_job_type_idx on public.jobs (job_type);
create index jobs_experience_level_idx on public.jobs (experience_level);
create index jobs_country_idx on public.jobs (country);
create index jobs_company_id_idx on public.jobs (company_id);

create table public.job_matches (
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  score numeric not null check (score between 0 and 100),
  state public.match_state not null default 'new',
  matched_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
create index job_matches_user_state_score_idx on public.job_matches (user_id, state, score desc);
create index job_matches_user_matched_idx on public.job_matches (user_id, matched_at desc);
create index job_matches_job_id_idx on public.job_matches (job_id);

create table public.job_search_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status public.search_run_status not null default 'queued',
  trigger text not null check (trigger in ('onboarding', 'manual', 'scheduled')),
  query jsonb not null default '{}'::jsonb,
  jobs_found int not null default 0,
  matches_created int not null default 0,
  error_code text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index job_search_runs_status_idx on public.job_search_runs (status, created_at);
create index job_search_runs_user_idx on public.job_search_runs (user_id, created_at desc);

create table public.job_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  fetched int not null default 0,
  inserted int not null default 0,
  updated int not null default 0,
  errors int not null default 0,
  error_summary text
);

create table public.ats_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  resume_id uuid not null references public.resumes (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  score int not null check (score between 0 and 100),
  report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index ats_checks_user_idx on public.ats_checks (user_id, created_at desc);
