-- Part 28: follow-ups, replies and bounces, step 1 (task T39). Works with the gmail.send scope only: the user
-- marks replies and bounces by hand; nothing reads their mailbox.
--
-- A thread is one first email (type 'initial', followup_step 0) plus its follow-ups (type 'followup',
-- parent_message_id = the first email, followup_step 1 or 2). Every follow-up is written as a draft and needs
-- the user's approval like any email (rules.md section 8). Follow-ups count toward the daily cap (the claim
-- counts every sent email) but not toward the monthly outreach_sent total.
-- Safe to run twice.

-- 1. Columns. rfc_message_id is the Message-ID header Doorstep writes into each email, so a follow-up can name
--    the email it answers (In-Reply-To, References): gmail.send cannot read the sent message back.
--    due_at, on a first email, is when its next follow-up draft is due (null when none is).
alter table public.outreach_messages add column if not exists rfc_message_id text;
alter table public.outreach_messages add column if not exists followup_step smallint not null default 0;
alter table public.outreach_messages add column if not exists due_at timestamptz;
alter table public.outreach_messages add column if not exists bounced_at timestamptz;
-- replied_at exists since 0005.

alter table public.outreach_messages drop constraint if exists outreach_followup_step_check;
alter table public.outreach_messages add constraint outreach_followup_step_check check (
  (type = 'initial' and followup_step = 0 and parent_message_id is null)
  or (type = 'followup' and followup_step between 1 and 2 and parent_message_id is not null)
);
create unique index if not exists outreach_rfc_message_id_idx
  on public.outreach_messages (rfc_message_id) where rfc_message_id is not null;
-- One follow-up per step and thread, ever: a skipped (cancelled) follow-up is not written again.
create unique index if not exists outreach_one_followup_per_step
  on public.outreach_messages (parent_message_id, followup_step) where type = 'followup';
create index if not exists outreach_followup_due_idx
  on public.outreach_messages (due_at) where due_at is not null;

-- The user turns follow-ups on or off in Settings (the column exists since 0002).
grant update (followups_enabled) on public.candidate_profiles to authenticated;

-- 2. When the next follow-up of a first email is due, or null. p_days are days after the first email
--    (for example {4,8}); a follow-up is also never due sooner than the gap between steps after the last
--    email of the thread was sent.
create or replace function public.outreach_next_followup_due(p_root_id uuid, p_days int[])
returns timestamptz language plpgsql stable set search_path = public as $$
declare
  r public.outreach_messages;
  v_step int;
  v_last timestamptz;
  v_gap int;
begin
  select * into r from public.outreach_messages where id = p_root_id;
  if not found or r.type <> 'initial' or r.status <> 'sent' or r.sent_at is null
     or r.replied_at is not null or r.bounced_at is not null then
    return null;
  end if;
  if not coalesce((select cp.followups_enabled from public.candidate_profiles cp where cp.user_id = r.user_id), false) then
    return null;
  end if;
  -- An open follow-up (draft, approved, sending) waits for the user first.
  if exists (select 1 from public.outreach_messages f
              where f.parent_message_id = r.id and f.status in ('draft', 'approved', 'sending')) then
    return null;
  end if;
  select coalesce(max(f.followup_step), 0) into v_step from public.outreach_messages f
   where f.parent_message_id = r.id;
  if v_step >= coalesce(array_length(p_days, 1), 0) or v_step >= 2 then return null; end if;
  select max(m.sent_at) into v_last from public.outreach_messages m
   where (m.id = r.id or m.parent_message_id = r.id) and m.status = 'sent';
  v_gap := p_days[v_step + 1] - coalesce(p_days[v_step], 0);
  return greatest(r.sent_at + make_interval(days => p_days[v_step + 1]),
                  coalesce(v_last, r.sent_at) + make_interval(days => greatest(v_gap, 1)));
end;
$$;

