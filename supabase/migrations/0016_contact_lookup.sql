-- Part 16: contact lookup and categorization (task T15, Architecture.md 5.5, appflow.md 6, PRD.md 7.3).
-- The lookup-contacts Edge Function claims companies of matched jobs (global daily cap), asks the EmailFinder
-- for contacts, stores them and sets jobs.route: 'outreach' when the company has at least one valid contact,
-- 'direct_apply' otherwise. All functions are service role only.

-- Global daily count of provider lookups (cost control, CONTACTS.lookupsPerDay). One row per UTC day.
create table public.contact_lookup_usage (
  day date primary key,
  count int not null default 0 check (count >= 0)
);
alter table public.contact_lookup_usage enable row level security;
revoke all on public.contact_lookup_usage from anon, authenticated;

-- Claims up to p_batch companies to look up, never more than is left of today's p_daily_cap, and counts
-- them in the same transaction. Companies qualify when their lookup is pending (new or refreshed after the
-- TTL) or failed more than p_retry_minutes ago, they have a domain, nobody holds them, and at least one
-- active job of theirs is in some user's feed. Companies matched first are looked up first. role_hints are
-- up to 5 titles of the company's matched jobs, for providers that rank contacts by role.
create function public.claim_contact_lookups(p_batch int, p_daily_cap int, p_retry_minutes int)
returns table (id uuid, name text, domain text, role_hints text[])
language plpgsql set search_path = public as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_used int;
  v_take int;
  v_ids uuid[];
begin
  insert into public.contact_lookup_usage (day) values (v_day) on conflict (day) do nothing;
  select u.count into v_used from public.contact_lookup_usage u where u.day = v_day for update;
  v_take := least(greatest(p_batch, 0), greatest(p_daily_cap - v_used, 0));
  if v_take = 0 then return; end if;

  with picked as (
    select co.id
      from public.companies co
     where co.domain is not null
       and co.contact_lookup_claimed_at is null
       and (co.contact_lookup_status = 'pending'
            or (co.contact_lookup_status = 'error'
                and co.contact_looked_up_at < now() - make_interval(mins => p_retry_minutes)))
       and exists (
         select 1 from public.jobs j join public.job_matches jm on jm.job_id = j.id
          where j.company_id = co.id and j.is_active)
     order by (select min(jm.matched_at) from public.jobs j join public.job_matches jm on jm.job_id = j.id
                where j.company_id = co.id), co.created_at
     for update of co skip locked
     limit v_take
  ), claimed as (
    update public.companies c set contact_lookup_claimed_at = now()
      from picked where c.id = picked.id
    returning c.id
  )
  select array_agg(claimed.id) into v_ids from claimed;

  if v_ids is null then return; end if;
  update public.contact_lookup_usage u set count = u.count + cardinality(v_ids) where u.day = v_day;

  return query
    select c.id, c.name, c.domain,
           coalesce((select array_agg(t.title) from (
                      select distinct j.title from public.jobs j
                        join public.job_matches jm on jm.job_id = j.id
                       where j.company_id = c.id and j.is_active
                       order by j.title limit 5) t), '{}')
      from public.companies c
     where c.id = any (v_ids);
end;
$$;

