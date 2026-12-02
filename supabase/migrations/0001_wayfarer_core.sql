-- Wayfarer: accounts, shared trips, members, invitations, Plus entitlements, receipts.
-- Every table has RLS on. Money-related rows (subscriptions, payments, trips.plus_until)
-- are written only by the Stripe webhook (service role), never by the browser.

-- ---------- Profiles ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Subscriptions (one row per paying user) ----------
create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  status text not null,                       -- Stripe status: active, trialing, past_due, canceled…
  stripe_customer_id text,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;

-- ---------- Trips ----------
create table public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'Notre voyage' check (char_length(name) <= 80),
  data jsonb not null,                        -- the whole trip state (dates, budget, bags, expenses…)
  version integer not null default 1,         -- optimistic concurrency for live sync
  plus_until timestamptz,                     -- set by a "Pass voyage" purchase
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trips enable row level security;
create index trips_owner_idx on public.trips (owner_id);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  person_id text,                             -- which traveller of the trip this account is
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
alter table public.trip_members enable row level security;
create index trip_members_user_idx on public.trip_members (user_id);

create table public.trip_invites (
  code text primary key default encode(extensions.gen_random_bytes(8), 'hex'),
  trip_id uuid not null references public.trips (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days'
);
alter table public.trip_invites enable row level security;
create index trip_invites_trip_idx on public.trip_invites (trip_id);
create index trip_invites_created_by_idx on public.trip_invites (created_by);

-- ---------- Payments log (passes and subscription checkouts) ----------
create table public.payments (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  trip_id uuid references public.trips (id) on delete set null,
  kind text not null check (kind in ('pass', 'monthly', 'yearly')),
  amount_cents integer not null,
  currency text not null default 'eur',
  stripe_session_id text unique not null,
  created_at timestamptz not null default now()
);
alter table public.payments enable row level security;
create index payments_user_idx on public.payments (user_id);
create index payments_trip_idx on public.payments (trip_id);

-- ---------- Helpers ----------
create or replace function public.is_trip_member(t uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members m where m.trip_id = t and m.user_id = (select auth.uid()));
$$;

create or replace function public.has_active_plus(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s
    where s.user_id = u and s.status in ('active', 'trialing')
      and (s.current_period_end is null or s.current_period_end > now())
  );
$$;

-- A trip is Plus when its owner subscribes, or a pass covers it.
create or replace function public.trip_is_plus(t uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trips tr
    where tr.id = t and ((tr.plus_until is not null and tr.plus_until > now()) or public.has_active_plus(tr.owner_id))
  );
$$;

-- Trips are created through this function: it applies the quota and makes the owner a member.
create or replace function public.create_trip(trip_name text, trip_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); t uuid;
begin
  if me is null then raise exception 'sign in first'; end if;
  -- Without a subscription, only one unpaid trip at a time (the one about to get a pass).
  if not public.has_active_plus(me) and exists (
       select 1 from public.trips where owner_id = me and (plus_until is null or plus_until < now())) then
    raise exception 'free plan: one unpaid trip at a time';
  end if;
  insert into public.trips (owner_id, name, data) values (me, left(coalesce(trip_name, 'Notre voyage'), 80), trip_data)
  returning id into t;
  insert into public.trip_members (trip_id, user_id, role) values (t, me, 'owner');
  return t;
end $$;

-- Bump version + timestamp on every save.
create or replace function public.touch_trip()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
create trigger on_trip_updated before update on public.trips for each row execute function public.touch_trip();

-- Invitations: a member creates a code, anyone signed in redeems it.
create or replace function public.create_invite(t uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not public.is_trip_member(t) then raise exception 'not a member'; end if;
  insert into public.trip_invites (trip_id, created_by)
  values (t, (select auth.uid()))
  returning code into c;
  return c;
end $$;

create or replace function public.join_trip(invite_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if (select auth.uid()) is null then raise exception 'sign in first'; end if;
  select i.trip_id into t from public.trip_invites i where i.code = invite_code and i.expires_at > now();
  if t is null then raise exception 'invalid or expired invite'; end if;
  insert into public.trip_members (trip_id, user_id) values (t, (select auth.uid()))
  on conflict do nothing;
  return t;
end $$;


-- ---------- Policies ----------
create policy "profiles: read self and trip mates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or exists (
    select 1 from public.trip_members a join public.trip_members b on a.trip_id = b.trip_id
    where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
create policy "profiles: update self" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "subscriptions: read own" on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "payments: read own" on public.payments for select to authenticated
  using (user_id = (select auth.uid()));

create policy "trips: members read" on public.trips for select to authenticated
  using (public.is_trip_member(id));
-- Sync (writes) only while the trip is Plus.
create policy "trips: members write when plus" on public.trips for update to authenticated
  using (public.is_trip_member(id) and public.trip_is_plus(id))
  with check (public.is_trip_member(id));
create policy "trips: owner deletes" on public.trips for delete to authenticated
  using (owner_id = (select auth.uid()));
-- The browser may only change name/data; owner, plus_until, version are server-side.
revoke insert, update on public.trips from authenticated, anon;
grant update (name, data) on public.trips to authenticated;

create policy "members: read trip mates" on public.trip_members for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "members: pick own traveller" on public.trip_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "members: leave or owner removes" on public.trip_members for delete to authenticated
  using (user_id = (select auth.uid()) or exists (
    select 1 from public.trips t where t.id = trip_id and t.owner_id = (select auth.uid())));
revoke insert, update on public.trip_members from authenticated, anon;
grant update (person_id) on public.trip_members to authenticated;

revoke execute on function public.create_trip(text, jsonb) from public, anon;
revoke execute on function public.create_invite(uuid) from public, anon;
revoke execute on function public.join_trip(text) from public, anon;
grant execute on function public.create_trip(text, jsonb) to authenticated;
grant execute on function public.create_invite(uuid) to authenticated;
-- Trigger-only and internal helpers are not callable through the API by anonymous users.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.touch_trip() from public, anon, authenticated;
revoke execute on function public.is_trip_member(uuid) from public, anon;
revoke execute on function public.has_active_plus(uuid) from public, anon;
revoke execute on function public.trip_is_plus(uuid) from public, anon;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.has_active_plus(uuid) to authenticated;
grant execute on function public.trip_is_plus(uuid) to authenticated;
grant execute on function public.join_trip(text) to authenticated;

-- ---------- Live sync ----------
alter publication supabase_realtime add table public.trips;

-- ---------- Receipts (private bucket, path = <trip id>/<file>) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']);

create policy "receipts: members read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
create policy "receipts: members upload on plus trips" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts'
    and public.is_trip_member(((storage.foldername(name))[1])::uuid)
    and public.trip_is_plus(((storage.foldername(name))[1])::uuid));
create policy "receipts: members delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
