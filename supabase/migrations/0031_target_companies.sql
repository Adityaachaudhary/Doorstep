-- Part 31: the user's own target companies (task T40, D-067).
-- Under Outreach the user pastes company names, domains or careers links. Each becomes a row here. A domain
-- also goes into the company registry queue (add_company_candidates, T35), so its public ATS board is found;
-- a careers link on a known ATS host is checked at once and saved as a board. Rows then show one status:
-- pending (still being checked), board_found (its jobs feed the user's matches), lead (the company has a
-- recent, dated signal from a feed, T37/T38: it is added to the user's leads) or none (no board, no recent
-- signal; checked again as the registry and feeds run). Limit: p_daily_limit new rows a day per user.
-- Safe to run twice.

create table if not exists public.user_target_companies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- What the user typed, trimmed (a name, a domain or a link).
  input text not null check (char_length(input) between 1 and 300),
  domain text check (domain is null or (domain = lower(domain)
                     and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')),
  name text check (name is null or char_length(name) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'board_found', 'lead', 'none')),
  board_id uuid references public.company_boards (id) on delete set null,
  lead_id uuid references public.company_leads (id) on delete set null,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  check (domain is not null or name is not null)
);
create unique index if not exists user_target_companies_unique_idx
  on public.user_target_companies (user_id, coalesce(domain, 'name:' || lower(name)));
create index if not exists user_target_companies_user_created_idx on public.user_target_companies (user_id, created_at desc);
create index if not exists user_target_companies_open_idx on public.user_target_companies (status) where status in ('pending', 'none');
create index if not exists user_target_companies_board_idx on public.user_target_companies (board_id);
create index if not exists user_target_companies_lead_idx on public.user_target_companies (lead_id);

alter table public.user_target_companies enable row level security;
revoke all on public.user_target_companies from anon, authenticated;
grant select, delete on public.user_target_companies to authenticated;
drop policy if exists user_target_companies_select_own on public.user_target_companies;
create policy user_target_companies_select_own on public.user_target_companies
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists user_target_companies_delete_own on public.user_target_companies;
create policy user_target_companies_delete_own on public.user_target_companies
  for delete to authenticated using (user_id = (select auth.uid()));
-- Rows are added only through add_target_companies (service role), which applies the daily limit.

-- Brings each row's status up to date: a board, else a recent lead (added to the user's leads), else none
-- once the registry has checked the domain (or there is no domain to check). p_user_id null: every user's
-- pending and none rows. Returns how many rows changed.
create or replace function public.resolve_target_companies(p_user_id uuid)
returns int language plpgsql set search_path = public as $$
declare v_changed int; v_queued int;
begin
  -- A name without a domain takes the domain of the one known company with exactly that name, and that
  -- domain is queued for a board check like a pasted one.
  with filled as (
    update public.user_target_companies t
       set domain = c.domain
      from (select lower(name) as lname, min(domain) as domain
              from public.companies where domain is not null group by lower(name) having count(*) = 1) c
     where t.domain is null and t.board_id is null and c.lname = lower(t.name)
       and (p_user_id is null or t.user_id = p_user_id)
       and not exists (select 1 from public.user_target_companies o
                        where o.user_id = t.user_id and o.domain = c.domain)
    returning t.domain, t.name
  )
  select public.add_company_candidates(coalesce(jsonb_agg(jsonb_build_object(
           'domain', f.domain, 'name', coalesce(f.name, f.domain), 'origin', 'user')), '[]'::jsonb))
    into v_queued
    from filled f;

  with picked as (
    select t.id, t.user_id, t.domain, t.status, t.board_id, t.lead_id,
           coalesce(t.board_id, (select b.id from public.company_boards b
                                  where b.domain = t.domain and b.status = 'active'
                                  order by b.job_count desc nulls last limit 1)) as new_board,
           (select l.id from public.company_leads l join public.companies co on co.id = l.company_id
             where co.domain = t.domain and l.is_active and l.signal_date >= current_date - 60) as new_lead,
           (select q.status from public.company_candidates q where q.domain = t.domain) as cand_status,
           (select q.attempts from public.company_candidates q where q.domain = t.domain) as cand_attempts
      from public.user_target_companies t
     where (p_user_id is null or t.user_id = p_user_id)
       and (p_user_id is not null or t.status in ('pending', 'none'))
  ), decided as (
    select p.*,
           case
             when p.new_board is not null then 'board_found'
             when p.new_lead is not null then 'lead'
             when p.domain is null then 'none'
             when p.cand_status in ('none', 'found') then 'none'
             when p.cand_status = 'error' and coalesce(p.cand_attempts, 0) >= 3 then 'none'
             when p.cand_status is null and not exists (select 1 from public.company_candidates q where q.domain = p.domain)
                  and public.is_platform_domain(p.domain) then 'none'
             else 'pending'
           end as new_status
      from picked p
  ), changed as (
    update public.user_target_companies t
       set status = d.new_status,
           board_id = d.new_board,
           lead_id = case when d.new_status = 'lead' then d.new_lead else t.lead_id end,
           checked_at = case when d.new_status <> 'pending' then now() else t.checked_at end
      from decided d
     where t.id = d.id
       and (t.status is distinct from d.new_status or t.board_id is distinct from d.new_board
            or (d.new_status = 'lead' and t.lead_id is distinct from d.new_lead))
    returning t.id
  )
  select count(*) into v_changed from changed;

  -- A target company with a recent lead is in the user's leads, even when the scorer would rank it low.
  insert into public.lead_matches (user_id, lead_id, score, reasons)
  select t.user_id, t.lead_id, 60, array['A company you added']
    from public.user_target_companies t
    join public.company_leads l on l.id = t.lead_id and l.is_active
   where t.status = 'lead' and (p_user_id is null or t.user_id = p_user_id)
  on conflict (user_id, lead_id) do nothing;

  return coalesce(v_changed, 0);
