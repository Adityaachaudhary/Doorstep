-- 0034: visa sponsorship records (task T43, D-070).
--
-- Public records of employers that sponsored work visas: the US Department of Labor's H-1B (LCA) disclosure
-- data, or USCIS's H-1B Employer Data Hub, and the UK register of licensed sponsors. The founder imports them
-- each quarter with worker/src/import-sponsors.mts; names are matched to companies here, in one place, by a
-- normalized key. A match means the company appears in those records, never that a job offers sponsorship.

-- 1. The name key: lowercase, "&" as "and", punctuation and a leading "the" dropped, and legal or country
--    suffixes (Inc, LLC, Ltd, Pvt, UK, India ...) removed from the end. Immutable, so it can be indexed.
create or replace function public.employer_name_key(p_name text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(
           regexp_replace(
             btrim(regexp_replace(replace(lower(coalesce(p_name, '')), '&', ' and '), '[^a-z0-9]+', ' ', 'g')),
             '^the ', ''),
           '( (inc|incorporated|llc|l l c|ltd|limited|pvt|private|corp|corporation|co|company|plc|llp|lp|gmbh|ag|sa|bv|pte|pty|uk|usa|us|india))+$',
           '')), '')
$$;

-- 2. The records. Service role only: users see the result through companies.sponsored_in.
create table if not exists public.sponsor_employers (
  country text not null check (country in ('US', 'GB')),
  name_key text not null check (length(name_key) between 2 and 200),
  display_name text not null check (length(display_name) between 1 and 300),
  source text not null check (source in ('us_dol_lca', 'us_uscis_hub', 'uk_register')),
  filings int not null default 0 check (filings >= 0),
  last_seen date not null,
  import_id uuid not null,
  updated_at timestamptz not null default now(),
  primary key (country, name_key)
);
alter table public.sponsor_employers enable row level security;
revoke all on public.sponsor_employers from anon, authenticated;
grant all on public.sponsor_employers to service_role;

-- 3. Which countries a company has sponsored in. Kept up to date by a trigger and after each import.
alter table public.companies add column if not exists sponsored_in text[] not null default '{}';
create index if not exists companies_name_key_idx on public.companies (public.employer_name_key(name));

create or replace function public.sponsor_countries(p_name text) returns text[]
language sql stable set search_path = public as $$
  select coalesce(array_agg(s.country order by s.country), '{}')
    from public.sponsor_employers s
   where s.name_key = public.employer_name_key(p_name)
     and s.last_seen >= current_date - interval '3 years'
$$;

create or replace function public.companies_set_sponsored_in() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.sponsored_in := public.sponsor_countries(new.name);
  return new;
end;
$$;
drop trigger if exists companies_sponsored_in on public.companies;
create trigger companies_sponsored_in before insert or update of name on public.companies
  for each row execute function public.companies_set_sponsored_in();

-- A job counts when its company sponsored in the job's country, or in any country when the job has none.
create or replace function public.has_sponsored_for(p_sponsored_in text[], p_country text) returns boolean
language sql immutable parallel safe as $$
  select coalesce(cardinality(p_sponsored_in), 0) > 0
     and (p_country is null or upper(p_country) = any (p_sponsored_in))
$$;

