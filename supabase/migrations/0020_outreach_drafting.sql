-- Part 20: Outreach drafts, approval and skip (task T21, appflow.md 10).
-- The table, its RLS and approve_outreach exist since 0005, 0007 and 0008. This adds what the draft editor
-- needs. Safe to run more than once: every statement checks or replaces what it creates.

-- 1. Honesty flags for the AI draft (rules.md section 8), shown in the editor. Written by the server only.
alter table public.outreach_messages add column if not exists ai_flags jsonb;

-- 2. One open initial email per user and job: a second "Write email" returns the existing one. A skipped
--    (cancelled) email does not count, so the user can write a new one.
create unique index if not exists outreach_one_open_per_job
  on public.outreach_messages (user_id, job_id)
  where status <> 'cancelled' and type = 'initial';

-- 3. Create a draft (service role; the server has checked the plan limit and written the text with the AI).
--    Re-checks everything the draft depends on: the job is an active Outreach job in the user's feed, and the
--    contact works at that company, is valid and is not on any do-not-contact list.
create or replace function public.create_outreach_draft(
  p_user_id uuid,
  p_job_id uuid,
  p_contact_id uuid,
  p_subject text,
  p_body text,
  p_ai_flags jsonb
) returns public.outreach_messages language plpgsql set search_path = public as $$
declare v_job public.jobs; v_contact public.contacts; v_row public.outreach_messages;
begin
  if coalesce(btrim(p_subject), '') = '' or coalesce(btrim(p_body), '') = ''
     or p_subject ~ '[\r\n]'
     or jsonb_typeof(p_ai_flags) is distinct from 'object' then
    raise exception 'invalid_draft' using errcode = '22023';
  end if;

  select * into v_job from public.jobs where id = p_job_id and is_active;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.route <> 'outreach' then raise exception 'job_not_outreach'; end if;
  if not exists (select 1 from public.job_matches where user_id = p_user_id and job_id = p_job_id) then
    raise exception 'job_not_in_feed';
  end if;

  select * into v_contact from public.contacts where id = p_contact_id;
  if not found or v_contact.company_id is distinct from v_job.company_id then
    raise exception 'contact_not_found';
  end if;
  if v_contact.email_status <> 'valid'
     or exists (select 1 from public.suppression_list where email = lower(v_contact.email))
     or exists (select 1 from public.user_do_not_contact where user_id = p_user_id and email = lower(v_contact.email)) then
    raise exception 'email_blocked';
  end if;

  insert into public.outreach_messages (user_id, job_id, contact_id, subject, body, ai_flags)
  values (p_user_id, p_job_id, p_contact_id, btrim(p_subject), p_body, p_ai_flags)
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'draft_exists';
end;
$$;

-- 4. Approve and schedule (replaces 0008): also refused without an active Gmail connection.
create or replace function public.approve_outreach(
  p_user_id uuid,
  p_message_id uuid,
  p_daily_cap int,
  p_min_spacing_minutes int,
  p_window_start_hour int
) returns public.outreach_messages language plpgsql set search_path = public as $$
declare
  m public.outreach_messages;
  c public.contacts;
  last_slot timestamptz;
  slot timestamptz;
  day_start timestamptz;
  day_count int;
  guard int := 0;
begin
  select * into m from public.outreach_messages
    where id = p_message_id and user_id = p_user_id for update;
  if not found then raise exception 'not_found'; end if;
  if m.status <> 'draft' then raise exception 'invalid_transition'; end if;

  select * into c from public.contacts where id = m.contact_id;
  if c.email_status <> 'valid' then raise exception 'email_blocked'; end if;
  if exists (select 1 from public.suppression_list where email = lower(c.email)) then
    raise exception 'email_blocked';
  end if;
  if exists (select 1 from public.user_do_not_contact where user_id = p_user_id and email = lower(c.email)) then
    raise exception 'email_blocked';
  end if;
  if not exists (select 1 from public.gmail_connections where user_id = p_user_id and revoked_at is null) then
    raise exception 'gmail_not_connected';
  end if;
  if p_daily_cap <= 0 then raise exception 'daily_cap_zero'; end if;

  select max(coalesce(sent_at, scheduled_for)) into last_slot
    from public.outreach_messages
    where user_id = p_user_id and status in ('approved', 'sending', 'sent');
  slot := case when last_slot is null then now()
               else greatest(now(), last_slot + make_interval(mins => p_min_spacing_minutes)) end;

  loop
    guard := guard + 1;
    if guard > 60 then raise exception 'no_slot'; end if;
    day_start := date_trunc('day', slot at time zone 'UTC') at time zone 'UTC';
    select count(*) into day_count from public.outreach_messages
      where user_id = p_user_id and status in ('approved', 'sending', 'sent')
        and coalesce(sent_at, scheduled_for) >= day_start
        and coalesce(sent_at, scheduled_for) < day_start + interval '1 day';
    exit when day_count < p_daily_cap;
    slot := day_start + interval '1 day' + make_interval(hours => p_window_start_hour);
  end loop;

  update public.outreach_messages
    set status = 'approved', approved_at = now(), scheduled_for = slot
    where id = p_message_id
    returning * into m;
  return m;
end;
$$;

-- 5. Back to draft to edit an approved email before sending starts (appflow.md 10.1: approved -> draft).
create or replace function public.unapprove_outreach(p_user_id uuid, p_id uuid)
returns public.outreach_messages language plpgsql set search_path = public as $$
declare v_row public.outreach_messages;
begin
  update public.outreach_messages
     set status = 'draft', approved_at = null, scheduled_for = null
   where id = p_id and user_id = p_user_id and status = 'approved'
  returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

-- 6. Skip a draft or cancel an approved email before sending starts (draft or approved -> cancelled).
create or replace function public.skip_outreach(p_user_id uuid, p_id uuid)
returns public.outreach_messages language plpgsql set search_path = public as $$
declare v_row public.outreach_messages;
begin
  update public.outreach_messages
     set status = 'cancelled', scheduled_for = null
   where id = p_id and user_id = p_user_id and status in ('draft', 'approved')
  returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

revoke all on function public.create_outreach_draft(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.approve_outreach(uuid, uuid, int, int, int) from public, anon, authenticated;
revoke all on function public.unapprove_outreach(uuid, uuid) from public, anon, authenticated;
revoke all on function public.skip_outreach(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_outreach_draft(uuid, uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.approve_outreach(uuid, uuid, int, int, int) to service_role;
grant execute on function public.unapprove_outreach(uuid, uuid) to service_role;
grant execute on function public.skip_outreach(uuid, uuid) to service_role;