end;
$$;

-- Adds the user's pasted companies: a JSON array of {input, domain, name, board: {ats, token, company_name,
-- job_count}}. A board (a careers link the server already checked) is saved in the registry. A domain is
-- queued for board detection. At most p_daily_limit rows a day (UTC) per user; the rest are not added.
-- Returns {added, duplicates, over_limit, invalid, pending: [{id, domain, name}]}.
create or replace function public.add_target_companies(p_user_id uuid, p_rows jsonb, p_daily_limit int)
returns jsonb language plpgsql set search_path = public as $$
declare
  r jsonb;
  v_used int;
  v_added int := 0;
  v_dup int := 0;
  v_over int := 0;
  v_invalid int := 0;
  v_input text;
  v_domain text;
  v_name text;
  v_board uuid;
  v_id uuid;
  v_pending jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('target_companies:' || p_user_id::text, 0));
  select count(*) into v_used from public.user_target_companies
   where user_id = p_user_id and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';

  for r in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_input := left(btrim(coalesce(r->>'input', '')), 300);
    v_domain := nullif(lower(btrim(coalesce(r->>'domain', ''))), '');
    v_name := nullif(left(btrim(coalesce(r->>'name', '')), 200), '');
    v_board := null;
    if v_input = '' or (v_domain is null and v_name is null)
       or (v_domain is not null and (v_domain !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
                                     or public.is_platform_domain(v_domain))) then
      v_invalid := v_invalid + 1;
      continue;
    end if;
    if exists (select 1 from public.user_target_companies t
                where t.user_id = p_user_id
                  and coalesce(t.domain, 'name:' || lower(t.name)) = coalesce(v_domain, 'name:' || lower(v_name))) then
      v_dup := v_dup + 1;
      continue;
    end if;
    if v_used + v_added >= greatest(p_daily_limit, 0) then
      v_over := v_over + 1;
      continue;
    end if;

    if r ? 'board' and jsonb_typeof(r->'board') = 'object'
       and r->'board'->>'ats' in ('greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters')
       and coalesce(r->'board'->>'token', '') ~ '^[A-Za-z0-9._-]{1,100}$' then
      insert into public.company_boards (ats, token, company_name, domain, origin, job_count, last_checked_at)
      values (r->'board'->>'ats', r->'board'->>'token',
              left(coalesce(nullif(btrim(r->'board'->>'company_name'), ''), v_name, r->'board'->>'token'), 200),
              v_domain, 'detected', nullif(r->'board'->>'job_count', '')::int, now())
      on conflict (ats, token) do nothing;
      select b.id into v_board from public.company_boards b
       where b.ats = r->'board'->>'ats' and b.token = r->'board'->>'token';
    end if;

    insert into public.user_target_companies (user_id, input, domain, name, board_id, status, checked_at)
    values (p_user_id, v_input, v_domain, v_name, v_board,
            case when v_board is not null then 'board_found' else 'pending' end,
            case when v_board is not null then now() end)
    on conflict do nothing
    returning id into v_id;
    if v_id is null then
      v_dup := v_dup + 1;
      continue;
    end if;
    v_added := v_added + 1;
    if v_domain is not null and v_board is null then
      perform public.add_company_candidates(jsonb_build_array(jsonb_build_object(
        'domain', v_domain, 'name', coalesce(v_name, v_domain), 'origin', 'user')));
      v_pending := v_pending || jsonb_build_array(jsonb_build_object('id', v_id, 'domain', v_domain,
                                                                     'name', coalesce(v_name, v_domain)));
    end if;
    v_id := null;
  end loop;

  perform public.resolve_target_companies(p_user_id);
  return jsonb_build_object('added', v_added, 'duplicates', v_dup, 'over_limit', v_over, 'invalid', v_invalid,
                            'pending', v_pending);