-- 3. First emails whose next follow-up is due: refreshes due_at on recent threads, then returns up to
--    p_limit due ones with what the follow-up writer needs. The writer (schedule-followups) then calls
--    create_followup_draft, which checks everything again; the unique index stops a double draft.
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
           r.subject, r.body, j.title, j.company_name, coalesce(c.full_name, ''), coalesce(p.full_name, '')
      from public.outreach_messages r
      join public.jobs j on j.id = r.job_id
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

-- 4. Write the follow-up draft and tell the user. Returns the new id, or null when the thread no longer
--    wants one (replied, bounced, turned off, the step was written already, the recipient is blocked).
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

  insert into public.outreach_messages (user_id, job_id, contact_id, type, parent_message_id, followup_step,
                                        subject, body, ai_flags)
  values (r.user_id, r.job_id, r.contact_id, 'followup', r.id, p_step, btrim(p_subject), p_body, p_ai_flags)
  on conflict do nothing
  returning id into v_id;
  if v_id is null then return null; end if;

  update public.outreach_messages set due_at = null where id = r.id;
  select j.company_name into v_company from public.jobs j where j.id = r.job_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (r.user_id, 'followup_ready', 'Follow-up ready',
          case when v_company is null then 'A follow-up to your email is ready for you to read and approve.'
               else 'A follow-up to your email about the role at ' || v_company || ' is ready for you to read and approve.' end,
          '/outreach/' || v_id);
  return v_id;
end;
$$;

-- 5. Approval: a follow-up in a thread that was replied to or bounced cannot be approved. Otherwise as 0020.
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
  if m.type = 'followup' and exists (
       select 1 from public.outreach_messages r
        where r.id = m.parent_message_id and (r.replied_at is not null or r.bounced_at is not null)) then
    raise exception 'thread_closed';
  end if;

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

-- 6. The send claim, as 0021, plus: a follow-up whose thread was replied to or bounced is cancelled; a
--    follow-up is not counted toward the monthly total; each claimed row returns the Message-IDs and the
--    Gmail thread of its thread, so the follow-up is threaded. The return type changes, so drop first.
drop function if exists public.claim_outreach_sends(int, jsonb, int, int, int, int);
create function public.claim_outreach_sends(
  p_limit int,
  p_plan_caps jsonb,
  p_default_cap int,
  p_min_spacing_minutes int,
  p_window_start_hour int,
  p_stuck_minutes int
) returns table (
  out_message_id uuid,
  out_user_id uuid,
  out_idempotency_key text,
  out_subject text,
  out_body text,
  out_to_email text,
  out_from_email text,
  out_from_name text,
  out_refresh_token_encrypted text,
  out_optout_token text,
  out_is_followup boolean,
  out_thread_id text,
  out_in_reply_to text,
  out_references text[]
) language plpgsql set search_path = public as $$
declare
  m public.outreach_messages;
  c public.contacts;
  g public.gmail_connections;
  root public.outreach_messages;
  v_plan text;
  v_caps jsonb;
  v_daily int;
  v_monthly int;
  v_own int;
  v_day_start timestamptz;
  v_day_count int;
  v_last timestamptz;
  v_users uuid[] := '{}';
  v_token text;
  v_name text;
  v_fail text;
  v_claimed int := 0;
  v_refs text[];
