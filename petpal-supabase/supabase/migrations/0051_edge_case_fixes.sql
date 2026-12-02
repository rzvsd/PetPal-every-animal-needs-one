-- Edge-case stress test fixes (2026-12-02).
-- 1. City and area on a profile are bounded like everything else people type.
--    A 20,000-character city was accepted, then broke "Post an animal",
--    which starts from the profile city.
-- 2. The unused verification-documents bucket only accepts images and PDFs.
-- 3. Crashes and unexpected errors in the app are recorded for moderators,
--    so problems in the pilot are seen without a phone in hand.

-- 1. City and area: at most 100 characters (the app's own limit).
-- Values saved before the limit are shortened first; otherwise every later
-- update of such a profile (language, notifications, typing) would fail.
update public.profiles set city = left(city, 100) where char_length(city) > 100;
update public.profiles set coarse_area = left(coarse_area, 100) where char_length(coarse_area) > 100;
alter table public.profiles add constraint profiles_city_length
  check (city is null or char_length(city) <= 100);
alter table public.profiles add constraint profiles_coarse_area_length
  check (coarse_area is null or char_length(coarse_area) <= 100);

-- Raised before the constraints so the app can show a readable message.
create or replace function public.guard_profile_place()
returns trigger language plpgsql set search_path = public as $$
begin
  if char_length(coalesce(new.city, '')) > 100 or char_length(coalesce(new.coarse_area, '')) > 100 then
    raise exception 'City and area can be at most 100 characters'; end if;
  return new;
end $$;
create trigger guard_profile_place before insert or update of city, coarse_area on public.profiles
  for each row execute function public.guard_profile_place();
revoke all on function public.guard_profile_place() from public, anon, authenticated;

-- 2. Identity documents were images or PDFs; nothing else belongs there.
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    file_size_limit = coalesce(file_size_limit, 10485760)
where id = 'verification-documents';

-- 3. Errors the app could not handle. Only moderators read them; nobody can
--    write directly, only through report_client_error, which trims every field
--    and keeps at most 30 reports per person per hour.
create table public.client_errors (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('CRASH', 'UNHANDLED', 'REJECTION')),
  message text not null check (char_length(message) <= 500),
  stack text check (char_length(stack) <= 4000),
  screen text check (char_length(screen) <= 100),
  app_version text check (char_length(app_version) <= 40),
  platform text check (char_length(platform) <= 40),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index client_errors_created_at_idx on public.client_errors (created_at desc);
create index client_errors_profile_created_idx on public.client_errors (profile_id, created_at desc);

alter table public.client_errors enable row level security;
create policy client_errors_moderator_read on public.client_errors
  for select to authenticated
  using (public.has_admin_role('MODERATOR') or public.has_admin_role('SUPER_ADMIN'));
revoke all on public.client_errors from anon, authenticated;
grant select on public.client_errors to authenticated;

create or replace function public.report_client_error(
  kind_input text,
  message_input text,
  stack_input text default null,
  screen_input text default null,
  app_version_input text default null,
  platform_input text default null,
  user_agent_input text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then return false; end if;
  if kind_input is null or kind_input not in ('CRASH', 'UNHANDLED', 'REJECTION') then return false; end if;
  -- A crash loop must not fill the table.
  if (select count(*) from public.client_errors
      where profile_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    return false;
  end if;
  insert into public.client_errors (profile_id, kind, message, stack, screen, app_version, platform, user_agent)
  values (
    auth.uid(),
    kind_input,
    left(coalesce(nullif(trim(message_input), ''), 'Unknown error'), 500),
    left(stack_input, 4000),
    left(screen_input, 100),
    left(app_version_input, 40),
    left(platform_input, 40),
    left(user_agent_input, 300)
  );
  return true;
end;
$$;
revoke all on function public.report_client_error(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.report_client_error(text, text, text, text, text, text, text) to authenticated;

-- Kept for 30 days.
create or replace function public.purge_old_client_errors()
returns integer language plpgsql security definer set search_path = public as $$
declare removed integer;
begin
  delete from public.client_errors where created_at < now() - interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end $$;
revoke all on function public.purge_old_client_errors() from public, anon, authenticated;
grant execute on function public.purge_old_client_errors() to service_role;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('petpal-purge-client-errors', '23 3 * * *', 'select public.purge_old_client_errors()');
exception when others then raise notice 'pg_cron unavailable; call public.purge_old_client_errors() from a scheduler';
end $$;
