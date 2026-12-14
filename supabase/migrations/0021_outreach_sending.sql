-- Part 21: Sending engine (task T22, Architecture.md 5.7, rules.md section 9, appflow.md 10).
-- The send-outreach Edge Function calls these with the service role key. Every rule is checked again in the
-- database at claim time, so a send never relies on what the web app checked at approval.
-- Safe to run more than once: every statement checks or replaces what it creates.

-- 1. The old claim (0008) moved rows to 'sending' without any check. Replaced by claim_outreach_sends.
drop function if exists public.claim_due_outreach(int);

-- Notification for a failed send. Wording per reason; nothing about the recipient's address.
create or replace function public.outreach_failure_text(p_code text)
returns text language sql immutable set search_path = public as $$
  select case p_code
    when 'send_unknown' then 'We could not confirm whether Gmail sent it. Check the Sent folder in your Gmail before you try again.'
    when 'gmail_auth' then 'Your Gmail connection stopped working. Nothing was sent. Reconnect Gmail in Settings, then try again.'
    when 'gmail_not_connected' then 'Gmail was not connected when it was due. Nothing was sent. Connect Gmail in Settings, then try again.'
    when 'recipient_blocked' then 'This address can no longer be contacted. Nothing was sent.'
    when 'plan_no_sending' then 'Your plan does not include sending. Nothing was sent.'
    when 'monthly_limit' then 'You reached this month''s sending limit. Nothing was sent.'
    else 'Nothing was sent. You can try again.'
  end;
$$;

-- 2. Claim due approved emails, at most one per user per call, after re-checking every rule:
--    approval, recipient status and both do-not-contact lists, active Gmail connection, plan, daily cap,
--    minimum spacing and the monthly plan limit (counted here, refunded when nothing was sent).
--    A row that fails a check that will not pass later is failed with a reason; a row held back by the daily
--    cap or spacing gets a later scheduled_for and stays approved. 'approved' -> 'sending' is a
--    compare-and-set, and a per-user advisory lock stops two parallel calls from passing the same cap slot.
--    Rows left in 'sending' longer than p_stuck_minutes are failed as send_unknown: the outcome is unknown,
--    so they are never sent again automatically.
--    p_plan_caps: {"free": {"daily": 0, "monthly": 0}, "starter": {"daily": 10, "monthly": 60}, ...};
--    a null monthly means unlimited.
create or replace function public.claim_outreach_sends(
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
  out_optout_token text
) language plpgsql set search_path = public as $$
declare
  m public.outreach_messages;
  c public.contacts;
  g public.gmail_connections;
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
begin
  -- Unknown outcome: never retried (rules.md section 9).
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
    -- Another call is working on this user: leave the row for the next call (no waiting, no deadlock).
    continue when not pg_try_advisory_xact_lock(hashtextextended('outreach_send:' || m.user_id::text, 0));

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

    -- Daily cap (UTC day, as in approve_outreach): full -> next day's window, stays approved.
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

    -- Minimum spacing after the user's last send: too soon -> later, stays approved.
    select max(case when status = 'sent' then sent_at else updated_at end) into v_last
      from public.outreach_messages
     where user_id = m.user_id and status in ('sent', 'sending');
    if v_last is not null and v_last + make_interval(mins => p_min_spacing_minutes) > now() then
      update public.outreach_messages
         set scheduled_for = v_last + make_interval(mins => p_min_spacing_minutes)
       where id = m.id;
      continue;
    end if;

    -- Monthly plan limit, counted now and refunded if nothing was sent.
    if not public.consume_usage(m.user_id, 'outreach_sent', v_monthly) then
      update public.outreach_messages set status = 'failed', error_code = 'monthly_limit' where id = m.id;
      insert into public.notifications (user_id, type, title, body, link)
      values (m.user_id, 'outreach_failed', 'An email was not sent', public.outreach_failure_text('monthly_limit'),
              '/outreach/' || m.id);
      continue;
    end if;

    -- One opt-out token per message, reused if a retried message is sent again.
    select t.token into v_token from public.optout_tokens t
     where t.message_id = m.id and t.used_at is null order by t.created_at limit 1;
    if v_token is null then
      v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      insert into public.optout_tokens (token, message_id) values (v_token, m.id);
    end if;

    -- Compare-and-set: only a row that is still approved moves to sending.
    update public.outreach_messages
       set status = 'sending', error_code = null, error_detail = null
     where id = m.id and status = 'approved';
    if not found then continue; end if;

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
    return next;
  end loop;