begin
  with stuck as (
    update public.outreach_messages
       set status = 'failed', error_code = 'send_unknown'
     where status = 'sending' and updated_at < now() - make_interval(mins => p_stuck_minutes)
    returning id, user_id
  )
  insert into public.notifications (user_id, type, title, body, link)
  select user_id, 'outreach_failed', 'An email may not have been sent',
         public.outreach_failure_text('send_unknown'), '/outreach/' || id
    from stuck;

  for m in
    select * from public.outreach_messages
     where status = 'approved' and approved_at is not null and scheduled_for <= now()
     order by scheduled_for
     limit greatest(p_limit, 0) * 5
     for update skip locked
  loop
    exit when v_claimed >= p_limit;
    continue when m.user_id = any(v_users);
    continue when not pg_try_advisory_xact_lock(hashtextextended('outreach_send:' || m.user_id::text, 0));

    root := null;
    if m.type = 'followup' then
      select * into root from public.outreach_messages where id = m.parent_message_id;
      if root.id is null or root.replied_at is not null or root.bounced_at is not null then
        update public.outreach_messages set status = 'cancelled', error_code = 'thread_closed' where id = m.id;
        continue;
      end if;
    end if;

    v_fail := null;
    select * into c from public.contacts where id = m.contact_id;
    select * into g from public.gmail_connections where user_id = m.user_id;
    select p.plan::text, p.full_name into v_plan, v_name from public.profiles p where p.id = m.user_id;
    v_caps := coalesce(p_plan_caps -> coalesce(v_plan, 'free'), '{}'::jsonb);
    select cp.daily_send_cap into v_own from public.candidate_profiles cp where cp.user_id = m.user_id;
    v_daily := least(coalesce(v_own, p_default_cap), coalesce((v_caps ->> 'daily')::int, 0));
    v_monthly := (v_caps ->> 'monthly')::int;

    if c.id is null or c.email_status <> 'valid'
       or exists (select 1 from public.suppression_list where email = lower(c.email))
       or exists (select 1 from public.user_do_not_contact where user_id = m.user_id and email = lower(c.email)) then
      v_fail := 'recipient_blocked';
    elsif g.user_id is null or g.revoked_at is not null then
      v_fail := 'gmail_not_connected';
    elsif v_daily <= 0 or v_monthly = 0 then
      v_fail := 'plan_no_sending';
    end if;

    if v_fail is not null then
      update public.outreach_messages set status = 'failed', error_code = v_fail where id = m.id;
      insert into public.notifications (user_id, type, title, body, link)
      values (m.user_id, 'outreach_failed', 'An email was not sent', public.outreach_failure_text(v_fail),
              '/outreach/' || m.id);
      continue;
    end if;

    -- Daily cap (UTC day): follow-ups count too.
    v_day_start := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
    select count(*) into v_day_count from public.outreach_messages
     where user_id = m.user_id
       and ((status = 'sent' and sent_at >= v_day_start) or status = 'sending');
    if v_day_count >= v_daily then
      update public.outreach_messages
         set scheduled_for = v_day_start + interval '1 day' + make_interval(hours => p_window_start_hour)
       where id = m.id;
      continue;
    end if;

    select max(case when status = 'sent' then sent_at else updated_at end) into v_last
      from public.outreach_messages
     where user_id = m.user_id and status in ('sent', 'sending');
    if v_last is not null and v_last + make_interval(mins => p_min_spacing_minutes) > now() then
      update public.outreach_messages
         set scheduled_for = v_last + make_interval(mins => p_min_spacing_minutes)
       where id = m.id;
      continue;
    end if;

    -- Monthly plan limit: first emails only (follow-ups are not counted, T39).
    if m.type = 'initial' and not public.consume_usage(m.user_id, 'outreach_sent', v_monthly) then
      update public.outreach_messages set status = 'failed', error_code = 'monthly_limit' where id = m.id;
      insert into public.notifications (user_id, type, title, body, link)
      values (m.user_id, 'outreach_failed', 'An email was not sent', public.outreach_failure_text('monthly_limit'),
              '/outreach/' || m.id);
      continue;
    end if;

    select t.token into v_token from public.optout_tokens t
     where t.message_id = m.id and t.used_at is null order by t.created_at limit 1;
    if v_token is null then
      v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      insert into public.optout_tokens (token, message_id) values (v_token, m.id);
    end if;

    update public.outreach_messages
       set status = 'sending', error_code = null, error_detail = null
     where id = m.id and status = 'approved';
    if not found then continue; end if;

    v_refs := null;
    if root.id is not null then
      select array_agg(x.rfc_message_id order by x.followup_step) into v_refs
        from public.outreach_messages x
       where (x.id = root.id or x.parent_message_id = root.id)
         and x.status = 'sent' and x.rfc_message_id is not null;
    end if;

    v_users := v_users || m.user_id;
    v_claimed := v_claimed + 1;
    out_message_id := m.id;
    out_user_id := m.user_id;
    out_idempotency_key := m.idempotency_key;
    out_subject := m.subject;
    out_body := m.body;
    out_to_email := lower(c.email);
    out_from_email := g.google_email;
    out_from_name := coalesce(v_name, '');
    out_refresh_token_encrypted := g.refresh_token_encrypted;
    out_optout_token := v_token;
    out_is_followup := m.type = 'followup';
    out_thread_id := root.gmail_thread_id;
    out_in_reply_to := v_refs[array_length(v_refs, 1)];
    out_references := coalesce(v_refs, '{}');
    return next;
  end loop;
