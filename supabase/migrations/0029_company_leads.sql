-- Part 29: company leads, outreach without a posted job (task T37, D-058).
-- A lead is a company with a dated, linked signal (a funding round, a YC batch, a founder's hiring post, a
-- launch) and no posted job that Doorstep knows of. Each user gets lead matches, scored against their
-- profile; an outreach email points at either a job or a lead, and drafting, approval, sending, caps and
-- opt-out stay exactly as for jobs. recipient_load counts recent emails per recipient across all users (as a
-- hash, never the address) so a founder many job seekers wrote to recently is ranked lower or hidden.
-- Safe to run twice.

-- 1. Leads: one per company, holding its newest signal. Written by the service role (signal feeds, T38).
create table if not exists public.company_leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies (id) on delete cascade,
  signal_kind text not null check (signal_kind in ('funding', 'yc_batch', 'hiring_post', 'launch', 'news')),
  signal_date date not null,
  signal_summary text not null check (char_length(signal_summary) between 1 and 200 and signal_summary !~ '[\r\n]'),
  source_url text not null check (char_length(source_url) <= 500 and source_url ~ '^https?://[^[:space:]]+$'),
  source text not null check (source ~ '^[a-z0-9][a-z0-9_.:-]{0,39}$'),
  description text check (description is null or char_length(description) <= 4000),
  location text check (location is null or char_length(location) <= 120),
  tags text[] not null default '{}',
  founders jsonb not null default '[]'::jsonb check (jsonb_typeof(founders) = 'array'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists company_leads_active_signal_idx on public.company_leads (signal_date desc) where is_active;

-- 2. Lead matches per user, like job_matches.
create table if not exists public.lead_matches (
  user_id uuid not null references auth.users (id) on delete cascade,
  lead_id uuid not null references public.company_leads (id) on delete cascade,
  score numeric not null check (score between 0 and 100),
  reasons text[] not null default '{}',
  state public.match_state not null default 'new',
  matched_at timestamptz not null default now(),
  primary key (user_id, lead_id)
);
create index if not exists lead_matches_user_state_score_idx on public.lead_matches (user_id, state, score desc);
create index if not exists lead_matches_lead_id_idx on public.lead_matches (lead_id);

-- 3. Recipient load: emails sent to one address by any Doorstep user in the last 30 days. The key is the
--    SHA-256 of the lowercased address; no address is stored. Service role only (no policy, no grant).
create table if not exists public.recipient_load (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  recent_sends timestamptz[] not null default '{}',
  last_sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create or replace function public.recipient_hash(p_email text)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex');
$$;

-- Sends in the last 30 days for each hash (0 when unknown).
create or replace function public.recipient_loads(p_hashes text[])
returns table (email_hash text, sends_30d int, last_sent_at timestamptz)
language sql stable set search_path = public as $$
  select h, coalesce((select count(*)::int from unnest(r.recent_sends) s where s > now() - interval '30 days'), 0),
         r.last_sent_at
    from unnest(coalesce(p_hashes, '{}')) h
    left join public.recipient_load r on r.email_hash = h;
$$;

-- Every email that becomes 'sent' (first email or follow-up, any user) counts once for its recipient.
create or replace function public.count_recipient_send()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  select public.recipient_hash(c.email) into v_hash from public.contacts c where c.id = new.contact_id;
  if v_hash is null then return new; end if;
  insert into public.recipient_load as r (email_hash, recent_sends, last_sent_at)
  values (v_hash, array[coalesce(new.sent_at, now())], coalesce(new.sent_at, now()))
  on conflict (email_hash) do update
     set recent_sends = array(select s from unnest(r.recent_sends || coalesce(new.sent_at, now())) s
                               where s > now() - interval '30 days' order by s desc limit 100),
         last_sent_at = greatest(r.last_sent_at, coalesce(new.sent_at, now())),
         updated_at = now();
  return new;
end;
$$;
drop trigger if exists outreach_count_recipient_send on public.outreach_messages;
create trigger outreach_count_recipient_send
  after update of status on public.outreach_messages
  for each row when (new.status = 'sent' and old.status is distinct from 'sent')
  execute function public.count_recipient_send();

-- Backfill from the last 30 days (only when the table is still empty, so a second run adds nothing).
insert into public.recipient_load (email_hash, recent_sends, last_sent_at)
select public.recipient_hash(c.email), array_agg(m.sent_at order by m.sent_at desc), max(m.sent_at)
  from public.outreach_messages m join public.contacts c on c.id = m.contact_id
 where m.status = 'sent' and m.sent_at > now() - interval '30 days'
   and not exists (select 1 from public.recipient_load)
 group by public.recipient_hash(c.email);

-- 4. An email points at a job or a lead, never both.
alter table public.outreach_messages alter column job_id drop not null;
alter table public.outreach_messages add column if not exists lead_id uuid references public.company_leads (id) on delete cascade;
alter table public.outreach_messages drop constraint if exists outreach_job_or_lead_check;
alter table public.outreach_messages add constraint outreach_job_or_lead_check
  check ((job_id is null) <> (lead_id is null));
create unique index if not exists outreach_one_open_per_lead
  on public.outreach_messages (user_id, lead_id)
  where status <> 'cancelled' and type = 'initial' and lead_id is not null;
create index if not exists outreach_lead_idx on public.outreach_messages (lead_id) where lead_id is not null;

-- The company an email is about, for notification texts.
create or replace function public.outreach_company_name(p_job_id uuid, p_lead_id uuid)
returns text language sql stable set search_path = public as $$
  select coalesce((select j.company_name from public.jobs j where j.id = p_job_id),
                  (select co.name from public.company_leads l join public.companies co on co.id = l.company_id
                    where l.id = p_lead_id));
$$;

-- 5. RLS. Leads are readable only through the user's own lead matches; matches are the user's own, and the
--    user may change only the state (save or hide), as with job matches. recipient_load has no policy.
alter table public.company_leads enable row level security;
alter table public.lead_matches enable row level security;
alter table public.recipient_load enable row level security;
revoke all on public.company_leads, public.lead_matches, public.recipient_load from anon, authenticated;
grant select on public.company_leads to authenticated;
grant select on public.lead_matches to authenticated;
grant update (state) on public.lead_matches to authenticated;

drop policy if exists company_leads_select_matched on public.company_leads;
create policy company_leads_select_matched on public.company_leads for select to authenticated
  using (exists (select 1 from public.lead_matches lm
                  where lm.lead_id = company_leads.id and lm.user_id = (select auth.uid()))
         or exists (select 1 from public.outreach_messages om
                     where om.lead_id = company_leads.id and om.user_id = (select auth.uid())));
drop policy if exists lead_matches_select_own on public.lead_matches;
create policy lead_matches_select_own on public.lead_matches for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists lead_matches_update_own on public.lead_matches;
create policy lead_matches_update_own on public.lead_matches for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Contacts at a lead the user matched are readable too (as for a matched job).
drop policy if exists contacts_select_lead on public.contacts;
create policy contacts_select_lead on public.contacts for select to authenticated
  using (exists (select 1 from public.company_leads l join public.lead_matches lm on lm.lead_id = l.id
                  where l.company_id = contacts.company_id and lm.user_id = (select auth.uid())));

-- 6. Writing a lead (signal feeds, T38): one lead per company; a newer or same-day signal replaces the stored
--    one, an older one is ignored. Returns the lead id.
create or replace function public.upsert_company_lead(p_lead jsonb)
returns uuid language plpgsql set search_path = public as $$
declare v_id uuid; v_tags text[];
begin
  select coalesce(array_agg(left(btrim(t), 40)) filter (where btrim(t) <> ''), '{}') into v_tags
    from (select jsonb_array_elements_text(coalesce(p_lead->'tags', '[]'::jsonb)) t limit 12) x;
  insert into public.company_leads as l (company_id, signal_kind, signal_date, signal_summary, source_url, source,
                                         description, location, tags, founders)
  values ((p_lead->>'company_id')::uuid, p_lead->>'signal_kind', (p_lead->>'signal_date')::date,
          btrim(p_lead->>'signal_summary'), btrim(p_lead->>'source_url'), p_lead->>'source',
          nullif(left(p_lead->>'description', 4000), ''), nullif(left(p_lead->>'location', 120), ''), v_tags,
          coalesce(p_lead->'founders', '[]'::jsonb))
  on conflict (company_id) do update
     set signal_kind = case when excluded.signal_date >= l.signal_date then excluded.signal_kind else l.signal_kind end,
         signal_summary = case when excluded.signal_date >= l.signal_date then excluded.signal_summary else l.signal_summary end,
         source_url = case when excluded.signal_date >= l.signal_date then excluded.source_url else l.source_url end,
         source = case when excluded.signal_date >= l.signal_date then excluded.source else l.source end,
         signal_date = greatest(excluded.signal_date, l.signal_date),
         description = coalesce(excluded.description, l.description),
         location = coalesce(excluded.location, l.location),
         tags = case when cardinality(excluded.tags) > 0 then excluded.tags else l.tags end,
         founders = case when jsonb_array_length(excluded.founders) > 0 then excluded.founders else l.founders end,
         is_active = true,
         updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

-- 7. Leads a matcher may offer: active, signal at most p_max_age_days old, at least one valid contact that is
--    not suppressed. min_load is the fewest recent sends among those contacts (the matcher ranks and hides).
create or replace function public.lead_candidates(p_max_age_days int, p_limit int)
returns table (
  id uuid, company text, description text, location text, tags text[], signal_kind text, signal_date date,
  valid_contacts int, min_load int
) language sql stable set search_path = public as $$
  select l.id, co.name, coalesce(l.description, ''), l.location, l.tags, l.signal_kind, l.signal_date,
         v.n, v.min_load
    from public.company_leads l
    join public.companies co on co.id = l.company_id
    cross join lateral (
      select count(*)::int as n,
             coalesce(min(coalesce((select count(*) from unnest(rl.recent_sends) s
                                     where s > now() - interval '30 days'), 0)), 0)::int as min_load
        from public.contacts c
        left join public.recipient_load rl on rl.email_hash = public.recipient_hash(c.email)
       where c.company_id = l.company_id and c.email_status = 'valid'
         and not exists (select 1 from public.suppression_list s where s.email = lower(c.email))
    ) v
   where l.is_active and l.signal_date >= current_date - greatest(p_max_age_days, 0) and v.n > 0
   order by l.signal_date desc
   limit greatest(p_limit, 0);
$$;

-- 8. Saves a user's lead matches. New matches not in this list are removed (the lead no longer fits or its
--    contacts are too busy); saved and hidden ones stay. Returns how many were new.
create or replace function public.save_lead_matches(p_user_id uuid, p_matches jsonb)
returns int language plpgsql set search_path = public as $$
declare v_created int; v_ids uuid[];
begin
  select coalesce(array_agg((m->>'lead_id')::uuid), '{}') into v_ids
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) m;

  -- A lead the user already wrote to stays, so their email keeps its company.
  delete from public.lead_matches lm
   where lm.user_id = p_user_id and lm.state = 'new' and not (lm.lead_id = any (v_ids))
     and not exists (select 1 from public.outreach_messages om
                      where om.user_id = p_user_id and om.lead_id = lm.lead_id);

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

