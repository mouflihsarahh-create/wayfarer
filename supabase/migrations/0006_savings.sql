-- Plan d'épargne voyage: each traveller's savings are private (own row only);
-- the group only sees a status (ready / on track / behind / not started), never amounts.

create table if not exists public.savings (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target numeric(10, 2) not null check (target >= 0 and target <= 100000),
  saved numeric(10, 2) not null default 0 check (saved >= 0 and saved <= 100000),
  payday smallint not null default 1 check (payday between 1 and 28),
  deadline date not null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
alter table public.savings enable row level security;
create index if not exists savings_user_idx on public.savings (user_id);

create policy "savings: read own" on public.savings for select to authenticated
  using (user_id = (select auth.uid()));
create policy "savings: create own on a plus trip" on public.savings for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_trip_member(trip_id) and private.trip_is_plus(trip_id));
create policy "savings: update own" on public.savings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.trip_is_plus(trip_id));
create policy "savings: delete own" on public.savings for delete to authenticated
  using (user_id = (select auth.uid()));
revoke update on public.savings from authenticated, anon;
grant update (target, saved, payday, deadline, updated_at) on public.savings to authenticated;

-- Where each member stands, without any amount.
create or replace function public.savings_progress(t uuid)
returns table (person_id text, state text)
language sql stable security definer set search_path = '' as $$
  select m.person_id,
    case
      when s.user_id is null then 'none'
      when s.saved >= s.target then 'ready'
      when s.saved + 1 >= s.target * least(1, greatest(0,
             extract(epoch from (now() - s.started_at)) / nullif(extract(epoch from (s.deadline::timestamptz - s.started_at)), 0))) then 'ontrack'
      else 'behind'
    end
  from public.trip_members m
  left join public.savings s on s.trip_id = m.trip_id and s.user_id = m.user_id
  where m.trip_id = t and m.person_id is not null and private.is_trip_member(t);
$$;
revoke execute on function public.savings_progress(uuid) from public, anon;
grant execute on function public.savings_progress(uuid) to authenticated;
