-- Part 18: preparing Apply directly applications (task T18, Architecture 5.6).
-- The table, its RLS and the user-facing transition functions exist since 0005, 0007, 0008 and 0011. This adds
-- what the prepare-application Edge Function needs: a bounded claim, saving the result, failing with a refund,
-- and the usage refund itself. All functions are service role only.

-- 1. Claim bookkeeping. prepare_requested_at is when the user last asked for this preparation (the month its
--    use was counted in); prepare_attempts bounds how often a stuck row is claimed again.
alter table public.direct_applications
  add column prepare_requested_at timestamptz,
  add column prepare_attempts int not null default 0;

update public.direct_applications set prepare_requested_at = created_at where prepare_requested_at is null;

-- failure_reason holds a code the review screen explains, never model or resume text.
alter table public.direct_applications
  add constraint direct_applications_failure_reason_check check (
    failure_reason is null
    or failure_reason in ('resume_not_structured', 'ai_failed', 'ai_disabled', 'internal', 'timeout')
  );

-- 2. create_direct_application (0011) also starts the bookkeeping when it (re)starts a preparation.
create or replace function public.create_direct_application(p_user_id uuid, p_job_id uuid, p_resume_id uuid)
returns public.direct_applications language plpgsql
set search_path = public
as $$
declare v_job public.jobs; v_resume public.resumes; v_snapshot jsonb; v_row public.direct_applications;
begin
  select * into v_job from public.jobs where id = p_job_id and is_active;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.route <> 'direct_apply' then raise exception 'job_not_direct_apply'; end if;
  if not exists (select 1 from public.job_matches where user_id = p_user_id and job_id = p_job_id) then
    raise exception 'job_not_in_feed';
  end if;
  select * into v_resume from public.resumes where id = p_resume_id and user_id = p_user_id;
  if not found then raise exception 'resume_not_found'; end if;

  v_snapshot := jsonb_build_object(
    'resume_id', v_resume.id,
    'original_filename', v_resume.original_filename,
    'mime_type', v_resume.mime_type,
    'parsed_text', v_resume.parsed_text,
    'structured', v_resume.structured,
    'taken_at', now()
  );

  insert into public.direct_applications
    (user_id, job_id, resume_id, resume_snapshot, status, prepare_requested_at, prepare_attempts)
  values (p_user_id, p_job_id, p_resume_id, v_snapshot, 'preparing', now(), 0)
  on conflict (user_id, job_id) do update set
    status = case when direct_applications.status in ('failed', 'cancelled') then 'preparing'
                  else direct_applications.status end,
    resume_id = case when direct_applications.status in ('failed', 'cancelled') then excluded.resume_id
                     else direct_applications.resume_id end,
    resume_snapshot = case when direct_applications.status in ('failed', 'cancelled') then excluded.resume_snapshot
                           else direct_applications.resume_snapshot end,
    failure_reason = case when direct_applications.status in ('failed', 'cancelled') then null
                          else direct_applications.failure_reason end,
    processing_started_at = case when direct_applications.status in ('failed', 'cancelled') then null
                                 else direct_applications.processing_started_at end,
    docs_approved_at = case when direct_applications.status in ('failed', 'cancelled') then null
                            else direct_applications.docs_approved_at end,
    prepare_requested_at = case when direct_applications.status in ('failed', 'cancelled') then now()
                                else direct_applications.prepare_requested_at end,
    prepare_attempts = case when direct_applications.status in ('failed', 'cancelled') then 0
                            else direct_applications.prepare_attempts end
  returning * into v_row;
  return v_row;
end;
$$;

-- 3. Give one use back (never below zero). Used when a preparation fails, and by the server when creating
--    the row fails after the use was counted.
create function public.refund_usage(p_user_id uuid, p_metric text, p_period_start date)
returns void language sql set search_path = public as $$
  update public.usage_counters
     set count = greatest(count - 1, 0)
   where user_id = p_user_id and metric = p_metric and period_start = p_period_start;
$$;

