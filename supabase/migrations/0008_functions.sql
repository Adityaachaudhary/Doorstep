-- Part 8: service-role functions. They enforce state transitions and queue claiming.
-- Client roles cannot execute them (see the grants at the end). Server actions authenticate the user,
-- check plan limits in TypeScript (src/config/plans.ts), then call these with the service role.

create function public.request_job_search(p_user_id uuid, p_trigger text, p_query jsonb default '{}'::jsonb)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  if p_trigger not in ('onboarding', 'manual', 'scheduled') then
    raise exception 'invalid_trigger';
  end if;
  select id into v_id from public.job_search_runs
    where user_id = p_user_id and status in ('queued', 'running') limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.job_search_runs (user_id, status, trigger, query)
    values (p_user_id, 'queued', p_trigger, p_query) returning id into v_id;
  return v_id;
end;
$$;

create function public.create_direct_application(p_user_id uuid, p_job_id uuid, p_resume_id uuid)
returns public.direct_applications language plpgsql as $$
declare v_job public.jobs; v_row public.direct_applications;
begin
  select * into v_job from public.jobs where id = p_job_id and is_active;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.route <> 'direct_apply' then raise exception 'job_not_direct_apply'; end if;
  if not exists (select 1 from public.job_matches where user_id = p_user_id and job_id = p_job_id) then
    raise exception 'job_not_in_feed';
  end if;
  if not exists (select 1 from public.resumes where id = p_resume_id and user_id = p_user_id) then
    raise exception 'resume_not_found';
  end if;

  insert into public.direct_applications (user_id, job_id, resume_id, status)
  values (p_user_id, p_job_id, p_resume_id, 'preparing')
  on conflict (user_id, job_id) do update set
    status = case when direct_applications.status in ('failed', 'cancelled') then 'preparing'
                  else direct_applications.status end,
    resume_id = case when direct_applications.status in ('failed', 'cancelled') then excluded.resume_id
                     else direct_applications.resume_id end,
    failure_reason = case when direct_applications.status in ('failed', 'cancelled') then null
                          else direct_applications.failure_reason end,
    processing_started_at = case when direct_applications.status in ('failed', 'cancelled') then null
                                 else direct_applications.processing_started_at end,
    docs_approved_at = case when direct_applications.status in ('failed', 'cancelled') then null
                            else direct_applications.docs_approved_at end
  returning * into v_row;
  return v_row;
end;
$$;

create function public.approve_direct_application(p_user_id uuid, p_id uuid)
returns public.direct_applications language plpgsql as $$
declare v_row public.direct_applications;
begin
  update public.direct_applications
    set status = 'approved', docs_approved_at = now()
    where id = p_id and user_id = p_user_id and status = 'ready_for_review'
    returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

create function public.mark_applied(p_user_id uuid, p_id uuid)
returns public.direct_applications language plpgsql as $$
declare v_row public.direct_applications;
begin
  update public.direct_applications
    set status = 'applied', applied_at = now()
    where id = p_id and user_id = p_user_id and status = 'approved'
    returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

create function public.cancel_direct_application(p_user_id uuid, p_id uuid)
returns public.direct_applications language plpgsql as $$
declare v_row public.direct_applications;
begin
  update public.direct_applications
    set status = 'cancelled'
    where id = p_id and user_id = p_user_id and status not in ('applied', 'cancelled')
    returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

-- Approve a draft email and choose its send slot (daily cap and spacing). The caller passes trusted limits.
create function public.approve_outreach(
  p_user_id uuid,
  p_message_id uuid,
  p_daily_cap int,
  p_min_spacing_minutes int,
  p_window_start_hour int
) returns public.outreach_messages language plpgsql as $$
declare
  m public.outreach_messages;
  c public.contacts;
  last_slot timestamptz;
  slot timestamptz;
  day_start timestamptz;
  day_count int;
  guard int := 0;
begin
  select * into m from public.outreach_messages
    where id = p_message_id and user_id = p_user_id for update;
  if not found then raise exception 'not_found'; end if;
  if m.status <> 'draft' then raise exception 'invalid_transition'; end if;

  select * into c from public.contacts where id = m.contact_id;
  if c.email_status <> 'valid' then raise exception 'email_blocked'; end if;
  if exists (select 1 from public.suppression_list where email = lower(c.email)) then
    raise exception 'email_blocked';
  end if;
  if exists (select 1 from public.user_do_not_contact where user_id = p_user_id and email = lower(c.email)) then
    raise exception 'email_blocked';
  end if;
  if p_daily_cap <= 0 then raise exception 'daily_cap_zero'; end if;

  select max(coalesce(sent_at, scheduled_for)) into last_slot
    from public.outreach_messages
    where user_id = p_user_id and status in ('approved', 'sending', 'sent');
  slot := case when last_slot is null then now()
               else greatest(now(), last_slot + make_interval(mins => p_min_spacing_minutes)) end;

  loop
    guard := guard + 1;
    if guard > 60 then raise exception 'no_slot'; end if;
    day_start := date_trunc('day', slot at time zone 'UTC') at time zone 'UTC';
    select count(*) into day_count from public.outreach_messages
      where user_id = p_user_id and status in ('approved', 'sending', 'sent')
        and coalesce(sent_at, scheduled_for) >= day_start
        and coalesce(sent_at, scheduled_for) < day_start + interval '1 day';
    exit when day_count < p_daily_cap;
    slot := day_start + interval '1 day' + make_interval(hours => p_window_start_hour);
  end loop;

  update public.outreach_messages
    set status = 'approved', approved_at = now(), scheduled_for = slot
    where id = p_message_id
    returning * into m;
  return m;