-- 9. A draft for a lead (service role; the server has counted the draft and the lead and written the text).
--    Re-checks the lead is active and in the user's lead matches, and the contact works there, is valid and
--    is on no do-not-contact list.
create or replace function public.create_lead_outreach_draft(
  p_user_id uuid,
  p_lead_id uuid,
  p_contact_id uuid,
  p_subject text,
  p_body text,
  p_ai_flags jsonb
) returns public.outreach_messages language plpgsql set search_path = public as $$
declare v_lead public.company_leads; v_contact public.contacts; v_row public.outreach_messages;
begin
  if coalesce(btrim(p_subject), '') = '' or coalesce(btrim(p_body), '') = '' or p_subject ~ '[\r\n]'
     or jsonb_typeof(p_ai_flags) is distinct from 'object' then
    raise exception 'invalid_draft' using errcode = '22023';
  end if;
  select * into v_lead from public.company_leads where id = p_lead_id and is_active;
  if not found then raise exception 'lead_not_found'; end if;
  if not exists (select 1 from public.lead_matches where user_id = p_user_id and lead_id = p_lead_id) then
    raise exception 'lead_not_in_feed';
  end if;
  select * into v_contact from public.contacts where id = p_contact_id;
  if not found or v_contact.company_id <> v_lead.company_id then raise exception 'contact_not_found'; end if;
  if v_contact.email_status <> 'valid'
     or exists (select 1 from public.suppression_list where email = lower(v_contact.email))
     or exists (select 1 from public.user_do_not_contact where user_id = p_user_id and email = lower(v_contact.email)) then
    raise exception 'email_blocked';
  end if;

  insert into public.outreach_messages (user_id, lead_id, contact_id, subject, body, ai_flags)
  values (p_user_id, p_lead_id, p_contact_id, btrim(p_subject), p_body, p_ai_flags)
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'draft_exists';
end;
$$;