-- 4. Fail a preparation: status failed with a reason code, use refunded, user notified. Only from
--    'preparing', so a cancelled or finished row is left alone. Returns whether it changed the row.
create function public.fail_application_preparation(p_id uuid, p_reason text)
returns boolean language plpgsql set search_path = public as $$
declare v_row public.direct_applications;
begin
  update public.direct_applications
     set status = 'failed', failure_reason = p_reason, processing_started_at = null
   where id = p_id and status = 'preparing'
  returning * into v_row;
  if not found then return false; end if;

  perform public.refund_usage(
    v_row.user_id, 'tailored_applications',
    (date_trunc('month', coalesce(v_row.prepare_requested_at, v_row.created_at) at time zone 'utc'))::date
  );
  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'application_failed', 'We could not prepare your application',
          'Nothing was counted against your plan. You can try again.', '/applications/' || v_row.id);
  return true;
end;
$$;

-- 5. Claim rows to prepare: 'preparing' and not being worked on, or stuck longer than p_stuck_minutes.
--    A row claimed p_max_attempts times that is stuck again is failed with 'timeout' instead.
--    Output columns are prefixed so they cannot clash with table columns inside the function.
create function public.claim_application_preparations(p_limit int, p_stuck_minutes int, p_max_attempts int)
returns table (
  application_id uuid,
  job_title text,
  company_name text,
  job_description text,
  resume_snapshot jsonb
) language plpgsql set search_path = public as $$
declare r record;
begin
  for r in
    select d.id from public.direct_applications d
     where d.status = 'preparing'
       and d.processing_started_at < now() - make_interval(mins => p_stuck_minutes)
       and d.prepare_attempts >= p_max_attempts
     for update skip locked
  loop
    perform public.fail_application_preparation(r.id, 'timeout');
  end loop;

  return query
  with picked as (
    select d.id from public.direct_applications d
     where d.status = 'preparing'
       and d.prepare_attempts < p_max_attempts
       and (d.processing_started_at is null
            or d.processing_started_at < now() - make_interval(mins => p_stuck_minutes))
     order by coalesce(d.prepare_requested_at, d.created_at)
     for update skip locked
     limit greatest(p_limit, 0)
  ), claimed as (
    update public.direct_applications d
       set processing_started_at = now(), prepare_attempts = d.prepare_attempts + 1
      from picked
     where d.id = picked.id
    returning d.id, d.job_id, d.resume_snapshot
  )
  select c.id, j.title, j.company_name, j.description, c.resume_snapshot
    from claimed c join public.jobs j on j.id = c.job_id;
end;
$$;

-- 6. Save a finished preparation and notify. Only from 'preparing' (a row cancelled meanwhile stays
--    cancelled). Returns whether it changed the row.
create function public.complete_application_preparation(
  p_id uuid,
  p_tailored_resume jsonb,
  p_cover_letter text,
  p_ai_flags jsonb
) returns boolean language plpgsql set search_path = public as $$
declare v_row public.direct_applications; v_job public.jobs;
begin
  if jsonb_typeof(p_tailored_resume) is distinct from 'object'
     or jsonb_typeof(p_ai_flags) is distinct from 'object'
     or coalesce(btrim(p_cover_letter), '') = '' then
    raise exception 'invalid_preparation' using errcode = '22023';
  end if;

  update public.direct_applications
     set status = 'ready_for_review',
         tailored_resume = p_tailored_resume,
         cover_letter = p_cover_letter,
         ai_flags = p_ai_flags,
         failure_reason = null,
         processing_started_at = null
   where id = p_id and status = 'preparing'
  returning * into v_row;
  if not found then return false; end if;

  select * into v_job from public.jobs where id = v_row.job_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'application_ready', 'Your application is ready to review',
          'Your tailored resume and cover letter for ' || coalesce(v_job.title, 'the job') || ' at '
            || coalesce(v_job.company_name, 'the company') || ' are ready.',
          '/applications/' || v_row.id);
  return true;
end;
$$;

-- 7. Service role only, stated explicitly as in 0016.
revoke all on function public.refund_usage(uuid, text, date) from public, anon, authenticated;
revoke all on function public.fail_application_preparation(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_application_preparations(int, int, int) from public, anon, authenticated;
revoke all on function public.complete_application_preparation(uuid, jsonb, text, jsonb) from public, anon, authenticated;
revoke all on function public.create_direct_application(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.refund_usage(uuid, text, date) to service_role;
grant execute on function public.fail_application_preparation(uuid, text) to service_role;
grant execute on function public.claim_application_preparations(int, int, int) to service_role;
grant execute on function public.complete_application_preparation(uuid, jsonb, text, jsonb) to service_role;
grant execute on function public.create_direct_application(uuid, uuid, uuid) to service_role;
