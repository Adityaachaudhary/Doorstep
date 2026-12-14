-- Part 17: the jobs feed query (task T16, appflow.md 7, PRD.md 7.4).
-- One call returns one page of the signed-in user's feed with keyset pagination, plus the tab counts on the
-- first page. Read-only and SECURITY INVOKER: it runs with the caller's rights, so RLS on job_matches, jobs,
-- outreach_messages and direct_applications applies, and it also filters on auth.uid() itself.
--
-- p_filters (all optional): q, category ('outreach' | 'direct_apply' | 'pending'), locations text[],
-- work_modes text[], job_types text[], experience text[], posted_days int, company, status ('active' =
-- everything except hidden | 'new' | 'saved' | 'hidden' | 'acted'), sort ('relevance' | 'newest').
-- p_after: the `next` cursor of the previous page ({score, posted_at, job_id}) or null for the first page.
-- Order: relevance = score desc, posted_at desc nulls last, job_id desc; newest = posted_at desc nulls
-- last, job_id desc. job_id breaks ties, so every row has one place and pages never repeat or skip.

-- Feed pages read job_matches by user and score; this index serves the relevance order and the keyset.
create index job_matches_user_score_idx on public.job_matches (user_id, score desc, job_id desc);

-- Escapes the LIKE wildcards in user text, so "50%" or "a_b" match literally.
create function public.escape_like(p_text text)
returns text language sql immutable set search_path = public as $$
  select replace(replace(replace(p_text, '\', '\\'), '%', '\%'), '_', '\_');
$$;

create function public.job_feed(p_filters jsonb default '{}'::jsonb, p_after jsonb default null,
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
           j.experience_level, j.route, j.posted_at, j.source
      from public.job_matches jm
      join public.jobs j on j.id = jm.job_id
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

revoke all on function public.job_feed(jsonb, jsonb, int) from public, anon;
grant execute on function public.job_feed(jsonb, jsonb, int) to authenticated;
revoke all on function public.escape_like(text) from public, anon;
grant execute on function public.escape_like(text) to authenticated, service_role;