-- 10. Contact lookups also cover companies with an active lead whose signal is recent (after the companies
--     with matched jobs), so a lead can get its contacts. Otherwise as 0016.
create or replace function public.claim_contact_lookups(p_batch int, p_daily_cap int, p_retry_minutes int)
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
       and (exists (select 1 from public.jobs j join public.job_matches jm on jm.job_id = j.id
                     where j.company_id = co.id and j.is_active)
            or exists (select 1 from public.company_leads l
                        where l.company_id = co.id and l.is_active and l.signal_date >= current_date - 60))
     order by (select min(jm.matched_at) from public.jobs j join public.job_matches jm on jm.job_id = j.id
                where j.company_id = co.id) nulls last, co.created_at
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

-- 11. Follow-ups work for lead emails too: the follow-up copies lead_id, and the due list reads the company
--     from the job or the lead. Otherwise as 0028.
create or replace function public.claim_due_followups(p_days int[], p_limit int)
returns table (
  out_root_id uuid,
  out_user_id uuid,
  out_step int,
  out_subject text,
  out_body text,
  out_job_title text,
  out_company text,
  out_contact_name text,
  out_candidate_name text
) language plpgsql set search_path = public as $$
declare
  v_horizon int := coalesce((select max(d) from unnest(p_days) d), 0) + 30;
