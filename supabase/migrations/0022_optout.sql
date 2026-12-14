-- Part 22: Recipient opt-out (task T23, PRD 7.6, appflow.md 10.3, Architecture.md 5.7).
-- A recipient opens the link from an email footer and confirms. The address goes on the global suppression
-- list, so no Doorstep user can email it again, and every email to it that is still waiting is cancelled.
-- Safe to run more than once: every statement checks or replaces what it creates.

-- 1. Confirm an opt-out by token, in one transaction. Returns whether the token was known; the public page
--    shows the same answer either way, so it reveals nothing. Using a token again changes nothing new but
--    still cancels anything queued to the address since.
create or replace function public.confirm_optout(p_token text)
returns boolean language plpgsql set search_path = public as $$
declare v_email text;
begin
  if p_token is null or length(p_token) < 16 or length(p_token) > 200 then return false; end if;

  select lower(c.email) into v_email
    from public.optout_tokens t
    join public.outreach_messages m on m.id = t.message_id
    join public.contacts c on c.id = m.contact_id
   where t.token = p_token
   for update of t;
  if v_email is null then return false; end if;

  insert into public.suppression_list (email, reason, source)
  values (v_email, 'opt_out', 'optout_page')
  on conflict (email) do nothing;

  update public.optout_tokens set used_at = coalesce(used_at, now()) where token = p_token;

  -- Drafts and approved emails to this address, from any user. An email already in 'sending' was handed to
  -- Gmail before the opt-out and cannot be called back.
  with cancelled as (
    update public.outreach_messages m
       set status = 'cancelled', scheduled_for = null, error_code = 'recipient_opted_out'
      from public.contacts c
     where c.id = m.contact_id and lower(c.email) = v_email and m.status in ('draft', 'approved')
    returning m.id, m.user_id
  )
  insert into public.notifications (user_id, type, title, body, link)
  select user_id, 'outreach_cancelled', 'An email was cancelled',
         'The recipient asked not to be contacted through Doorstep, so this email will not be sent.',
         '/outreach/' || id
    from cancelled;

  return true;
end;
$$;

-- 2. A suppressed address can never be queued: whatever path moves an email to approved or sending, the
--    database refuses it. (create_outreach_draft, approve_outreach and claim_outreach_sends also check.)
create or replace function public.block_suppressed_outreach()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status in ('approved', 'sending')
     and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and exists (
       select 1 from public.contacts c
         join public.suppression_list s on s.email = lower(c.email)
        where c.id = new.contact_id) then
    raise exception 'email_blocked';
  end if;
  return new;
end;
$$;

drop trigger if exists outreach_messages_block_suppressed on public.outreach_messages;
create trigger outreach_messages_block_suppressed
  before insert or update of status on public.outreach_messages
  for each row execute function public.block_suppressed_outreach();

revoke all on function public.confirm_optout(text) from public, anon, authenticated;
revoke all on function public.block_suppressed_outreach() from public, anon, authenticated;
grant execute on function public.confirm_optout(text) to service_role;