-- 4. Import: rows [{name, filings, last_seen}] for one country and source. Rows of one run (import_id) add up;
--    a later run replaces the counts. Names whose key is too short are skipped.
create or replace function public.import_sponsor_employers(p_country text, p_source text, p_import_id uuid,
                                                           p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_saved int;
  v_total int := jsonb_array_length(coalesce(p_rows, '[]'::jsonb));
begin
  if p_country not in ('US', 'GB') or p_source not in ('us_dol_lca', 'us_uscis_hub', 'uk_register')
     or (p_country = 'GB') <> (p_source = 'uk_register') then
    raise exception 'bad_sponsor_source' using errcode = '22023';
  end if;
  if v_total > 5000 then
    raise exception 'too_many_rows' using errcode = '22023';
  end if;
  with r as (
    select public.employer_name_key(x->>'name') as name_key,
           left(btrim(x->>'name'), 300) as display_name,
           greatest(coalesce((x->>'filings')::int, 1), 0) as filings,
           least(coalesce((x->>'last_seen')::date, current_date), current_date) as last_seen
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
     where coalesce(btrim(x->>'name'), '') <> ''
  ), grouped as (
    select name_key, min(display_name) as display_name, sum(filings)::int as filings, max(last_seen) as last_seen
      from r where length(name_key) between 2 and 200
     group by name_key
  )
  insert into public.sponsor_employers as s (country, name_key, display_name, source, filings, last_seen, import_id)
  select p_country, g.name_key, g.display_name, p_source, g.filings, g.last_seen, p_import_id from grouped g
  on conflict (country, name_key) do update
     set display_name = excluded.display_name,
         source = excluded.source,
         filings = case when s.import_id = excluded.import_id then s.filings + excluded.filings
                        else excluded.filings end,
         last_seen = greatest(s.last_seen, excluded.last_seen),
         import_id = excluded.import_id,
         updated_at = now();
  get diagnostics v_saved = row_count;
  return jsonb_build_object('rows', v_total, 'saved', v_saved);
end;
$$;

-- 5. After the last batch: the UK register is a full current list, so UK employers missing from this run are
--    removed (their licence ended). US records age out after 3 years by last_seen. Then every company's
--    sponsored_in is brought up to date.
create or replace function public.finish_sponsor_import(p_country text, p_import_id uuid, p_drop_missing boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_removed int := 0;
  v_changed int;
begin
  if p_country not in ('US', 'GB') then
    raise exception 'bad_sponsor_source' using errcode = '22023';
  end if;
  if p_drop_missing then
    if not exists (select 1 from public.sponsor_employers where country = p_country and import_id = p_import_id) then
      raise exception 'empty_import' using errcode = '22023';
    end if;
    delete from public.sponsor_employers where country = p_country and import_id <> p_import_id;
    get diagnostics v_removed = row_count;
  end if;
  update public.companies c set sponsored_in = public.sponsor_countries(c.name)
   where c.sponsored_in is distinct from public.sponsor_countries(c.name);
  get diagnostics v_changed = row_count;
  return jsonb_build_object('removed', v_removed, 'companies_changed', v_changed);
end;
$$;

-- 6. Structured work authorization: the countries where the user needs a visa sponsor. Optional.
alter table public.candidate_profiles add column if not exists needs_sponsorship text[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'candidate_needs_sponsorship_valid') then
    alter table public.candidate_profiles add constraint candidate_needs_sponsorship_valid
      check (needs_sponsorship <@ array['US', 'GB']::text[]);
  end if;
end;
$$;
grant update (needs_sponsorship) on public.candidate_profiles to authenticated;

-- 7. The jobs feed (0017) gains the "Has sponsored before" filter (sponsor=true; limited to the user's
--    needs_sponsorship countries when set) and a sponsored flag on every item.
create or replace function public.job_feed(p_filters jsonb default '{}'::jsonb, p_after jsonb default null,
                                p_limit int default 25)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_q tsquery;
  v_category text := f->>'category';
  v_status text := coalesce(f->>'status', 'active');
  v_newest boolean := coalesce(f->>'sort' = 'newest', false);
  v_locations text[];
  v_work_modes text[];
  v_job_types text[];
  v_experience text[];
  v_since timestamptz;
  v_company text := nullif(trim(f->>'company'), '');
  v_sponsor boolean := coalesce((f->>'sponsor')::boolean, false);
  v_needs text[];
  v_limit int := least(greatest(coalesce(p_limit, 25), 1), 100);
  a_score numeric;
  a_posted timestamptz;
  a_id uuid;
  v_items jsonb;
  v_next jsonb;
  v_counts jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb, 'next', null, 'counts', null);
  end if;

  if nullif(trim(f->>'q'), '') is not null then
    v_q := websearch_to_tsquery('english', left(f->>'q', 200));
    if numnode(v_q) = 0 then v_q := null; end if; -- only stop words: no text filter
  end if;
  select array_agg(x) into v_locations from jsonb_array_elements_text(f->'locations') x where trim(x) <> '';
  select array_agg(x) into v_work_modes from jsonb_array_elements_text(f->'work_modes') x;
  select array_agg(x) into v_job_types from jsonb_array_elements_text(f->'job_types') x;
  select array_agg(x) into v_experience from jsonb_array_elements_text(f->'experience') x;
  if v_sponsor then
    select nullif(cp.needs_sponsorship, '{}') into v_needs from public.candidate_profiles cp where cp.user_id = v_uid;
  end if;
  if (f->>'posted_days') ~ '^[0-9]{1,3}$' then
    v_since := now() - make_interval(days => (f->>'posted_days')::int);
  end if;
  if p_after is not null then
    a_score := (p_after->>'score')::numeric;
    a_posted := (p_after->>'posted_at')::timestamptz;
    a_id := (p_after->>'job_id')::uuid;
  end if;

  with base as (
    -- Every filter except the category: the tabs count within this set.
    select jm.job_id, jm.score, jm.state, j.title, j.company_name, j.location, j.work_mode, j.job_type,
           j.experience_level, j.route, j.posted_at, j.source,
           public.has_sponsored_for(c.sponsored_in, j.country) as sponsored
      from public.job_matches jm
      join public.jobs j on j.id = jm.job_id
      left join public.companies c on c.id = j.company_id
     where jm.user_id = v_uid
       and j.is_active
       and case v_status
             when 'new' then jm.state = 'new'
             when 'saved' then jm.state = 'saved'
             when 'hidden' then jm.state = 'hidden'
             when 'acted' then exists (select 1 from public.outreach_messages om
                                        where om.job_id = j.id and om.user_id = v_uid)
                            or exists (select 1 from public.direct_applications da
                                        where da.job_id = j.id and da.user_id = v_uid)
             else jm.state <> 'hidden'
           end
       and (v_q is null or j.search_vector @@ v_q)
       and (v_locations is null or exists (
              select 1 from unnest(v_locations) l
               where j.location ilike '%' || public.escape_like(trim(l)) || '%'
                  or j.country ilike public.escape_like(trim(l))))
       and (v_work_modes is null or j.work_mode::text = any (v_work_modes))
       and (v_job_types is null or j.job_type::text = any (v_job_types))
       and (v_experience is null or j.experience_level::text = any (v_experience))
       and (v_since is null or j.posted_at >= v_since)
       and (v_company is null or j.company_name ilike '%' || public.escape_like(left(v_company, 80)) || '%')
       and (not v_sponsor or (public.has_sponsored_for(c.sponsored_in, j.country)
            and (v_needs is null or coalesce(j.country = any (v_needs), c.sponsored_in && v_needs))))
  ), page as (
    select b.* from base b
     where (v_category is null or v_category not in ('outreach', 'direct_apply', 'pending')
            or b.route::text = v_category)
       and (p_after is null
            or (not v_newest and (b.score < a_score or (b.score = a_score and (
                  (a_posted is not null and (b.posted_at < a_posted or b.posted_at is null
                                             or (b.posted_at = a_posted and b.job_id < a_id)))
                  or (a_posted is null and b.posted_at is null and b.job_id < a_id)))))
            or (v_newest and (
                  (a_posted is not null and (b.posted_at < a_posted or b.posted_at is null
                                             or (b.posted_at = a_posted and b.job_id < a_id)))
                  or (a_posted is null and b.posted_at is null and b.job_id < a_id))))
     order by case when v_newest then null else b.score end desc nulls last,
              b.posted_at desc nulls last, b.job_id desc
     limit v_limit + 1
  ), numbered as (
    select page.*, row_number() over (
             order by case when v_newest then null else page.score end desc nulls last,
                      page.posted_at desc nulls last, page.job_id desc) as n
      from page
  )
  select
    (select coalesce(jsonb_agg(to_jsonb(x) - 'n' order by x.n), '[]'::jsonb) from numbered x where x.n <= v_limit),
    (select jsonb_build_object('score', x.score::text, 'posted_at', x.posted_at, 'job_id', x.job_id)
       from numbered x
      where x.n = v_limit and exists (select 1 from numbered y where y.n > v_limit)),
    case when p_after is null then (
      select jsonb_build_object(
               'all', count(*),
               'outreach', count(*) filter (where route = 'outreach'),
               'direct_apply', count(*) filter (where route = 'direct_apply'),
               'pending', count(*) filter (where route = 'pending'))
        from base) end
  into v_items, v_next, v_counts;

  return jsonb_build_object('items', v_items, 'next', v_next, 'counts', v_counts);
end;
$$;

revoke all on function public.employer_name_key(text) from public, anon;
grant execute on function public.employer_name_key(text) to authenticated, service_role;
revoke all on function public.has_sponsored_for(text[], text) from public, anon;
grant execute on function public.has_sponsored_for(text[], text) to authenticated, service_role;
revoke all on function public.sponsor_countries(text) from public, anon, authenticated;
grant execute on function public.sponsor_countries(text) to service_role;
revoke all on function public.companies_set_sponsored_in() from public, anon, authenticated;
revoke all on function public.import_sponsor_employers(text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.finish_sponsor_import(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.import_sponsor_employers(text, text, uuid, jsonb) to service_role;
grant execute on function public.finish_sponsor_import(text, uuid, boolean) to service_role;
revoke all on function public.job_feed(jsonb, jsonb, int) from public, anon;
grant execute on function public.job_feed(jsonb, jsonb, int) to authenticated;
