-- Part 13: atomic plan-limit check and count (task T11, first used by the ATS check).
-- Adds one to this month's counter only while it is below p_limit (null means unlimited) and says whether
-- it did. The row lock taken by the update makes two parallel requests unable to pass the same last slot.
-- Service role only, like the other functions (0008): server code passes the user id it has verified.
create function public.consume_usage(p_user_id uuid, p_metric text, p_limit int)
returns boolean language plpgsql set search_path = public as $$
declare
  v_period date := (date_trunc('month', now() at time zone 'utc'))::date;
  v_count int;
begin
  insert into public.usage_counters (user_id, metric, period_start, count)
  values (p_user_id, p_metric, v_period, 0)
  on conflict (user_id, metric, period_start) do nothing;

  update public.usage_counters
     set count = count + 1
   where user_id = p_user_id
     and metric = p_metric
     and period_start = v_period
     and (p_limit is null or count < p_limit)
  returning count into v_count;

  return v_count is not null;
end;
$$;

revoke all on function public.consume_usage(uuid, text, int) from public, anon, authenticated;
grant execute on function public.consume_usage(uuid, text, int) to service_role;
