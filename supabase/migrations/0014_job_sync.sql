-- Part 14: global job sync (task T13, Architecture.md 5.3 and 9).
-- The sync-jobs Edge Function reads one page per crawl source per call and keeps its place here, so a
-- call stays inside the Edge Function CPU limit. A pass over all of a source's boards is a sweep, logged
-- as one job_sync_runs row. All objects are service role only (DATABASE.md section 5).

alter table public.job_sync_runs add column deactivated int not null default 0;
create index job_sync_runs_source_started_idx on public.job_sync_runs (source, started_at desc);
create index jobs_active_fetched_idx on public.jobs (fetched_at) where is_active;

create table public.job_sync_state (
  source text primary key,
  cursor text,
  run_id uuid references public.job_sync_runs (id) on delete set null,
  sweep_started_at timestamptz,
  last_sweep_started_at timestamptz,
  last_sweep_finished_at timestamptz,
  claimed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.job_sync_state enable row level security;
revoke all on public.job_sync_state from anon, authenticated;
-- No policies: only the service role (which bypasses RLS) reads or writes sync state.

-- Locks a source for one call. Starts a new sweep (and its run row) when none is running and the last
-- one started more than p_interval_minutes ago. Returns no row when the source is locked by another
-- call (lock older than p_lock_minutes is treated as dead) or the next sweep is not due.
create function public.claim_sync_source(p_source text, p_interval_minutes int, p_lock_minutes int)
returns setof public.job_sync_state language plpgsql set search_path = public as $$
declare
  v public.job_sync_state;
  v_run uuid;
begin
  insert into public.job_sync_state (source) values (p_source) on conflict (source) do nothing;

  select * into v from public.job_sync_state where source = p_source for update skip locked;
  if not found then return; end if;
  if v.claimed_at is not null and v.claimed_at > now() - make_interval(mins => p_lock_minutes) then
    return;
  end if;

  if v.run_id is null then
    if v.last_sweep_started_at is not null
       and v.last_sweep_started_at > now() - make_interval(mins => p_interval_minutes) then
      return;
    end if;
    insert into public.job_sync_runs (source) values (p_source) returning id into v_run;
    update public.job_sync_state
       set run_id = v_run, cursor = null, sweep_started_at = now(), last_sweep_started_at = now(),
           claimed_at = now(), updated_at = now()
     where source = p_source
    returning * into v;
  else
    update public.job_sync_state set claimed_at = now(), updated_at = now()
     where source = p_source
    returning * into v;
  end if;
  return next v;
end;
$$;

-- Inserts or refreshes a batch of normalized jobs (already deduplicated within the batch).
-- Match order: same (source, source_job_id), then same dedupe_hash. A row found only by dedupe_hash is
-- taken over when the new copy comes from a better kind of source (employer board over aggregator) or the
-- same source; otherwise the existing better copy is kept and the new one counted as skipped.
-- Every refreshed row gets fetched_at = now() and is_active = true; route and matches are never touched.
-- Companies are linked by domain only (contact lookup needs a domain); jobs without one stay unlinked.
create function public.upsert_jobs(p_jobs jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  j jsonb;
  v_existing public.jobs;
  v_found boolean;
  v_company uuid;
  v_domain text;
  v_inserted int := 0;
  v_updated int := 0;
  v_skipped int := 0;
begin
  if jsonb_typeof(p_jobs) <> 'array' then
    raise exception 'p_jobs must be an array' using errcode = '22023';
  end if;

  for j in select value from jsonb_array_elements(p_jobs) loop
    begin
      v_company := null;
      v_domain := lower(nullif(trim(j->>'company_domain'), ''));
      if v_domain is not null then
        select id into v_company from public.companies where domain = v_domain;
        if v_company is null then
          insert into public.companies (name, domain) values (j->>'company_name', v_domain)
          on conflict (domain) do nothing
          returning id into v_company;
          if v_company is null then
            select id into v_company from public.companies where domain = v_domain;
          end if;
        end if;
      end if;

      select * into v_existing from public.jobs
       where source = j->>'source' and source_job_id = j->>'source_job_id';
      v_found := found;
      if not v_found then
        select * into v_existing from public.jobs where dedupe_hash = j->>'dedupe_hash';
        v_found := found;
        if v_found and v_existing.source <> j->>'source'
           and (case v_existing.source_kind when 'ats_public' then 0 when 'api' then 1 else 2 end)
               <= (case j->>'source_kind' when 'ats_public' then 0 when 'api' then 1 else 2 end) then
          v_skipped := v_skipped + 1;
          continue;
        end if;
      end if;

      if v_found then
        update public.jobs set
          source = j->>'source',
          source_kind = (j->>'source_kind')::public.source_kind,
          source_job_id = j->>'source_job_id',
          company_id = coalesce(v_company, company_id),
          company_name = j->>'company_name',
          title = j->>'title',
          location = j->>'location',
          country = j->>'country',
          work_mode = (j->>'work_mode')::public.work_mode,
          job_type = (j->>'job_type')::public.job_type,
          experience_level = (j->>'experience_level')::public.experience_level,
          description = coalesce(j->>'description', ''),
          apply_url = j->>'apply_url',
          posted_at = coalesce((j->>'posted_at')::timestamptz, posted_at),
          dedupe_hash = j->>'dedupe_hash',
          raw = j->'raw',
          fetched_at = now(),
          is_active = true
        where id = v_existing.id;
        v_updated := v_updated + 1;
      else
        insert into public.jobs (
          source, source_kind, source_job_id, company_id, company_name, title, location, country,
          work_mode, job_type, experience_level, description, apply_url, posted_at, dedupe_hash, raw
        ) values (
          j->>'source', (j->>'source_kind')::public.source_kind, j->>'source_job_id', v_company,
          j->>'company_name', j->>'title', j->>'location', j->>'country',
          (j->>'work_mode')::public.work_mode, (j->>'job_type')::public.job_type,
          (j->>'experience_level')::public.experience_level, coalesce(j->>'description', ''),
          j->>'apply_url', (j->>'posted_at')::timestamptz, j->>'dedupe_hash', j->'raw'
        );
        v_inserted := v_inserted + 1;
      end if;
    exception
      -- One bad row (a hash taken by another posting, a value outside an enum, a missing field) is
      -- skipped; the rest of the batch is still saved.
      when unique_violation or not_null_violation or check_violation or invalid_text_representation
        or invalid_datetime_format or datetime_field_overflow then
        v_skipped := v_skipped + 1;
    end;
  end loop;

  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped);
end;
$$;

-- Records one page of a sweep: adds its counts to the run row, retires jobs of a fully read board that
-- this sweep did not see, moves the cursor and releases the lock. p_done closes the sweep.
-- Returns how many jobs were marked inactive.
create function public.record_sync_page(
  p_source text, p_cursor text, p_done boolean, p_fetched int, p_inserted int, p_updated int,
  p_errors int, p_error_summary text, p_completed_scope text
)
returns int language plpgsql set search_path = public as $$
declare
  v public.job_sync_state;
  v_deactivated int := 0;
begin
  select * into v from public.job_sync_state where source = p_source for update;
  if not found or v.run_id is null then return 0; end if;

  if p_completed_scope is not null and v.sweep_started_at is not null then
    update public.jobs set is_active = false
     where source = p_source
       and is_active
       and raw->>'board' = p_completed_scope
       and fetched_at < v.sweep_started_at;
    get diagnostics v_deactivated = row_count;
  end if;

  update public.job_sync_runs set
    fetched = fetched + greatest(p_fetched, 0),
    inserted = inserted + greatest(p_inserted, 0),
    updated = updated + greatest(p_updated, 0),
    errors = errors + greatest(p_errors, 0),
    deactivated = deactivated + v_deactivated,
    error_summary = case
      when p_error_summary is null then error_summary
      else left(concat_ws('; ', error_summary, p_error_summary), 2000)
    end,
    finished_at = case when p_done then now() else finished_at end
  where id = v.run_id;

  if p_done then
    update public.job_sync_state
       set run_id = null, cursor = null, sweep_started_at = null, last_sweep_finished_at = now(),
           claimed_at = null, updated_at = now()
     where source = p_source;
  else
    update public.job_sync_state
       set cursor = p_cursor, claimed_at = null, updated_at = now()
     where source = p_source;
  end if;
  return v_deactivated;
end;
$$;

-- Jobs that no source has returned for p_days are treated as expired.
create function public.expire_stale_jobs(p_days int)
returns int language plpgsql set search_path = public as $$
declare v_count int;
begin
  update public.jobs set is_active = false
   where is_active and fetched_at < now() - make_interval(days => greatest(p_days, 1));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_sync_source(text, int, int) from public, anon, authenticated;
revoke all on function public.upsert_jobs(jsonb) from public, anon, authenticated;
revoke all on function public.record_sync_page(text, text, boolean, int, int, int, int, text, text)
  from public, anon, authenticated;
revoke all on function public.expire_stale_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_sync_source(text, int, int) to service_role;
grant execute on function public.upsert_jobs(jsonb) to service_role;
grant execute on function public.record_sync_page(text, text, boolean, int, int, int, int, text, text)
  to service_role;
grant execute on function public.expire_stale_jobs(int) to service_role;