end;
$$;

-- Jobs at the user's target companies (their domain, or the board they found), for the matcher (T40).
create or replace function public.target_company_jobs(p_user_id uuid, p_limit int, p_max_age_days int)
returns table (
  id uuid, title text, description text, location text, work_mode public.work_mode,
  job_type public.job_type, experience_level public.experience_level, posted_at timestamptz
)
language sql stable set search_path = public as $$
  with targets as (
    select t.domain, lower(b.company_name) as board_name
      from public.user_target_companies t
      left join public.company_boards b on b.id = t.board_id
     where t.user_id = p_user_id and t.status = 'board_found'
  )
  select j.id, j.title, left(j.description, 4000), j.location, j.work_mode, j.job_type,
         j.experience_level, j.posted_at
    from public.jobs j
    left join public.companies c on c.id = j.company_id
   where j.is_active
     and (j.posted_at is null or j.posted_at > now() - make_interval(days => p_max_age_days))
     and (c.domain in (select domain from targets where domain is not null)
          or lower(j.company_name) in (select board_name from targets where board_name is not null))
   order by j.posted_at desc nulls last
   limit greatest(least(p_limit, 500), 0);
$$;

-- save_lead_matches (0029) keeps leads from the user's own target companies too.
create or replace function public.save_lead_matches(p_user_id uuid, p_matches jsonb)
returns int language plpgsql set search_path = public as $$
declare v_created int; v_ids uuid[];
begin
  select coalesce(array_agg((m->>'lead_id')::uuid), '{}') into v_ids
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m;

  -- A lead the user already wrote to, or one of their own target companies, stays.
  delete from public.lead_matches lm
   where lm.user_id = p_user_id and lm.state = 'new' and not (lm.lead_id = any (v_ids))
     and not exists (select 1 from public.outreach_messages om
                      where om.user_id = p_user_id and om.lead_id = lm.lead_id)
     and not exists (select 1 from public.user_target_companies t
                      where t.user_id = p_user_id and t.lead_id = lm.lead_id);

  with input as (
    select (m->>'lead_id')::uuid as lead_id, least(greatest((m->>'score')::numeric, 0), 100) as score,
           coalesce(array(select left(r, 120) from jsonb_array_elements_text(coalesce(m->'reasons', '[]'::jsonb)) r
                           limit 5), '{}') as reasons
      from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m
  ), upserted as (
    insert into public.lead_matches (user_id, lead_id, score, reasons)
    select p_user_id, i.lead_id, i.score, i.reasons
      from input i join public.company_leads l on l.id = i.lead_id and l.is_active
    on conflict (user_id, lead_id) do update set score = excluded.score, reasons = excluded.reasons
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into v_created from upserted;
  return coalesce(v_created, 0);
end;
$$;

revoke all on function public.resolve_target_companies(uuid) from public, anon, authenticated;
revoke all on function public.add_target_companies(uuid, jsonb, int) from public, anon, authenticated;
revoke all on function public.target_company_jobs(uuid, int, int) from public, anon, authenticated;
revoke all on function public.save_lead_matches(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.resolve_target_companies(uuid) to service_role;
grant execute on function public.add_target_companies(uuid, jsonb, int) to service_role;
grant execute on function public.target_company_jobs(uuid, int, int) to service_role;
grant execute on function public.save_lead_matches(uuid, jsonb) to service_role;
grant select, insert, update, delete on public.user_target_companies to service_role;
