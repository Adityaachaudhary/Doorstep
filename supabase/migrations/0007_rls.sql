-- Part 7: Row Level Security and privileges. ONE role (user). No admin policies anywhere.
-- Default deny: RLS on every table, and client roles get only the privileges listed here.
-- Status changes that must not be forged by the client are made by service-role functions (0008).

alter table public.profiles enable row level security;
alter table public.candidate_profiles enable row level security;
alter table public.resumes enable row level security;
alter table public.linkedin_imports enable row level security;
alter table public.ats_checks enable row level security;
alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.jobs enable row level security;
alter table public.job_matches enable row level security;
alter table public.job_search_runs enable row level security;
alter table public.job_sync_runs enable row level security;
alter table public.direct_applications enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.gmail_connections enable row level security;
alter table public.suppression_list enable row level security;
alter table public.user_do_not_contact enable row level security;
alter table public.optout_tokens enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.webhook_events enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;

-- Start from nothing for client roles.
revoke all on all tables in schema public from anon, authenticated;

-- profiles
grant select on public.profiles to authenticated;
grant update (full_name, theme_preference) on public.profiles to authenticated;
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- candidate_profiles (search_profile and daily_send_cap are set by service code)
grant select on public.candidate_profiles to authenticated;
grant update (target_roles, target_locations, work_modes, job_types, experience_level, work_authorization, linkedin_url)
  on public.candidate_profiles to authenticated;
create policy candidate_profiles_select_own on public.candidate_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy candidate_profiles_update_own on public.candidate_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- resumes
grant select, insert, update, delete on public.resumes to authenticated;
create policy resumes_select_own on public.resumes for select to authenticated using (user_id = (select auth.uid()));
create policy resumes_insert_own on public.resumes for insert to authenticated with check (user_id = (select auth.uid()));
create policy resumes_update_own on public.resumes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy resumes_delete_own on public.resumes for delete to authenticated using (user_id = (select auth.uid()));

-- linkedin_imports
grant select, insert, update, delete on public.linkedin_imports to authenticated;
create policy linkedin_imports_select_own on public.linkedin_imports for select to authenticated
  using (user_id = (select auth.uid()));
create policy linkedin_imports_insert_own on public.linkedin_imports for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy linkedin_imports_update_own on public.linkedin_imports for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy linkedin_imports_delete_own on public.linkedin_imports for delete to authenticated
  using (user_id = (select auth.uid()));

-- ats_checks (written by service code)
grant select, delete on public.ats_checks to authenticated;
create policy ats_checks_select_own on public.ats_checks for select to authenticated using (user_id = (select auth.uid()));
create policy ats_checks_delete_own on public.ats_checks for delete to authenticated using (user_id = (select auth.uid()));

-- shared reference data: read-only for signed-in users
grant select on public.companies, public.jobs to authenticated;
create policy companies_select_all on public.companies for select to authenticated using (true);
create policy jobs_select_all on public.jobs for select to authenticated using (true);

-- contacts: only for companies the user has a matched job at, or contacts used in the user's own drafts
grant select on public.contacts to authenticated;
create policy contacts_select_related on public.contacts for select to authenticated
  using (
    exists (
      select 1 from public.outreach_messages om
      where om.contact_id = contacts.id and om.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.jobs j
      join public.job_matches jm on jm.job_id = j.id
      where j.company_id = contacts.company_id and jm.user_id = (select auth.uid())
    )
  );

-- job_matches: users can only change the state (save or hide)
grant select on public.job_matches to authenticated;
grant update (state) on public.job_matches to authenticated;
create policy job_matches_select_own on public.job_matches for select to authenticated using (user_id = (select auth.uid()));
create policy job_matches_update_own on public.job_matches for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- job_search_runs: read only (created through request_job_search by service code)
grant select on public.job_search_runs to authenticated;
create policy job_search_runs_select_own on public.job_search_runs for select to authenticated
  using (user_id = (select auth.uid()));

-- direct_applications: users edit content only while ready_for_review; transitions go through functions
grant select, delete on public.direct_applications to authenticated;
grant update (tailored_resume, cover_letter, notes) on public.direct_applications to authenticated;
create policy direct_applications_select_own on public.direct_applications for select to authenticated
  using (user_id = (select auth.uid()));
create policy direct_applications_update_own on public.direct_applications for update to authenticated
  using (user_id = (select auth.uid()) and status = 'ready_for_review')
  with check (user_id = (select auth.uid()));
create policy direct_applications_delete_own on public.direct_applications for delete to authenticated
  using (user_id = (select auth.uid()) and status <> 'applied');

-- outreach_messages: users edit subject and body only while draft; approval goes through approve_outreach()
grant select, delete on public.outreach_messages to authenticated;
grant update (subject, body) on public.outreach_messages to authenticated;
create policy outreach_select_own on public.outreach_messages for select to authenticated
  using (user_id = (select auth.uid()));
create policy outreach_update_own_draft on public.outreach_messages for update to authenticated
  using (user_id = (select auth.uid()) and status = 'draft')
  with check (user_id = (select auth.uid()));
create policy outreach_delete_own_draft on public.outreach_messages for delete to authenticated
  using (user_id = (select auth.uid()) and status = 'draft');

-- gmail_connections: never expose the encrypted token column to client roles
grant select (user_id, google_email, scopes, connected_at, revoked_at) on public.gmail_connections to authenticated;
create policy gmail_connections_select_own on public.gmail_connections for select to authenticated
  using (user_id = (select auth.uid()));

-- suppression_list, optout_tokens, webhook_events, audit_log, job_sync_runs: no client privileges (service role only)

-- user_do_not_contact (V1.1)
grant select, insert, delete on public.user_do_not_contact to authenticated;
create policy udnc_select_own on public.user_do_not_contact for select to authenticated using (user_id = (select auth.uid()));
create policy udnc_insert_own on public.user_do_not_contact for insert to authenticated with check (user_id = (select auth.uid()));
create policy udnc_delete_own on public.user_do_not_contact for delete to authenticated using (user_id = (select auth.uid()));

-- billing and usage: read only
grant select on public.subscriptions, public.usage_counters to authenticated;
create policy subscriptions_select_own on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy usage_counters_select_own on public.usage_counters for select to authenticated using (user_id = (select auth.uid()));

-- notifications
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete_own on public.notifications for delete to authenticated using (user_id = (select auth.uid()));
