-- Part 25: company registry and automatic ATS detection (task T35, D-060).
-- company_boards holds every company job board the crawl sources read (it replaces the lists in
-- src/config/job-boards.ts, which seed it below). company_candidates is the queue of companies to check:
-- the refresh-company-boards Edge Function tries each candidate's likely board names on the public ATS
-- endpoints and records the board that answers. Candidates come from the YC directory and from employers
-- seen in aggregator jobs (Adzuna, Himalayas, Remote OK, Hacker News). All objects are service role only.

create table public.company_boards (
  id uuid primary key default gen_random_uuid(),
  ats text not null check (ats in ('greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'keka')),
  token text not null check (length(token) between 1 and 100),
  -- Keka only: the careers portal id.
  portal text check (portal is null or portal ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  -- Lever only: its EU instance.
  region text check (region is null or region in ('global', 'eu')),
  company_name text not null check (length(company_name) between 1 and 200),
  domain text check (domain is null or domain = lower(domain)),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  origin text not null default 'seed' check (origin in ('seed', 'detected', 'manual')),
  status text not null default 'active' check (status in ('active', 'paused')),
  failures int not null default 0,
  job_count int,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (ats, token)
);
create index company_boards_active_idx on public.company_boards (ats, token) where status = 'active';
create index company_boards_checked_idx on public.company_boards (last_checked_at nulls first);
create index company_boards_domain_idx on public.company_boards (domain);
alter table public.company_boards enable row level security;
revoke all on public.company_boards from anon, authenticated;

create table public.company_candidates (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  name text not null check (length(name) between 1 and 200),
  origin text not null check (length(origin) between 1 and 40),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  status text not null default 'pending' check (status in ('pending', 'checking', 'found', 'none', 'error')),
  attempts int not null default 0,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create index company_candidates_queue_idx on public.company_candidates (status, checked_at nulls first);
alter table public.company_candidates enable row level security;
revoke all on public.company_candidates from anon, authenticated;
-- No policies on either table: only the service role (which bypasses RLS) reads or writes them.

-- Seed: the boards that were hard-coded in src/config/job-boards.ts (checked 2026-12-09 and 2026-12-15).
insert into public.company_boards (ats, token, company_name, domain, portal) values
  ('greenhouse', 'groww', 'Groww', 'groww.in', null),
  ('greenhouse', 'stripe', 'Stripe', 'stripe.com', null),
  ('greenhouse', 'airbnb', 'Airbnb', 'airbnb.com', null),
  ('greenhouse', 'figma', 'Figma', 'figma.com', null),
  ('greenhouse', 'databricks', 'Databricks', 'databricks.com', null),
  ('greenhouse', 'gitlab', 'GitLab', 'gitlab.com', null),
  ('greenhouse', 'cloudflare', 'Cloudflare', 'cloudflare.com', null),
  ('greenhouse', 'discord', 'Discord', 'discord.com', null),
  ('greenhouse', 'duolingo', 'Duolingo', 'duolingo.com', null),
  ('lever', 'cred', 'CRED', 'cred.club', null),
  ('lever', 'paytm', 'Paytm', 'paytm.com', null),
  ('lever', 'zeta', 'Zeta', 'zeta.tech', null),
  ('lever', 'palantir', 'Palantir', 'palantir.com', null),
  ('lever', 'spotify', 'Spotify', 'spotify.com', null),
  ('ashby', 'sarvam', 'Sarvam AI', 'sarvam.ai', null),
  ('ashby', 'ramp', 'Ramp', 'ramp.com', null),
  ('ashby', 'linear', 'Linear', 'linear.app', null),
  ('ashby', 'cohere', 'Cohere', 'cohere.com', null),
  ('ashby', 'openai', 'OpenAI', 'openai.com', null),
  ('workable', 'huggingface', 'Hugging Face', 'huggingface.co', null),
  ('smartrecruiters', 'BoschGroup', 'Bosch', 'bosch.com', null),
  ('keka', 'hr', 'Keka', 'keka.com', '24040a7e-a7c5-47a5-9cd5-019962c66385')
on conflict (ats, token) do nothing;

-- Active boards for the crawl sources, in a stable order so a sweep's cursor (a board index) stays put.
create function public.list_company_boards()
returns table (ats text, token text, company_name text, domain text, portal text, region text)
language sql stable set search_path = public as $$
  select b.ats, b.token, b.company_name, b.domain, b.portal, b.region
    from public.company_boards b
   where b.status = 'active'
   order by b.ats, b.created_at, b.token;
$$;

-- Hosts that are never a company's own site (job boards, ATS hosts, code and social sites).
create function public.is_platform_domain(p_domain text)
returns boolean language sql immutable set search_path = public as $$
  select p_domain is null
      or p_domain ~ '(^|\.)(linkedin|indeed|glassdoor|naukri|wellfound|angel|ycombinator|workatastartup|greenhouse|lever|ashbyhq|workable|smartrecruiters|keka|recruitee|himalayas|remoteok|adzuna|google|github|gitlab|medium|notion|substack|twitter|x|facebook|instagram|youtube|bit|forms|typeform|calendly)\.[a-z.]+$'
      or p_domain like '%.example'
      or p_domain like '%.test';
$$;

-- Adds candidates from a JSON array of {domain, name, origin, country}. Skips platform hosts and domains
-- that already have a board or a queue entry. Returns how many were added.
create function public.add_company_candidates(p_rows jsonb)
returns int language plpgsql set search_path = public as $$
declare
  v_added int;
begin
  with rows as (
    select distinct on (lower(trim(r->>'domain')))
           lower(trim(r->>'domain')) as domain,
           left(trim(r->>'name'), 200) as name,
           left(coalesce(nullif(trim(r->>'origin'), ''), 'unknown'), 40) as origin,
           case when r->>'country' ~ '^[A-Z]{2}$' then r->>'country' end as country
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
     where coalesce(trim(r->>'domain'), '') <> '' and coalesce(trim(r->>'name'), '') <> ''
  ), ins as (
    insert into public.company_candidates (domain, name, origin, country)
    select rows.domain, rows.name, rows.origin, rows.country
      from rows
     where rows.domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'
       and not public.is_platform_domain(rows.domain)
       and not exists (select 1 from public.company_boards b where b.domain = rows.domain)
    on conflict (domain) do nothing
    returning 1
  )
  select count(*) into v_added from ins;
  return v_added;
end;
$$;

-- Employers seen in jobs from query and feed sources (no board of their own yet) become candidates.
create function public.collect_employer_candidates(p_limit int)
returns int language plpgsql set search_path = public as $$
declare
  v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('domain', c.domain, 'name', c.name, 'origin', 'job:' || x.source,
                                               'country', x.country)), '[]'::jsonb)
    into v_rows
    from (
      select distinct on (j.company_id) j.company_id, j.source, j.country
        from public.jobs j
       where j.is_active
         and j.company_id is not null
         and j.source in ('adzuna', 'himalayas', 'remoteok', 'hackernews')
       order by j.company_id, j.fetched_at desc
    ) x
    join public.companies c on c.id = x.company_id
   where c.domain is not null
     and not exists (select 1 from public.company_candidates q where q.domain = c.domain)
     and not exists (select 1 from public.company_boards b where b.domain = c.domain)
   limit greatest(p_limit, 0);
  return public.add_company_candidates(v_rows);
end;
$$;

-- Claims up to p_batch candidates to check: new ones first, then ones that failed or had no board,
-- p_retry_days later, at most p_max_attempts times. A claim older than 30 minutes (a call that died)
-- can be claimed again.
create function public.claim_company_candidates(p_batch int, p_retry_days int, p_max_attempts int)
returns table (domain text, name text, country text)
language plpgsql set search_path = public as $$
begin
  return query
  with picked as (
    select q.domain
      from public.company_candidates q
     where (q.status = 'pending')
        or (q.status in ('none', 'error') and q.attempts < p_max_attempts
            and q.checked_at < now() - make_interval(days => p_retry_days))
        or (q.status = 'checking' and q.checked_at < now() - interval '30 minutes')
     order by (q.status = 'pending') desc, q.checked_at nulls first, q.created_at
     limit greatest(p_batch, 0)
     for update skip locked
  )
  update public.company_candidates q
     set status = 'checking', checked_at = now(), attempts = q.attempts + 1
    from picked
   where q.domain = picked.domain
  returning q.domain, q.name, q.country;
end;
$$;

-- Records a candidate's result. With a board ({ats, token, company_name, job_count}) the board is added
-- (origin 'detected'); a board that already exists is left as it is.
create function public.record_candidate_result(p_domain text, p_status text, p_board jsonb)
returns void language plpgsql set search_path = public as $$
declare
  v_country text;
begin
  if p_status not in ('found', 'none', 'error') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  update public.company_candidates set status = p_status, checked_at = now()
   where domain = p_domain
  returning country into v_country;
  if p_status = 'found' and p_board is not null then
    insert into public.company_boards (ats, token, company_name, domain, country, origin, job_count, last_checked_at)
    values (p_board->>'ats', p_board->>'token', left(coalesce(p_board->>'company_name', p_domain), 200),
            p_domain, v_country, 'detected', nullif(p_board->>'job_count', '')::int, now())
    on conflict (ats, token) do nothing;
  end if;
end;
$$;

-- Boards whose health check is due: never checked, or last checked more than p_days ago.
create function public.claim_boards_to_check(p_batch int, p_days int)
returns table (id uuid, ats text, token text, portal text, region text)
language plpgsql set search_path = public as $$
begin
  return query
  with picked as (
    select b.id from public.company_boards b
     where b.ats <> 'keka'
       and (b.last_checked_at is null or b.last_checked_at < now() - make_interval(days => p_days))
     order by b.last_checked_at nulls first
     limit greatest(p_batch, 0)
     for update skip locked
  )
  update public.company_boards b set last_checked_at = now()
    from picked where b.id = picked.id
  returning b.id, b.ats, b.token, b.portal, b.region;
end;
$$;

-- A board that answers with jobs is active; one that fails or lists nothing p_pause_after checks in a
-- row is paused (never deleted), and a paused board that answers again is active again.
create function public.record_board_check(p_id uuid, p_ok boolean, p_job_count int, p_pause_after int)
returns text language plpgsql set search_path = public as $$
declare
  v_status text;
begin
  update public.company_boards
     set failures = case when p_ok and coalesce(p_job_count, 0) > 0 then 0 else failures + 1 end,
         job_count = case when p_ok then p_job_count else job_count end,
         status = case
                    when p_ok and coalesce(p_job_count, 0) > 0 then 'active'
                    when failures + 1 >= p_pause_after then 'paused'
                    else status
                  end,
         last_checked_at = now()
   where id = p_id
  returning status into v_status;
  return v_status;
end;
$$;

revoke all on function public.list_company_boards() from public, anon, authenticated;
revoke all on function public.is_platform_domain(text) from public, anon, authenticated;
revoke all on function public.add_company_candidates(jsonb) from public, anon, authenticated;
revoke all on function public.collect_employer_candidates(int) from public, anon, authenticated;
revoke all on function public.claim_company_candidates(int, int, int) from public, anon, authenticated;
revoke all on function public.record_candidate_result(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_boards_to_check(int, int) from public, anon, authenticated;
revoke all on function public.record_board_check(uuid, boolean, int, int) from public, anon, authenticated;
grant execute on function public.list_company_boards() to service_role;
grant execute on function public.is_platform_domain(text) to service_role;
grant execute on function public.add_company_candidates(jsonb) to service_role;
grant execute on function public.collect_employer_candidates(int) to service_role;
grant execute on function public.claim_company_candidates(int, int, int) to service_role;
grant execute on function public.record_candidate_result(text, text, jsonb) to service_role;
grant execute on function public.claim_boards_to_check(int, int) to service_role;
grant execute on function public.record_board_check(uuid, boolean, int, int) to service_role;
