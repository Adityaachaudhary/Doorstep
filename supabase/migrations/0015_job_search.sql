-- Part 15: per-user job search (task T14, Architecture.md 5.3 and 5.4, appflow.md 3 and 5).
-- The run-job-search Edge Function claims queued runs, searches query sources (with a short-term cache of
-- identical queries), scores candidate jobs from the shared table for the user and saves job_matches.
-- All functions are service role only; server code passes the user id it has verified.

-- Progress for onboarding step 5: what a running search is doing now.
alter table public.job_search_runs
  add column stage text check (stage in ('searching', 'matching'));

-- At most one queued or running search per user, also under parallel requests.
create unique index job_search_runs_one_active_idx
  on public.job_search_runs (user_id) where status in ('queued', 'running');

-- Identical source queries within JOB_SEARCH.queryCacheHours are not sent again: the jobs they returned
-- are already in the shared jobs table. Holds only a hash of the query, never the query text.
create table public.job_query_cache (
  source text not null,
  query_hash text not null,
  fetched_at timestamptz not null default now(),
  job_count int not null default 0,
  primary key (source, query_hash)
);
alter table public.job_query_cache enable row level security;
revoke all on public.job_query_cache from anon, authenticated;

-- Queues a search. Returns the run id; the user's active run when one exists (nothing is counted);
-- or null when the plan limit is reached. Onboarding and manual searches count against the plan
-- (p_limit, null = unlimited); scheduled refreshes do not (D-037).
drop function public.request_job_search(uuid, text, jsonb);
create function public.request_job_search(
  p_user_id uuid, p_trigger text, p_limit int default null, p_query jsonb default '{}'::jsonb
)
returns uuid language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  if p_trigger not in ('onboarding', 'manual', 'scheduled') then
    raise exception 'invalid_trigger' using errcode = '22023';
  end if;

  select id into v_id from public.job_search_runs
   where user_id = p_user_id and status in ('queued', 'running');
  if v_id is not null then return v_id; end if;

  insert into public.job_search_runs (user_id, status, trigger, query)
  values (p_user_id, 'queued', p_trigger, p_query)
  on conflict (user_id) where status in ('queued', 'running') do nothing
  returning id into v_id;
  if v_id is null then
    -- A parallel request queued one first.
    select id into v_id from public.job_search_runs
     where user_id = p_user_id and status in ('queued', 'running');
    return v_id;
  end if;

  if p_trigger <> 'scheduled' and not public.consume_usage(p_user_id, 'job_searches', p_limit) then
    delete from public.job_search_runs where id = v_id;
    return null;
  end if;
  return v_id;
end;
$$;

-- Gives back the counted search of a run that did not finish (failed or timed out), so a failure on our
-- side never uses up the user's plan.
create function public.refund_search_usage(p_run_id uuid)
returns void language plpgsql set search_path = public as $$
declare r public.job_search_runs;
begin
  select * into r from public.job_search_runs where id = p_run_id;
  if not found or r.trigger = 'scheduled' then return; end if;
  update public.usage_counters
     set count = greatest(count - 1, 0)
   where user_id = r.user_id
     and metric = 'job_searches'
     and period_start = (date_trunc('month', r.created_at at time zone 'utc'))::date;
end;
$$;

-- What the search needs about the user: the stored search profile and the preferences used in scoring.
create function public.get_search_input(p_user_id uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'search_profile', cp.search_profile,
    'search_profile_ready', cp.search_profile_updated_at is not null,
    'target_roles', to_jsonb(cp.target_roles),
    'target_locations', to_jsonb(cp.target_locations),
    'work_modes', to_jsonb(cp.work_modes),
    'job_types', to_jsonb(cp.job_types),
    'experience_level', cp.experience_level
  )
  from public.candidate_profiles cp
  where cp.user_id = p_user_id;
$$;

create function public.set_search_run_stage(p_run_id uuid, p_stage text)
returns void language sql set search_path = public as $$
  update public.job_search_runs set stage = p_stage where id = p_run_id and status = 'running';
$$;

-- Was this exact source query sent within p_hours? Used to skip repeated calls to rate-limited APIs.
create function public.query_cache_fresh(p_source text, p_query_hash text, p_hours int)
returns boolean language sql stable set search_path = public as $$
  select exists (
    select 1 from public.job_query_cache
     where source = p_source and query_hash = p_query_hash
       and fetched_at > now() - make_interval(hours => p_hours)
  );
