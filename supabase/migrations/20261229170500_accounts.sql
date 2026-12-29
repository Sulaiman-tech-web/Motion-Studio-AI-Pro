-- Credits -------------------------------------------------------------------
-- Clients can read their own balance, but only the functions below can change it.

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  credits integer not null default 300 check (credits >= 0)
);

create table public.ai_prices (
  kind text primary key,
  credits integer not null check (credits > 0)
);

insert into public.ai_prices (kind, credits) values
  ('brief', 2),
  ('storyboard', 3),
  ('voice', 10),
  ('image_fast', 11),
  ('image_balanced', 15),
  ('image_quality', 23),
  ('image_max', 33);

create table public.generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null references public.ai_prices (kind),
  credits integer not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'refunded')),
  created_at timestamptz not null default now()
);
create index generations_user_status_idx on public.generations (user_id, status, created_at);
create index generations_kind_idx on public.generations (kind);

-- Projects ------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  data jsonb not null check (octet_length(data::text) <= 2000000),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

-- Access --------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.ai_prices enable row level security;
alter table public.generations enable row level security;
alter table public.projects enable row level security;

revoke all on public.profiles, public.ai_prices, public.generations, public.projects from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.projects to authenticated;

create policy "Users read their own profile" on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Users manage their own projects" on public.projects
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ai_prices and generations have no policies on purpose: a user who could read the id of a running
-- generation could refund it while the AI is still working.

-- Functions -----------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Takes the credits before the AI is called, so parallel requests cannot overspend
create function public.start_generation(p_kind text) returns uuid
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

  insert into public.generations (user_id, kind, credits)
  values (v_user, p_kind, v_price) returning id into v_id;
  return v_id;
end;
$$;

-- Keeps the credits, or returns them when the AI failed. False when it was already settled.
create function public.finish_generation(p_id uuid, p_success boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_credits integer;
begin
  perform 1 from public.profiles where user_id = v_user for update;

  update public.generations
  set status = case when p_success then 'done' else 'refunded' end
  where id = p_id and user_id = v_user and status = 'pending'
  returning credits into v_credits;
  if not found then
    return false;
  end if;
  if not p_success then
    update public.profiles set credits = credits + v_credits where user_id = v_user;
  end if;
  return true;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.start_generation(text) from public, anon;
revoke execute on function public.finish_generation(uuid, boolean) from public, anon;
grant execute on function public.start_generation(text) to authenticated;
grant execute on function public.finish_generation(uuid, boolean) to authenticated;

-- Media ---------------------------------------------------------------------
-- Files are stored as <user id>/<media id>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['image/*', 'video/*', 'audio/*']);

create policy "Users read their own media" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users add their own media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