end;
$$;

create function public.increment_usage(p_user_id uuid, p_metric text, p_amount int default 1)
returns int language plpgsql as $$
declare v_count int;
begin
  insert into public.usage_counters (user_id, metric, period_start, count)
  values (p_user_id, p_metric, (date_trunc('month', now() at time zone 'utc'))::date, p_amount)
  on conflict (user_id, metric, period_start)
  do update set count = public.usage_counters.count + excluded.count
  returning count into v_count;
  return v_count;
end;
$$;

-- Queue claiming for Edge Functions (FOR UPDATE SKIP LOCKED).
create function public.claim_queued_search_runs(p_limit int)
returns setof public.job_search_runs language sql as $$
  update public.job_search_runs r
    set status = 'running', started_at = now()
    where r.id in (
      select id from public.job_search_runs where status = 'queued'
      order by created_at for update skip locked limit p_limit)
    returning r.*;
$$;

create function public.claim_preparing_applications(p_limit int)
returns setof public.direct_applications language sql as $$
  update public.direct_applications d
    set processing_started_at = now()
    where d.id in (
      select id from public.direct_applications
      where status = 'preparing' and processing_started_at is null
      order by created_at for update skip locked limit p_limit)
    returning d.*;
$$;

create function public.claim_due_outreach(p_limit int)
returns setof public.outreach_messages language sql as $$
  update public.outreach_messages o
    set status = 'sending'
    where o.id in (
      select id from public.outreach_messages
      where status = 'approved' and approved_at is not null and scheduled_for <= now()
      order by scheduled_for for update skip locked limit p_limit)
    returning o.*;
$$;

create function public.claim_pending_companies(p_limit int)
returns setof public.companies language sql as $$
  update public.companies c
    set contact_lookup_claimed_at = now()
    where c.id in (
      select co.id from public.companies co
      where co.contact_lookup_status in ('pending', 'error')
        and co.contact_lookup_claimed_at is null
        and (co.contact_looked_up_at is null or co.contact_looked_up_at < now() - interval '1 hour')
        and exists (
          select 1 from public.jobs j join public.job_matches jm on jm.job_id = j.id where j.company_id = co.id)
      order by co.created_at for update skip locked limit p_limit)
    returning c.*;
$$;

-- After the email finder ran for a company: store the status and set the category of its jobs.
create function public.finalize_company_lookup(p_company_id uuid, p_status public.contact_lookup_status)
returns void language plpgsql as $$
begin
  update public.companies
    set contact_lookup_status = p_status, contact_looked_up_at = now(), contact_lookup_claimed_at = null
    where id = p_company_id;

  -- On error the jobs stay pending; the pending timeout moves them to direct_apply later.
  if p_status = 'error' then return; end if;

  update public.jobs
    set route = case when exists (
          select 1 from public.contacts
          where company_id = p_company_id and email_status = 'valid')
        then 'outreach'::public.job_route else 'direct_apply'::public.job_route end,
        route_updated_at = now()
    where company_id = p_company_id and is_active;
end;
$$;

-- Jobs stuck in pending past the timeout become direct_apply so the user is never stuck.
create function public.expire_pending_routes(p_max_hours int)
returns int language plpgsql as $$
declare v_count int;
begin
  update public.jobs set route = 'direct_apply', route_updated_at = now()
    where route = 'pending' and fetched_at < now() - make_interval(hours => p_max_hours);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Lookups older than the TTL are repeated.
create function public.refresh_stale_lookups(p_ttl_days int)
returns int language plpgsql as $$
declare v_count int;
begin
  update public.companies set contact_lookup_status = 'pending'
    where contact_lookup_status in ('found', 'not_found')
      and contact_looked_up_at < now() - make_interval(days => p_ttl_days);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Return stuck work to a safe state. Called at the start of each cron run.
create function public.recover_stuck_work(p_search_minutes int, p_prepare_minutes int)
returns void language plpgsql as $$
begin
  update public.job_search_runs
    set status = 'failed', error_code = 'timeout', finished_at = now()
    where status = 'running' and started_at < now() - make_interval(mins => p_search_minutes);
  update public.direct_applications
    set processing_started_at = null
    where status = 'preparing' and processing_started_at < now() - make_interval(mins => p_prepare_minutes);
  update public.companies
    set contact_lookup_claimed_at = null
    where contact_lookup_claimed_at < now() - interval '15 minutes';
  -- Messages stuck in 'sending' are NOT retried: the outcome is unknown (docs/rules.md section 9).
end;
$$;

-- Only the service role may execute these functions.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end;
$$;