end;
$$;

-- 7. Gmail accepted the email: also stores the Message-ID Doorstep wrote. Replaces the 4-argument version;
--    the new argument defaults to null so a send-outreach deployed before this migration keeps working.
drop function if exists public.complete_outreach_send(uuid, text, text, text);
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
  select j.company_name into v_company from public.jobs j where j.id = v_row.job_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'outreach_sent',
          case when v_row.type = 'followup' then 'Follow-up sent' else 'Email sent' end,
          case when v_company is null then 'Your email was sent from your Gmail.'
               else 'Your email about the role at ' || v_company || ' was sent from your Gmail.' end,
          '/outreach/' || v_row.id);
  return true;
end;
$$;

-- 8. Fail and release, as 0021, but a follow-up is not refunded (it was never counted).
create or replace function public.fail_outreach_send(p_id uuid, p_key text, p_code text, p_unknown boolean)
returns boolean language plpgsql set search_path = public as $$
declare v_row public.outreach_messages; v_claimed_at timestamptz;
begin
  if coalesce(btrim(p_code), '') = '' then raise exception 'invalid_code' using errcode = '22023'; end if;
  select updated_at into v_claimed_at from public.outreach_messages
   where id = p_id and idempotency_key = p_key and status = 'sending' for update;
  if not found then return false; end if;

  update public.outreach_messages
     set status = 'failed', error_code = case when p_unknown then 'send_unknown' else p_code end
   where id = p_id
  returning * into v_row;

  if not p_unknown and v_row.type = 'initial' then
    perform public.refund_usage(v_row.user_id, 'outreach_sent',
                                (date_trunc('month', v_claimed_at at time zone 'utc'))::date);
  end if;
  if p_code = 'gmail_auth' then
    update public.gmail_connections set revoked_at = now() where user_id = v_row.user_id and revoked_at is null;
  end if;

  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'outreach_failed',
          case when p_unknown then 'An email may not have been sent' else 'An email was not sent' end,
          public.outreach_failure_text(v_row.error_code), '/outreach/' || v_row.id);
  return true;
end;
$$;

create or replace function public.release_outreach_send(p_id uuid, p_key text, p_retry_minutes int)
returns boolean language plpgsql set search_path = public as $$
declare v_row public.outreach_messages; v_claimed_at timestamptz;
begin
  select updated_at into v_claimed_at from public.outreach_messages
   where id = p_id and idempotency_key = p_key and status = 'sending' for update;
  if not found then return false; end if;

  update public.outreach_messages
     set status = 'approved', scheduled_for = now() + make_interval(mins => greatest(p_retry_minutes, 1))
   where id = p_id
  returning * into v_row;
  if v_row.type = 'initial' then
    perform public.refund_usage(v_row.user_id, 'outreach_sent',
                                (date_trunc('month', v_claimed_at at time zone 'utc'))::date);
  end if;
  return true;
end;
$$;

-- 9. The user says the recipient replied (to any sent email of the thread). Every sent email of the thread
--    is marked, and every follow-up not yet sent is cancelled. Returns how many follow-ups were cancelled.
create or replace function public.mark_outreach_replied(p_user_id uuid, p_id uuid)
returns int language plpgsql set search_path = public as $$
declare m public.outreach_messages; v_root uuid; v_cancelled int;
begin
  select * into m from public.outreach_messages where id = p_id and user_id = p_user_id for update;
  if not found then raise exception 'not_found'; end if;
  if m.status <> 'sent' then raise exception 'invalid_transition'; end if;
  v_root := coalesce(m.parent_message_id, m.id);

  update public.outreach_messages set replied_at = coalesce(replied_at, now()), due_at = null
   where (id = v_root or parent_message_id = v_root) and user_id = p_user_id and status = 'sent';
  update public.outreach_messages set status = 'cancelled', error_code = 'thread_replied', due_at = null
   where parent_message_id = v_root and user_id = p_user_id and status in ('draft', 'approved');
  get diagnostics v_cancelled = row_count;
  return v_cancelled;