$$;

create function public.record_query_cache(p_source text, p_query_hash text, p_job_count int)
returns void language sql set search_path = public as $$
  insert into public.job_query_cache (source, query_hash, fetched_at, job_count)
  values (p_source, p_query_hash, now(), greatest(p_job_count, 0))
  on conflict (source, query_hash) do update set fetched_at = now(), job_count = excluded.job_count;
$$;

-- Active jobs whose title, company or description match any of the terms (each term's words must all
-- appear), best text match first, then newest. Only jobs posted within p_max_age_days (or undated).
-- Descriptions are cut to 4,000 characters: enough for skill matching, small enough for the function.
create function public.search_candidate_jobs(p_terms text[], p_limit int, p_max_age_days int)
returns table (
  id uuid, title text, description text, location text, work_mode public.work_mode,
  job_type public.job_type, experience_level public.experience_level, posted_at timestamptz
)
language plpgsql stable set search_path = public as $$
declare
  q tsquery;
  t text;
  part tsquery;
begin
  foreach t in array coalesce(p_terms, '{}') loop
    part := websearch_to_tsquery('english', left(t, 200));
    if numnode(part) > 0 then
      q := case when q is null then part else q || part end;
    end if;
  end loop;
  if q is null then return; end if;

  return query
    select j.id, j.title, left(j.description, 4000), j.location, j.work_mode, j.job_type,
           j.experience_level, j.posted_at
      from public.jobs j
     where j.is_active
       and j.search_vector @@ q
       and (j.posted_at is null or j.posted_at > now() - make_interval(days => p_max_age_days))
     order by ts_rank(j.search_vector, q) desc, j.posted_at desc nulls last
     limit greatest(least(p_limit, 2000), 1);
end;
$$;

