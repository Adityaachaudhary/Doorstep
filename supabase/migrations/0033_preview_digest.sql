-- 0033: preview before sign-up and the daily digest (task T42, D-069).
--
-- Preview: the public /start quiz asks five questions and shows up to 10 shared jobs before sign-up. The web
-- server calls preview_matches with the service role and a SHA-256 of the visitor's network address; the
-- function keeps its own per-address count, so the limit holds across server instances. It returns a few
-- columns only (no description, link or id) and never calls AI.
--
-- Digest: send-digest (daily) emails each user the jobs matched since their last digest, with an unsubscribe
-- link. notification_preferences holds the switch and the unsubscribe token; one row per user.

-- 1. Preview requests, for the per-address limit. Service role only; rows older than a day are removed.
create table if not exists public.preview_requests (
  id bigint generated always as identity primary key,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index if not exists preview_requests_ip_idx on public.preview_requests (ip_hash, created_at desc);
create index if not exists preview_requests_created_idx on public.preview_requests (created_at);
alter table public.preview_requests enable row level security;
revoke all on public.preview_requests from anon, authenticated;
grant all on public.preview_requests to service_role;

-- 2. preview_matches(filters, ip_hash, per_hour). filters: {role, level, location, remote, region}.
--    remote: 'yes' (remote only), 'no' (hybrid or on-site), 'any'. region: 'india', 'abroad', 'any'.
create or replace function public.preview_matches(p_filters jsonb, p_ip_hash text, p_per_hour int default 10)
returns table (title text, company_name text, location text, work_mode public.work_mode,
               experience_level public.experience_level, posted_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_role text := left(btrim(coalesce(p_filters ->> 'role', '')), 80);
  v_level text := p_filters ->> 'level';
  v_location text := left(btrim(coalesce(p_filters ->> 'location', '')), 80);
  v_remote text := coalesce(p_filters ->> 'remote', 'any');
  v_region text := coalesce(p_filters ->> 'region', 'any');
  v_query tsquery;
  v_recent int;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad_ip_hash' using errcode = '22023';
  end if;
  if length(v_role) < 2 then
    raise exception 'role_required' using errcode = '22023';
  end if;
  if v_level is not null and v_level not in ('student', 'entry', 'mid', 'senior') then v_level := null; end if;
  if v_remote not in ('yes', 'no', 'any') then v_remote := 'any'; end if;
  if v_region not in ('india', 'abroad', 'any') then v_region := 'any'; end if;

  perform pg_advisory_xact_lock(hashtext('preview:' || p_ip_hash));
  delete from public.preview_requests where created_at < now() - interval '1 day';
  select count(*) into v_recent from public.preview_requests
   where ip_hash = p_ip_hash and created_at > now() - interval '1 hour';
  if v_recent >= greatest(p_per_hour, 1) then
    raise exception 'preview_rate_limited' using errcode = 'P0001';
  end if;
  insert into public.preview_requests (ip_hash) values (p_ip_hash);

  v_query := plainto_tsquery('english', v_role);
  if v_query is null or numnode(v_query) = 0 then
    return;
  end if;

  return query
    select j.title, j.company_name, j.location, j.work_mode, j.experience_level, j.posted_at
      from public.jobs j
     where j.is_active
       and j.search_vector @@ v_query
       and (v_level is null or j.experience_level is null or j.experience_level = v_level::public.experience_level)
       and (v_remote = 'any'
            or (v_remote = 'yes' and j.work_mode = 'remote')
            or (v_remote = 'no' and coalesce(j.work_mode::text, 'onsite') <> 'remote'))
       and (v_region = 'any'
            or (v_region = 'india' and (j.country = 'IN' or j.location ilike '%india%'))
            or (v_region = 'abroad' and coalesce(j.country, '') <> 'IN' and coalesce(j.location, '') not ilike '%india%'))
       and (v_location = '' or v_remote = 'yes' or j.work_mode = 'remote'
            or j.location ilike '%' || replace(replace(v_location, '%', ''), '_', '') || '%')
     order by (to_tsvector('english', j.title) @@ v_query) desc, j.posted_at desc nulls last
     limit 10;
end;
$$;

-- 3. Notification preferences: the digest switch and its unsubscribe token. One row per user, made with the
--    candidate profile (every user has one) and backfilled here.
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  digest_enabled boolean not null default true,
  digest_last_sent_at timestamptz,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at before update on public.notification_preferences
  for each row execute function public.set_updated_at();
alter table public.notification_preferences enable row level security;
drop policy if exists notification_preferences_select_own on public.notification_preferences;
create policy notification_preferences_select_own on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own on public.notification_preferences
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.notification_preferences from anon, authenticated;
grant select (user_id, digest_enabled, digest_last_sent_at, updated_at) on public.notification_preferences to authenticated;
grant update (digest_enabled) on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;

create or replace function public.create_notification_preferences() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notification_preferences (user_id) values (new.user_id) on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists candidate_profiles_notification_preferences on public.candidate_profiles;
create trigger candidate_profiles_notification_preferences after insert on public.candidate_profiles
  for each row execute function public.create_notification_preferences();
insert into public.notification_preferences (user_id)
  select user_id from public.candidate_profiles on conflict (user_id) do nothing;

-- 4. claim_digests: users whose digest is due (on, nothing sent in the last 20 hours, at least one new job
--    matched since the last digest or, the first time, in the last day). Claiming marks it sent, so a user
--    gets at most one digest a day even when a send fails (it is then skipped, never repeated).
create or replace function public.claim_digests(p_limit int default 50)
returns table (user_id uuid, email text, full_name text, unsubscribe_token uuid, total int, jobs jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with due as (
    select np.user_id, np.digest_last_sent_at as since
      from public.notification_preferences np
      join public.profiles p on p.id = np.user_id
     where np.digest_enabled
       and p.email is not null
       and (np.digest_last_sent_at is null or np.digest_last_sent_at < now() - interval '20 hours')
       and exists (
         select 1 from public.job_matches m join public.jobs j on j.id = m.job_id
          where m.user_id = np.user_id and m.state = 'new' and j.is_active
            and m.matched_at > coalesce(np.digest_last_sent_at, now() - interval '1 day'))
     order by np.digest_last_sent_at nulls first
     limit greatest(least(p_limit, 500), 1)
     for update of np skip locked
  ), marked as (
    update public.notification_preferences np set digest_last_sent_at = now()
      from due where np.user_id = due.user_id
    returning np.user_id, np.unsubscribe_token, due.since
  )
  select mk.user_id, p.email, p.full_name, mk.unsubscribe_token,
         (select count(*)::int from public.job_matches m join public.jobs j on j.id = m.job_id
           where m.user_id = mk.user_id and m.state = 'new' and j.is_active
             and m.matched_at > coalesce(mk.since, now() - interval '1 day')),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'company', t.company_name,
                                               'location', t.location, 'score', t.score) order by t.score desc)
             from (select j.id, j.title, j.company_name, j.location, m.score
                     from public.job_matches m join public.jobs j on j.id = m.job_id
                    where m.user_id = mk.user_id and m.state = 'new' and j.is_active
                      and m.matched_at > coalesce(mk.since, now() - interval '1 day')
                    order by m.score desc, m.matched_at desc
                    limit 10) t), '[]'::jsonb)
    from marked mk join public.profiles p on p.id = mk.user_id;
end;
$$;

-- 5. digest_unsubscribe(token): turns the digest off. Same answer for a known and an unknown token.
create or replace function public.digest_unsubscribe(p_token uuid)
returns void language sql security definer set search_path = public as $$
  update public.notification_preferences set digest_enabled = false
   where unsubscribe_token = p_token and digest_enabled;
$$;

revoke all on function public.preview_matches(jsonb, text, int) from public, anon, authenticated;
revoke all on function public.create_notification_preferences() from public, anon, authenticated;
revoke all on function public.claim_digests(int) from public, anon, authenticated;
revoke all on function public.digest_unsubscribe(uuid) from public, anon, authenticated;
grant execute on function public.preview_matches(jsonb, text, int) to service_role;
grant execute on function public.claim_digests(int) to service_role;
grant execute on function public.digest_unsubscribe(uuid) to service_role;