end;
$$;

-- 10. The user says the email bounced. The address goes on the global suppression list (reason bounce), the
--     contact is marked invalid wherever it is stored, follow-ups of the thread not yet sent are cancelled,
--     and a company left without a valid contact is queued for a new lookup (the next contact).
create or replace function public.mark_outreach_bounced(p_user_id uuid, p_id uuid)
returns int language plpgsql set search_path = public as $$
declare m public.outreach_messages; v_root uuid; v_email text; v_cancelled int;
begin
  select * into m from public.outreach_messages where id = p_id and user_id = p_user_id for update;
  if not found then raise exception 'not_found'; end if;
  if m.status <> 'sent' then raise exception 'invalid_transition'; end if;
  v_root := coalesce(m.parent_message_id, m.id);
  select lower(ct.email) into v_email from public.contacts ct where ct.id = m.contact_id;

  update public.outreach_messages set bounced_at = coalesce(bounced_at, now()), due_at = null
   where id in (m.id, v_root);
  update public.outreach_messages set status = 'cancelled', error_code = 'recipient_bounced', due_at = null
   where parent_message_id = v_root and user_id = p_user_id and status in ('draft', 'approved');
  get diagnostics v_cancelled = row_count;

  if v_email is not null then
    insert into public.suppression_list (email, reason, source) values (v_email, 'bounce', 'user_marked')
    on conflict (email) do nothing;
    update public.contacts set email_status = 'invalid' where lower(email) = v_email;
    update public.companies co
       set contact_lookup_status = 'pending', contact_looked_up_at = null, contact_lookup_claimed_at = null
     where co.id in (select ct.company_id from public.contacts ct where lower(ct.email) = v_email)
       and not exists (select 1 from public.contacts v where v.company_id = co.id and v.email_status = 'valid');
  end if;
  return v_cancelled;
end;
$$;

revoke all on function public.outreach_next_followup_due(uuid, int[]) from public, anon, authenticated;
revoke all on function public.claim_due_followups(int[], int) from public, anon, authenticated;
revoke all on function public.create_followup_draft(uuid, int, text, text, jsonb, int[]) from public, anon, authenticated;
revoke all on function public.approve_outreach(uuid, uuid, int, int, int) from public, anon, authenticated;
revoke all on function public.claim_outreach_sends(int, jsonb, int, int, int, int) from public, anon, authenticated;
revoke all on function public.complete_outreach_send(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.fail_outreach_send(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.release_outreach_send(uuid, text, int) from public, anon, authenticated;
revoke all on function public.mark_outreach_replied(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_outreach_bounced(uuid, uuid) from public, anon, authenticated;
grant execute on function public.outreach_next_followup_due(uuid, int[]) to service_role;
grant execute on function public.claim_due_followups(int[], int) to service_role;
grant execute on function public.create_followup_draft(uuid, int, text, text, jsonb, int[]) to service_role;
grant execute on function public.approve_outreach(uuid, uuid, int, int, int) to service_role;
grant execute on function public.claim_outreach_sends(int, jsonb, int, int, int, int) to service_role;
grant execute on function public.complete_outreach_send(uuid, text, text, text, text) to service_role;
grant execute on function public.fail_outreach_send(uuid, text, text, boolean) to service_role;
grant execute on function public.release_outreach_send(uuid, text, int) to service_role;
grant execute on function public.mark_outreach_replied(uuid, uuid) to service_role;
grant execute on function public.mark_outreach_bounced(uuid, uuid) to service_role;
