-- 0035: free public tools (task T44, D-071).
--
-- The public ATS checker counts its uses per network address (a SHA-256 of it, kept two days; never the address)
-- so its limit of 3 a day holds across server instances. The hiring lists read company_boards and the active jobs
-- of those companies: names, job counts and the company's own website only, never contacts.

-- 1. Uses of a public tool. Service role only.
create table if not exists public.public_tool_uses (
  id bigint generated always as identity primary key,
  tool text not null check (tool ~ '^[a-z_]{2,40}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index if not exists public_tool_uses_lookup_idx on public.public_tool_uses (tool, ip_hash, created_at desc);
create index if not exists public_tool_uses_created_idx on public.public_tool_uses (created_at);
alter table public.public_tool_uses enable row level security;
revoke all on public.public_tool_uses from anon, authenticated;
grant all on public.public_tool_uses to service_role;

-- 2. use_public_tool: records one use and returns the uses left in the window, or raises
--    public_tool_limited when none is left (nothing is recorded then).
create or replace function public.use_public_tool(p_tool text, p_ip_hash text, p_limit int, p_window_hours int)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_used int;
begin
  if p_tool is null or p_tool !~ '^[a-z_]{2,40}$' or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
     or p_limit < 1 or p_window_hours < 1 or p_window_hours > 48 then
    raise exception 'bad_public_tool_use' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('tool:' || p_tool || ':' || p_ip_hash));
  delete from public.public_tool_uses where created_at < now() - interval '2 days';
  select count(*) into v_used from public.public_tool_uses
   where tool = p_tool and ip_hash = p_ip_hash and created_at > now() - make_interval(hours => p_window_hours);
  if v_used >= p_limit then
    raise exception 'public_tool_limited' using errcode = 'P0001';
  end if;
  insert into public.public_tool_uses (tool, ip_hash) values (p_tool, p_ip_hash);
  return p_limit - v_used - 1;
end;
$$;

-- 3. hiring_list: active boards (optionally one ATS and one country) with the number of active jobs posted, or
--    first seen, in the last p_days. Companies with none are left out. Website: https://<domain> only.
create or replace function public.hiring_list(p_ats text, p_country text, p_days int, p_limit int)
returns table (company_name text, website text, ats text, country text, job_count int)
language sql stable security definer set search_path = public as $$
  select b.company_name, 'https://' || b.domain, b.ats, b.country, count(j.id)::int
    from public.company_boards b
    join public.companies c on c.domain = b.domain
    join public.jobs j on j.company_id = c.id and j.source = b.ats and j.is_active
   where b.status = 'active'
     and b.domain is not null
     and not public.is_platform_domain(b.domain)
     and (p_ats is null or b.ats = p_ats)
     and (p_country is null or b.country = upper(p_country))
     and coalesce(j.posted_at, j.created_at) >= now() - make_interval(days => least(greatest(p_days, 1), 90))
   group by b.company_name, b.domain, b.ats, b.country
   order by count(j.id) desc, b.company_name
   limit least(greatest(p_limit, 1), 200)
$$;

revoke all on function public.use_public_tool(text, text, int, int) from public, anon, authenticated;
revoke all on function public.hiring_list(text, text, int, int) from public, anon, authenticated;
grant execute on function public.use_public_tool(text, text, int, int) to service_role;
grant execute on function public.hiring_list(text, text, int, int) to service_role;
