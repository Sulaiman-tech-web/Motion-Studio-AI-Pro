-- Caps what all users together can spend per day (UTC), so that many new accounts cannot run up the AI bill.
-- 4500 credits is 300 images of balanced quality.

create index generations_created_at_idx on public.generations (created_at);

create or replace function public.start_generation(p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_price integer;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select credits into v_price from public.ai_prices where kind = p_kind;
  if v_price is null then
    raise exception 'unknown_kind' using errcode = '22023';
  end if;

  -- Lock the balance first: every credit change of this user happens one at a time
  perform 1 from public.profiles where user_id = v_user for update;

  -- Return credits of requests the server never finished, for example after a crash
  with expired as (
    update public.generations set status = 'refunded'
    where user_id = v_user and status = 'pending' and created_at < now() - interval '10 minutes'
    returning credits
  )
  update public.profiles
  set credits = credits + (select coalesce(sum(expired.credits), 0) from expired)
  where user_id = v_user;

  update public.profiles set credits = credits - v_price
  where user_id = v_user and credits >= v_price;
  if not found then
    raise exception 'insufficient_credits' using errcode = 'P0001';
  end if;

  -- One request at a time, so parallel requests cannot pass the daily limit together
  perform pg_advisory_xact_lock(hashtext('ai_daily_limit'));
  if v_price + (
    select coalesce(sum(credits), 0) from public.generations
    where created_at >= date_trunc('day', now(), 'UTC') and status <> 'refunded'
  ) > 4500 then
    raise exception 'daily_limit' using errcode = 'P0001';
  end if;

  insert into public.generations (user_id, kind, credits)
  values (v_user, p_kind, v_price) returning id into v_id;
  return v_id;
end;
$$;