-- Stores one lookup's contacts and finishes the lookup. p_contacts: [{email, email_status, full_name, title,
-- source}], already cleaned by lib/contacts. Emails on the global suppression list are never stored. A
-- contact the provider no longer returns is kept (an outreach message may point to it) but set to
-- 'unknown', so it no longer counts. The company becomes 'found' when it has a valid contact, else
-- 'not_found', and the route of all its active jobs is set. Returns {stored, valid, status}.
create function public.save_company_lookup(p_company_id uuid, p_contacts jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_stored int;
  v_valid int;
  v_status public.contact_lookup_status;
begin
  if jsonb_typeof(coalesce(p_contacts, '[]'::jsonb)) <> 'array' then
    raise exception 'p_contacts must be an array' using errcode = '22023';
  end if;

  with input as (
    select distinct on (lower(trim(c->>'email')))
           lower(trim(c->>'email')) as email,
           (c->>'email_status')::public.email_status as email_status,
           left(nullif(trim(c->>'full_name'), ''), 200) as full_name,
           left(nullif(trim(c->>'title'), ''), 200) as title,
           left(coalesce(nullif(trim(c->>'source'), ''), 'unknown'), 64) as source
      from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) c
     where position('@' in coalesce(c->>'email', '')) > 1
       and lower(trim(c->>'email')) not in (select s.email from public.suppression_list s)
  ), upserted as (
    insert into public.contacts (company_id, email, email_status, full_name, title, source, found_at)
    select p_company_id, i.email, i.email_status, i.full_name, i.title, i.source, now() from input i
    on conflict (company_id, email) do update
      set email_status = excluded.email_status,
          full_name = coalesce(excluded.full_name, contacts.full_name),
          title = coalesce(excluded.title, contacts.title),
          source = excluded.source,
          found_at = now()
    returning email
  ), stale as (
    update public.contacts ct set email_status = 'unknown'
     where ct.company_id = p_company_id
       and ct.email not in (select email from input)
       and ct.email_status <> 'unknown'
    returning 1
  )
  -- Postgres runs every data-modifying CTE (stale too) whether or not it is read.
  select count(*) into v_stored from upserted;

  select count(*) into v_valid from public.contacts
   where company_id = p_company_id and email_status = 'valid';
  v_status := case when v_valid > 0 then 'found' else 'not_found' end;

  perform public.finalize_company_lookup(p_company_id, v_status);
  return jsonb_build_object('stored', v_stored, 'valid', v_valid, 'status', v_status);
end;
$$;

-- Sets the route of pending jobs whose answer is already known, without a lookup: jobs of a company whose
-- lookup is finished (for example a job added after the lookup) follow its contacts, and jobs with no
-- company domain go to Apply directly at once (no contact can be looked up without a domain).
create function public.apply_known_routes()
returns int language plpgsql set search_path = public as $$
declare
  v_count int;
  v_extra int;
begin
  update public.jobs j
     set route = case when exists (
                   select 1 from public.contacts ct
                    where ct.company_id = j.company_id and ct.email_status = 'valid')
                 then 'outreach'::public.job_route else 'direct_apply'::public.job_route end,
         route_updated_at = now()
    from public.companies co
   where j.route = 'pending' and j.is_active
     and co.id = j.company_id
     and co.contact_lookup_status in ('found', 'not_found');
  get diagnostics v_count = row_count;

  update public.jobs set route = 'direct_apply', route_updated_at = now()
   where route = 'pending' and is_active and company_id is null;
  get diagnostics v_extra = row_count;
  return v_count + v_extra;
end;
$$;

-- The pending timeout counts from when the job first entered a user's feed (its oldest match), not from
-- fetched_at, which the global sync refreshes on every sweep. Replaces the 0008 version.
create or replace function public.expire_pending_routes(p_max_hours int)
returns int language plpgsql set search_path = public as $$
declare v_count int;
begin
  update public.jobs j set route = 'direct_apply', route_updated_at = now()
   where j.route = 'pending'
     and exists (
       select 1 from public.job_matches jm
        where jm.job_id = j.id and jm.matched_at < now() - make_interval(hours => p_max_hours));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_contact_lookups(int, int, int) from public, anon, authenticated;
revoke all on function public.save_company_lookup(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.apply_known_routes() from public, anon, authenticated;
revoke all on function public.expire_pending_routes(int) from public, anon, authenticated;

grant execute on function public.claim_contact_lookups(int, int, int) to service_role;
grant execute on function public.save_company_lookup(uuid, jsonb) to service_role;
grant execute on function public.apply_known_routes() to service_role;
grant execute on function public.expire_pending_routes(int) to service_role;
