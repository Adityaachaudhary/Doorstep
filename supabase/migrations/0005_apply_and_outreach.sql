-- Part 5: Apply directly applications and Outreach messages.

create table public.direct_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  resume_id uuid not null references public.resumes (id) on delete restrict,
  status public.direct_application_status not null default 'preparing',
  tailored_resume jsonb,
  cover_letter text,
  ai_flags jsonb,
  docs_approved_at timestamptz,
  pdf_resume_path text,
  pdf_cover_letter_path text,
  applied_at timestamptz,
  failure_reason text,
  notes text,
  processing_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);
create index direct_applications_user_status_idx on public.direct_applications (user_id, status);
create index direct_applications_queue_idx on public.direct_applications (status, created_at);
create trigger direct_applications_set_updated_at before update on public.direct_applications
  for each row execute function public.set_updated_at();

create table public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete restrict,
  type public.outreach_type not null default 'initial',
  parent_message_id uuid references public.outreach_messages (id) on delete set null,
  subject text not null,
  body text not null,
  status public.outreach_status not null default 'draft',
  approved_at timestamptz,
  scheduled_for timestamptz,
  sent_at timestamptz,
  gmail_message_id text,
  gmail_thread_id text,
  idempotency_key text not null unique default gen_random_uuid()::text,
  replied_at timestamptz,
  error_code text,
  error_detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A message can only be approved, sending or sent if the user explicitly approved it.
  constraint outreach_requires_approval check (
    status in ('draft', 'cancelled', 'failed') or approved_at is not null
  )
);
create index outreach_user_status_idx on public.outreach_messages (user_id, status, scheduled_for);
create index outreach_contact_idx on public.outreach_messages (contact_id);
create index outreach_job_idx on public.outreach_messages (job_id);
create trigger outreach_messages_set_updated_at before update on public.outreach_messages
  for each row execute function public.set_updated_at();

create table public.gmail_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  google_email text not null,
  refresh_token_encrypted text not null,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table public.suppression_list (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  reason text not null check (reason in ('opt_out', 'bounce', 'complaint', 'manual')),
  source text not null check (source in ('optout_page', 'user_marked', 'system')),
  created_at timestamptz not null default now()
);

create table public.user_do_not_contact (   -- V1.1
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null check (email = lower(email)),
  created_at timestamptz not null default now(),
  primary key (user_id, email)
);

create table public.optout_tokens (
  token text primary key,
  message_id uuid not null references public.outreach_messages (id) on delete cascade,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index optout_tokens_message_idx on public.optout_tokens (message_id);
