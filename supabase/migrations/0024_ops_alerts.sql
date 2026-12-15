-- Part 24: alerts for failed background work and missing foreign-key indexes (task T32, D-054, Architecture.md 13).
-- The ops-alerts Edge Function calls ops_alert_summary() every 15 minutes and posts the counts to the founder's
-- webhook, then calls ops_alert_mark_checked() so each failure is reported once. Everything here is service
-- role only. Summaries hold job names, reason codes and counts: no ids, names, addresses or text.

-- 1. When the last alert check finished. One row.
create table if not exists public.ops_alert_state (
  id boolean primary key default true check (id),
  last_checked_at timestamptz not null default now()
);
insert into public.ops_alert_state (id) values (true) on conflict (id) do nothing;
alter table public.ops_alert_state enable row level security;
revoke all on public.ops_alert_state from anon, authenticated;

-- 2. Partial indexes so each summary reads only failed rows.
create index if not exists job_search_runs_failed_idx on public.job_search_runs (finished_at) where status = 'failed';
create index if not exists job_sync_runs_finished_idx on public.job_sync_runs (finished_at);
create index if not exists job_sync_runs_open_idx on public.job_sync_runs (started_at) where finished_at is null;
create index if not exists companies_lookup_error_idx on public.companies (contact_looked_up_at)
  where contact_lookup_status = 'error';
create index if not exists direct_applications_failed_idx on public.direct_applications (updated_at)
  where status = 'failed';
create index if not exists outreach_messages_failed_idx on public.outreach_messages (updated_at)
  where status = 'failed';

-- 3. Indexes for foreign keys the Supabase performance advisor found uncovered (T32 slow-query review).
--    Without them, deleting a job, resume or sync run scans the referencing table.
create index if not exists ats_checks_job_id_idx on public.ats_checks (job_id);
create index if not exists ats_checks_resume_id_idx on public.ats_checks (resume_id);
create index if not exists direct_applications_job_id_idx on public.direct_applications (job_id);
create index if not exists direct_applications_resume_id_idx on public.direct_applications (resume_id);
create index if not exists job_sync_state_run_id_idx on public.job_sync_state (run_id);
create index if not exists outreach_messages_parent_idx on public.outreach_messages (parent_message_id)
  where parent_message_id is not null;

-- 4. Failures since the last check, at most one day back, grouped by job and reason code.
--    Counted: sync runs that finished with errors or stayed open longer than p_sync_stuck_minutes (reported
--    once, when they cross the limit); failed search runs (stuck ones are failed as 'timeout' by the search);
--    contact lookups that ended in error; applications whose preparation failed; emails that failed for a
--    system reason (expected outcomes such as a blocked recipient or a plan limit are left out); and, when
--    pg_net is installed, Cron calls to Edge Functions that answered with an error status or no response.
--    Returns {window_start, window_end, rows: [{kind, code, count}]}.
create or replace function public.ops_alert_summary(p_sync_stuck_minutes int default 360)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_end timestamptz := now();
  v_start timestamptz;
  v_stuck interval := make_interval(mins => greatest(p_sync_stuck_minutes, 30));
  v_rows jsonb;
  v_cron jsonb := '[]'::jsonb;
begin
  select greatest(s.last_checked_at, v_end - interval '1 day') into v_start from public.ops_alert_state s where s.id;
  v_start := coalesce(v_start, v_end - interval '1 hour');

  with failures(kind, code) as (
    select 'sync-jobs', r.source
      from public.job_sync_runs r
     where r.finished_at > v_start and r.finished_at <= v_end
       and (r.errors > 0 or r.error_summary is not null)
    union all
    select 'sync-jobs', 'stuck'
      from public.job_sync_runs r
     where r.finished_at is null
       and r.started_at > v_start - v_stuck and r.started_at <= v_end - v_stuck
    union all
    select 'run-job-search', coalesce(r.error_code, 'unknown')
      from public.job_search_runs r
     where r.status = 'failed' and r.finished_at > v_start and r.finished_at <= v_end
    union all
    select 'lookup-contacts', 'error'
      from public.companies c
     where c.contact_lookup_status = 'error'
       and c.contact_looked_up_at > v_start and c.contact_looked_up_at <= v_end
    union all
    select 'prepare-application', coalesce(a.failure_reason, 'unknown')
      from public.direct_applications a
     where a.status = 'failed' and a.updated_at > v_start and a.updated_at <= v_end
    union all
    select 'send-outreach', coalesce(m.error_code, 'unknown')
      from public.outreach_messages m
     where m.status = 'failed' and m.updated_at > v_start and m.updated_at <= v_end
       and coalesce(m.error_code, 'unknown') not in
           ('recipient_blocked', 'gmail_not_connected', 'plan_no_sending', 'monthly_limit')
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'code', code, 'count', n) order by kind, code), '[]'::jsonb)
    into v_rows
    from (select kind, code, count(*)::int as n from failures group by kind, code) g;

  -- pg_net keeps the answers to Cron's calls for a few hours. Read them only where pg_net exists.
  if to_regclass('net._http_response') is not null then
    begin
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('kind', 'cron', 'code', code, 'count', n) order by code), '[]'::jsonb)
        from (select case when status_code is null then 'no_response' else 'http_' || status_code end as code,
                     count(*)::int as n
                from net._http_response
               where created > $1 and created <= $2
                 and (status_code is null or status_code >= 400)
               group by 1) g
    $q$ into v_cron using v_start, v_end;
    exception when insufficient_privilege then
      -- Without read access to pg_net's table, the other counts are still reported.
      v_cron := '[]'::jsonb;
    end;
  end if;

  return jsonb_build_object('window_start', v_start, 'window_end', v_end, 'rows', v_rows || v_cron);
end;
$$;

-- 5. Moves the window forward after the alert was delivered (never backwards, never past now).
create or replace function public.ops_alert_mark_checked(p_until timestamptz)
returns void language sql set search_path = public as $$
  update public.ops_alert_state
     set last_checked_at = greatest(last_checked_at, least(p_until, now()))
   where id;
$$;

revoke all on function public.ops_alert_summary(int) from public, anon, authenticated;
revoke all on function public.ops_alert_mark_checked(timestamptz) from public, anon, authenticated;
grant execute on function public.ops_alert_summary(int) to service_role;
grant execute on function public.ops_alert_mark_checked(timestamptz) to service_role;