begin
  update public.outreach_messages m
     set due_at = public.outreach_next_followup_due(m.id, p_days)
   where m.type = 'initial' and m.status = 'sent'
     and m.sent_at > now() - make_interval(days => v_horizon)
     and m.due_at is distinct from public.outreach_next_followup_due(m.id, p_days);

  return query
    select r.id, r.user_id,
           (select coalesce(max(f.followup_step), 0) + 1 from public.outreach_messages f
             where f.parent_message_id = r.id)::int,
           r.subject, r.body, coalesce(j.title, ''), coalesce(public.outreach_company_name(r.job_id, r.lead_id), ''),
           coalesce(c.full_name, ''), coalesce(p.full_name, '')
      from public.outreach_messages r
      left join public.jobs j on j.id = r.job_id
      join public.contacts c on c.id = r.contact_id
      left join public.profiles p on p.id = r.user_id
     where r.due_at is not null and r.due_at <= now()
       and c.email_status = 'valid'
       and not exists (select 1 from public.suppression_list s where s.email = lower(c.email))
       and not exists (select 1 from public.user_do_not_contact d
                        where d.user_id = r.user_id and d.email = lower(c.email))
     order by r.due_at
     limit greatest(p_limit, 0);
end;
$$;

create or replace function public.create_followup_draft(
  p_root_id uuid,
  p_step int,
  p_subject text,
  p_body text,
  p_ai_flags jsonb,
  p_days int[]
) returns uuid language plpgsql set search_path = public as $$
declare
  r public.outreach_messages;
  c public.contacts;
  v_due timestamptz;
  v_id uuid;
  v_company text;
