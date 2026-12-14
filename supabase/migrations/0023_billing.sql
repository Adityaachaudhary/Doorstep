-- Part 23: Stripe billing (task T25, PRD 7.8, Architecture.md 5.9, rules.md section 7).
-- The subscriptions, usage_counters and webhook_events tables exist since 0006 (RLS in 0007). This adds the
-- two writes billing needs, both service role only. Safe to run more than once.

-- 1. Remember the Stripe customer made for a user before their first Checkout. Returns the customer id
--    stored for the user, which is the existing one if two requests raced.
create or replace function public.ensure_stripe_customer(p_user_id uuid, p_customer_id text)
returns text language plpgsql set search_path = public as $$
declare v_customer text;
begin
  if coalesce(btrim(p_customer_id), '') = '' then raise exception 'invalid_customer' using errcode = '22023'; end if;
  insert into public.subscriptions (user_id, stripe_customer_id)
  values (p_user_id, p_customer_id)
  on conflict (user_id) do nothing;
  select stripe_customer_id into v_customer from public.subscriptions where user_id = p_user_id;
  return v_customer;
end;
$$;

-- 2. Apply a Stripe webhook event, in one transaction. The event id goes into webhook_events first: a
--    replayed event returns 'duplicate' and changes nothing. The caller passes the subscription as Stripe
--    reports it now (fetched again, not taken from the event), so events arriving out of order still end
--    in the current state. If anything fails, the whole transaction rolls back, the event id is not kept,
--    and Stripe's retry processes it again.
--    The plan the app uses (profiles.plan) is the paid plan only while the subscription is active or
--    trialing. Any other status keeps the user on Free limits: a failed payment restricts the account, and
--    nothing is deleted. Returns 'duplicate', 'unknown_customer', 'stale' or 'applied'.
create or replace function public.apply_stripe_subscription(
  p_event_id text,
  p_event_type text,
  p_customer_id text,
  p_subscription_id text,
  p_plan public.plan_tier,
  p_status public.subscription_status,
  p_period_end timestamptz
) returns text language plpgsql set search_path = public as $$
declare
  v_sub public.subscriptions;
  v_effective public.plan_tier;
  v_before public.subscription_status;
begin
  if coalesce(btrim(p_event_id), '') = '' then raise exception 'invalid_event' using errcode = '22023'; end if;

  insert into public.webhook_events (id, type) values (p_event_id, p_event_type)
  on conflict (id) do nothing;
  if not found then return 'duplicate'; end if;

  select * into v_sub from public.subscriptions where stripe_customer_id = p_customer_id for update;
  if not found then return 'unknown_customer'; end if;

  -- An older subscription of the same customer ending must not undo a newer one.
  if v_sub.stripe_subscription_id is not null and v_sub.stripe_subscription_id <> p_subscription_id
     and v_sub.status in ('active', 'trialing') and p_status not in ('active', 'trialing') then
    return 'stale';
  end if;

  v_before := v_sub.status;
  update public.subscriptions
     set stripe_subscription_id = p_subscription_id,
         plan = p_plan,
         status = p_status,
         current_period_end = p_period_end
   where user_id = v_sub.user_id;

  v_effective := case when p_status in ('active', 'trialing') then p_plan else 'free' end;
  update public.profiles set plan = v_effective where id = v_sub.user_id and plan is distinct from v_effective;

  if p_status = 'past_due' and v_before is distinct from 'past_due' then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_sub.user_id, 'billing_payment_failed', 'Your payment did not go through',
            'Your account uses Free limits until the payment is fixed. Nothing has been deleted. Update your payment details in Billing.',
            '/billing');
  elsif p_status in ('active', 'trialing') and v_before = 'past_due' then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_sub.user_id, 'billing_restored', 'Your payment went through',
            'Your plan limits are back.', '/billing');
  end if;
  return 'applied';
end;
$$;

revoke all on function public.ensure_stripe_customer(uuid, text) from public, anon, authenticated;
revoke all on function public.apply_stripe_subscription(text, text, text, text, public.plan_tier, public.subscription_status, timestamptz)
  from public, anon, authenticated;
grant execute on function public.ensure_stripe_customer(uuid, text) to service_role;
grant execute on function public.apply_stripe_subscription(text, text, text, text, public.plan_tier, public.subscription_status, timestamptz)
  to service_role;
