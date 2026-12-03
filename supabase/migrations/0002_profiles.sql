-- Part 2: users and candidate preferences. One application role (user): no role column, no admin.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  plan public.plan_tier not null default 'free',
  onboarding_completed boolean not null default false,
  theme_preference text not null default 'system' check (theme_preference in ('light', 'dark', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.candidate_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  target_roles text[] not null default '{}',
  target_locations text[] not null default '{}',
  work_modes public.work_mode[] not null default '{}',
  job_types public.job_type[] not null default '{}',
  experience_level public.experience_level,
  work_authorization text,            -- optional and sensitive
  linkedin_url text,                  -- the URL the user entered for their own profile
  search_profile jsonb not null default '{}'::jsonb,
  search_profile_updated_at timestamptz,
  daily_send_cap int not null default 15 check (daily_send_cap between 0 and 200),
  followups_enabled boolean not null default true,   -- V1.1
  followup_after_days int not null default 5,        -- V1.1
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger candidate_profiles_set_updated_at before update on public.candidate_profiles
  for each row execute function public.set_updated_at();

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  );
  insert into public.candidate_profiles (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