-- Saves scored matches. New pairs are inserted with state 'new'; existing ones only get the new score, so
-- saved and hidden states are kept (hidden jobs never come back). Returns how many were new.
create function public.save_job_matches(p_user_id uuid, p_matches jsonb)
returns int language plpgsql set search_path = public as $$
declare v_created int;
begin
  with input as (
    select (m->>'job_id')::uuid as job_id, least(greatest((m->>'score')::numeric, 0), 100) as score
      from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
  ), upserted as (
    insert into public.job_matches (user_id, job_id, score)
    select p_user_id, i.job_id, i.score
      from input i
      join public.jobs j on j.id = i.job_id and j.is_active
    on conflict (user_id, job_id) do update set score = excluded.score
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into v_created from upserted;
  return coalesce(v_created, 0);
end;
$$;

-- Ends a running search and tells the user. Completed: "Your jobs are ready" for onboarding and manual
-- searches, and for scheduled ones only when they found something new. Failed: the counted search is given
-- back and, unless scheduled, the user is told.
create function public.finish_job_search_run(
  p_run_id uuid, p_status text, p_jobs_found int, p_matches_created int, p_query jsonb, p_error_code text
)
returns void language plpgsql set search_path = public as $$
declare r public.job_search_runs;
begin
  if p_status not in ('completed', 'failed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.job_search_runs
     set status = p_status::public.search_run_status,
         stage = null,
         jobs_found = greatest(coalesce(p_jobs_found, 0), 0),
         matches_created = greatest(coalesce(p_matches_created, 0), 0),
         query = coalesce(p_query, query),
         error_code = case when p_status = 'failed' then left(coalesce(p_error_code, 'unknown'), 64) end,
         finished_at = now()
   where id = p_run_id and status = 'running'
  returning * into r;
  if not found then return; end if;

  if p_status = 'completed' then
    if r.trigger <> 'scheduled' or r.matches_created > 0 then
      insert into public.notifications (user_id, type, title, body, link)
      values (
        r.user_id, 'jobs_ready', 'Your jobs are ready',
        case
          when r.matches_created = 0 then 'No new matches this time. Try adding roles or locations.'
          when r.matches_created = 1 then 'We found 1 new job for you.'
          else 'We found ' || r.matches_created || ' new jobs for you.'
        end,
        '/jobs'
      );
    end if;
  else
    perform public.refund_search_usage(r.id);
    if r.trigger <> 'scheduled' then
      insert into public.notifications (user_id, type, title, body, link)
      values (r.user_id, 'search_failed', 'Your job search did not finish',
              'Nothing was counted against your plan. Try again from the Jobs page.', '/jobs');
    end if;
  end if;
end;
$$;

-- Runs stuck in 'running' longer than p_minutes are failed (and refunded) so the user can search again.
create function public.recover_stuck_search_runs(p_minutes int)
returns int language plpgsql set search_path = public as $$
declare
  r record;
  v_count int := 0;
begin
  for r in
    select id from public.job_search_runs
     where status = 'running' and started_at < now() - make_interval(mins => p_minutes)
     for update skip locked
  loop
    perform public.finish_job_search_run(r.id, 'failed', 0, 0, null, 'timeout');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- The older housekeeping function now uses the refunding path for search runs.
create or replace function public.recover_stuck_work(p_search_minutes int, p_prepare_minutes int)
returns void language plpgsql set search_path = public as $$
begin
  perform public.recover_stuck_search_runs(p_search_minutes);
  update public.direct_applications
    set processing_started_at = null
    where status = 'preparing' and processing_started_at < now() - make_interval(mins => p_prepare_minutes);
  update public.companies
    set contact_lookup_claimed_at = null
    where contact_lookup_claimed_at < now() - interval '15 minutes';
  -- Messages stuck in 'sending' are NOT retried: the outcome is unknown (docs/rules.md section 9).
end;
$$;

-- Scheduled refresh: queues a search for users with a confirmed search profile whose last search started
-- more than p_every_hours ago. Not counted against the plan. Returns how many were queued.
create function public.queue_scheduled_searches(p_every_hours int, p_limit int)
returns int language plpgsql set search_path = public as $$
declare v_count int;
begin
  with due as (
    select cp.user_id
      from public.candidate_profiles cp
     where cp.search_profile_updated_at is not null
       and not exists (
         select 1 from public.job_search_runs r
          where r.user_id = cp.user_id
            and (r.status in ('queued', 'running')
                 or r.created_at > now() - make_interval(hours => p_every_hours))
       )
     order by (select max(r.created_at) from public.job_search_runs r where r.user_id = cp.user_id)
              nulls first
     limit greatest(p_limit, 0)
  ), queued as (
    insert into public.job_search_runs (user_id, status, trigger)
    select user_id, 'queued', 'scheduled' from due
    on conflict (user_id) where status in ('queued', 'running') do nothing
    returning 1
  )
  select count(*) into v_count from queued;
  return v_count;
end;
$$;

revoke all on function public.request_job_search(uuid, text, int, jsonb) from public, anon, authenticated;
revoke all on function public.refund_search_usage(uuid) from public, anon, authenticated;
revoke all on function public.get_search_input(uuid) from public, anon, authenticated;
revoke all on function public.set_search_run_stage(uuid, text) from public, anon, authenticated;
revoke all on function public.query_cache_fresh(text, text, int) from public, anon, authenticated;
revoke all on function public.record_query_cache(text, text, int) from public, anon, authenticated;
revoke all on function public.search_candidate_jobs(text[], int, int) from public, anon, authenticated;
revoke all on function public.save_job_matches(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.finish_job_search_run(uuid, text, int, int, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.recover_stuck_search_runs(int) from public, anon, authenticated;
revoke all on function public.recover_stuck_work(int, int) from public, anon, authenticated;
revoke all on function public.queue_scheduled_searches(int, int) from public, anon, authenticated;

grant execute on function public.request_job_search(uuid, text, int, jsonb) to service_role;
grant execute on function public.refund_search_usage(uuid) to service_role;
grant execute on function public.get_search_input(uuid) to service_role;
grant execute on function public.set_search_run_stage(uuid, text) to service_role;
grant execute on function public.query_cache_fresh(text, text, int) to service_role;
grant execute on function public.record_query_cache(text, text, int) to service_role;
grant execute on function public.search_candidate_jobs(text[], int, int) to service_role;
grant execute on function public.save_job_matches(uuid, jsonb) to service_role;
grant execute on function public.finish_job_search_run(uuid, text, int, int, jsonb, text) to service_role;
grant execute on function public.recover_stuck_search_runs(int) to service_role;
grant execute on function public.recover_stuck_work(int, int) to service_role;
grant execute on function public.queue_scheduled_searches(int, int) to service_role;
