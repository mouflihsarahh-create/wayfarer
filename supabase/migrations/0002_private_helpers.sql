-- Internal helpers used by policies live outside the API-exposed schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
alter function public.is_trip_member(uuid) set schema private;
alter function public.has_active_plus(uuid) set schema private;
alter function public.trip_is_plus(uuid) set schema private;

create or replace function private.trip_is_plus(t uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trips tr
    where tr.id = t and ((tr.plus_until is not null and tr.plus_until > now()) or private.has_active_plus(tr.owner_id))
  );
$$;

create or replace function public.create_trip(trip_name text, trip_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); t uuid;
begin
  if me is null then raise exception 'sign in first'; end if;
  if not private.has_active_plus(me) and exists (
       select 1 from public.trips where owner_id = me and (plus_until is null or plus_until < now())) then
    raise exception 'free plan: one unpaid trip at a time';
  end if;
  insert into public.trips (owner_id, name, data) values (me, left(coalesce(trip_name, 'Notre voyage'), 80), trip_data)
  returning id into t;
  insert into public.trip_members (trip_id, user_id, role) values (t, me, 'owner');
  return t;
end $$;

create or replace function public.create_invite(t uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if not private.is_trip_member(t) then raise exception 'not a member'; end if;
  insert into public.trip_invites (trip_id, created_by)
  values (t, (select auth.uid()))
  returning code into c;
  return c;
end $$;

create or replace function public.my_plus_status()
returns table (subscribed boolean, plan text, current_period_end timestamptz)
language sql stable security definer set search_path = '' as $$
  select private.has_active_plus((select auth.uid())),
         (select s.plan from public.subscriptions s where s.user_id = (select auth.uid())),
         (select s.current_period_end from public.subscriptions s where s.user_id = (select auth.uid()));
$$;
revoke execute on function public.my_plus_status() from public, anon;
grant execute on function public.my_plus_status() to authenticated;

create or replace function public.trip_plus(t uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_trip_member(t) and private.trip_is_plus(t);
$$;
revoke execute on function public.trip_plus(uuid) from public, anon;
grant execute on function public.trip_plus(uuid) to authenticated;