end;
$$;

-- 3. Gmail accepted the email: sending -> sent. Matched on id and idempotency key, so a late or repeated
--    call changes nothing. Returns whether it changed the row.
create or replace function public.complete_outreach_send(
  p_id uuid,
  p_key text,
  p_gmail_message_id text,
  p_gmail_thread_id text
) returns boolean language plpgsql set search_path = public as $$
declare v_row public.outreach_messages; v_company text;
begin
  update public.outreach_messages
     set status = 'sent', sent_at = now(), gmail_message_id = p_gmail_message_id,
         gmail_thread_id = p_gmail_thread_id, error_code = null, error_detail = null
   where id = p_id and idempotency_key = p_key and status = 'sending'
  returning * into v_row;
  if not found then return false; end if;

  select j.company_name into v_company from public.jobs j where j.id = v_row.job_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (v_row.user_id, 'outreach_sent', 'Email sent',
          case when v_company is null then 'Your email was sent from your Gmail.'
               else 'Your email about the role at ' || v_company || ' was sent from your Gmail.' end,
          '/outreach/' || v_row.id);
  return true;
end;
$$;

-- 4. The send failed: sending -> failed with a reason code. p_unknown is true when Gmail may have sent it
--    (timeout, network error, server error): the count stays and the user is told to check Gmail first.
--    Otherwise nothing was sent and the count is refunded. gmail_auth also marks the connection revoked, so
--    the user is asked to reconnect and no other email is tried with the dead token.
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

  if not p_unknown then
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

-- 5. Nothing was sent and the cause is temporary (Google unreachable before sending, Gmail rate limit):
--    sending -> approved, tried again after p_retry_minutes, count refunded.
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
  perform public.refund_usage(v_row.user_id, 'outreach_sent',
                              (date_trunc('month', v_claimed_at at time zone 'utc'))::date);
  return true;
end;
$$;

-- 6. The user chooses to retry a failed email (appflow.md 10.1: failed -> draft). It is approved again from
--    the editor, which runs every check again. Never automatic.
create or replace function public.retry_outreach(p_user_id uuid, p_id uuid)
returns public.outreach_messages language plpgsql set search_path = public as $$
declare v_row public.outreach_messages;
begin
  update public.outreach_messages
     set status = 'draft', approved_at = null, scheduled_for = null, error_code = null, error_detail = null
   where id = p_id and user_id = p_user_id and status = 'failed'
  returning * into v_row;
  if not found then raise exception 'invalid_transition'; end if;
  return v_row;
end;
$$;

revoke all on function public.outreach_failure_text(text) from public, anon, authenticated;
revoke all on function public.claim_outreach_sends(int, jsonb, int, int, int, int) from public, anon, authenticated;
revoke all on function public.complete_outreach_send(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.fail_outreach_send(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.release_outreach_send(uuid, text, int) from public, anon, authenticated;
revoke all on function public.retry_outreach(uuid, uuid) from public, anon, authenticated;
grant execute on function public.outreach_failure_text(text) to service_role;
grant execute on function public.claim_outreach_sends(int, jsonb, int, int, int, int) to service_role;
grant execute on function public.complete_outreach_send(uuid, text, text, text) to service_role;
grant execute on function public.fail_outreach_send(uuid, text, text, boolean) to service_role;
grant execute on function public.release_outreach_send(uuid, text, int) to service_role;
grant execute on function public.retry_outreach(uuid, uuid) to service_role;
