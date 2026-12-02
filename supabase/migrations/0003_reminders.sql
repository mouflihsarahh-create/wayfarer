-- Reminders: e-mail preference, a log for rate limiting, and a daily schedule.

alter table public.profiles add column if not exists email_reminders boolean not null default true;
revoke update on public.profiles from authenticated, anon;
grant update (display_name, email_reminders) on public.profiles to authenticated;

-- One row per e-mail sent: keeps reminders to at most one per person per trip every 2 days.
create table if not exists public.reminder_log (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('daily', 'nudge')),
  sent_by uuid references auth.users (id) on delete set null,
  sent_at timestamptz not null default now()
);
alter table public.reminder_log enable row level security;
create index if not exists reminder_log_lookup on public.reminder_log (trip_id, user_id, sent_at desc);
create index if not exists reminder_log_user_idx on public.reminder_log (user_id);
create index if not exists reminder_log_sent_by_idx on public.reminder_log (sent_by);
-- No policies: only the server function (service role) reads and writes it.

-- A random token the scheduler presents to the reminders function.
create table if not exists private.app_settings (key text primary key, value text not null);
revoke all on private.app_settings from public, anon, authenticated;
insert into private.app_settings (key, value)
values ('cron_token', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

create or replace function public.verify_cron_token(t text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.app_settings where key = 'cron_token' and value = t);
$$;
revoke execute on function public.verify_cron_token(text) from public, anon, authenticated;
grant execute on function public.verify_cron_token(text) to service_role;

-- Daily at 08:00 UTC (9 h in Paris in winter, 10 h in summer).
create extension if not exists pg_net schema extensions;
create extension if not exists pg_cron;
select cron.unschedule('wayfarer-daily-reminders') where exists (select 1 from cron.job where jobname = 'wayfarer-daily-reminders');
select cron.schedule(
  'wayfarer-daily-reminders',
  '0 8 * * *',
  $$ select net.http_post(
       url := 'https://iilntrzyqqueeopwoher.supabase.co/functions/v1/reminders',
       headers := jsonb_build_object('Content-Type', 'application/json',
                                     'x-cron-token', (select value from private.app_settings where key = 'cron_token')),
       body := '{"mode":"daily"}'::jsonb,
       timeout_milliseconds := 60000) $$
);