begin
  if coalesce(btrim(p_subject), '') = '' or coalesce(btrim(p_body), '') = '' or p_subject ~ '[\r\n]'
     or jsonb_typeof(p_ai_flags) is distinct from 'object' then
    raise exception 'invalid_draft' using errcode = '22023';
  end if;
  select * into r from public.outreach_messages where id = p_root_id for update;
  if not found then return null; end if;
  v_due := public.outreach_next_followup_due(r.id, p_days);
  if v_due is null or v_due > now() then return null; end if;
  if p_step <> (select coalesce(max(f.followup_step), 0) + 1 from public.outreach_messages f
                 where f.parent_message_id = r.id) then
    return null;
  end if;
  select * into c from public.contacts where id = r.contact_id;
  if c.email_status <> 'valid'
     or exists (select 1 from public.suppression_list where email = lower(c.email))
     or exists (select 1 from public.user_do_not_contact where user_id = r.user_id and email = lower(c.email)) then
    return null;
  end if;

  insert into public.outreach_messages (user_id, job_id, lead_id, contact_id, type, parent_message_id,
                                        followup_step, subject, body, ai_flags)
  values (r.user_id, r.job_id, r.lead_id, r.contact_id, 'followup', r.id, p_step, btrim(p_subject), p_body,
          p_ai_flags)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then return null; end if;

  update public.outreach_messages set due_at = null where id = r.id;
  v_company := public.outreach_company_name(r.job_id, r.lead_id);
  insert into public.notifications (user_id, type, title, body, link)
  values (r.user_id, 'followup_ready', 'Follow-up ready',
          case when v_company is null then 'A follow-up to your email is ready for you to read and approve.'
               else 'A follow-up to your email about ' || v_company || ' is ready for you to read and approve.' end,
          '/outreach/' || v_id);
  return v_id;
end;
$$;

create or replace function public.complete_outreach_send(
  p_id uuid,
  p_key text,
  p_gmail_message_id text,
  p_gmail_thread_id text,
  p_rfc_message_id text default null
) returns boolean language plpgsql set search_path = public as $$
declare v_row public.outreach_messages; v_company text;
begin
  update public.outreach_messages
     set status = 'sent', sent_at = now(), gmail_message_id = p_gmail_message_id,
         gmail_thread_id = coalesce(p_gmail_thread_id, gmail_thread_id),
         rfc_message_id = coalesce(rfc_message_id, nullif(btrim(p_rfc_message_id), '')),
         error_code = null, error_detail = null
   where id = p_id and idempotency_key = p_key and status = 'sending'
  returning * into v_row;
  if not found then return false; end if;
  v_company := public.outreach_company_name(v_row.job_id, v_row.lead_id);
  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'outreach_sent',
          case when v_row.type = 'followup' then 'Follow-up sent' else 'Email sent' end,
          case when v_company is null then 'Your email was sent from your Gmail.'
               else 'Your email to ' || v_company || ' was sent from your Gmail.' end,
          '/outreach/' || v_row.id);
  return true;
end;
$$;

-- 12. Service role only.
revoke all on function public.recipient_hash(text) from public, anon, authenticated;
revoke all on function public.recipient_loads(text[]) from public, anon, authenticated;
revoke all on function public.count_recipient_send() from public, anon, authenticated;
revoke all on function public.outreach_company_name(uuid, uuid) from public, anon, authenticated;
revoke all on function public.upsert_company_lead(jsonb) from public, anon, authenticated;
revoke all on function public.lead_candidates(int, int) from public, anon, authenticated;
revoke all on function public.save_lead_matches(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.create_lead_outreach_draft(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_contact_lookups(int, int, int) from public, anon, authenticated;
revoke all on function public.claim_due_followups(int[], int) from public, anon, authenticated;
revoke all on function public.create_followup_draft(uuid, int, text, text, jsonb, int[]) from public, anon, authenticated;
revoke all on function public.complete_outreach_send(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.recipient_hash(text) to service_role;
grant execute on function public.recipient_loads(text[]) to service_role;
grant execute on function public.outreach_company_name(uuid, uuid) to service_role;
grant execute on function public.upsert_company_lead(jsonb) to service_role;
grant execute on function public.lead_candidates(int, int) to service_role;
grant execute on function public.save_lead_matches(uuid, jsonb) to service_role;
grant execute on function public.create_lead_outreach_draft(uuid, uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.claim_contact_lookups(int, int, int) to service_role;
grant execute on function public.claim_due_followups(int[], int) to service_role;
grant execute on function public.create_followup_draft(uuid, int, text, text, jsonb, int[]) to service_role;
grant execute on function public.complete_outreach_send(uuid, text, text, text, text) to service_role;
grant select, insert, update, delete on public.company_leads, public.lead_matches, public.recipient_load to service_role;
