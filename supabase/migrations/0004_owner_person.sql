-- The creator is linked to the traveller they had selected ("Vous êtes"), so reminders reach them too.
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
  insert into public.trip_members (trip_id, user_id, role, person_id)
  values (t, me, 'owner', nullif(left(trip_data ->> 'me', 64), ''));
  return t;
end $$;

update public.trip_members m set person_id = nullif(left(t.data ->> 'me', 64), '')
from public.trips t
where m.trip_id = t.id and m.role = 'owner' and m.person_id is null;
