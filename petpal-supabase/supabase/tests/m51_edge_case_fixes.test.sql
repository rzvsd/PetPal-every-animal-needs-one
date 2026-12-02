begin;
select no_plan();

-- Edge-case fixes (0051): bounded city and area, image/PDF-only identity
-- bucket, and app errors recorded for moderators only.
insert into auth.users(id,email) values
  ('10000000-0000-4000-8000-000000005101','m51user@example.test'),
  ('10000000-0000-4000-8000-000000005102','m51mod@example.test');
insert into public.profiles(id,display_name,city) values
  ('10000000-0000-4000-8000-000000005101','M51 User','Cluj'),
  ('10000000-0000-4000-8000-000000005102','M51 Mod','Cluj');
insert into public.admin_roles(profile_id,role) values ('10000000-0000-4000-8000-000000005102','MODERATOR');

select throws_ok($$update public.profiles set city = repeat('x',101) where id='10000000-0000-4000-8000-000000005101'$$,
  'P0001','City and area can be at most 100 characters','a city over 100 characters is refused');
select throws_ok($$update public.profiles set coarse_area = repeat('x',101) where id='10000000-0000-4000-8000-000000005101'$$,
  'P0001','City and area can be at most 100 characters','an area over 100 characters is refused');
select lives_ok($$update public.profiles set city = repeat('x',100), coarse_area = 'Centru' where id='10000000-0000-4000-8000-000000005101'$$,
  'a 100-character city is fine');

select is((select allowed_mime_types from storage.buckets where id='verification-documents'),
  array['image/jpeg','image/png','image/webp','application/pdf'], 'identity bucket accepts images and PDFs only');

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000005101',true);
select is(public.report_client_error('CRASH', repeat('m',900), 'stack', 'foster', '1.0.0', 'web', 'agent'), true, 'a signed-in person can report an error');
select is(public.report_client_error('NOPE', 'x'), false, 'an unknown kind is ignored');
select is((select count(*) from public.client_errors), 0::bigint, 'people cannot read error reports');
select throws_ok($$insert into public.client_errors(kind,message) values ('CRASH','x')$$, '42501', null, 'nobody writes reports directly');
select is((select count(*) from (select public.report_client_error('UNHANDLED','loop') from generate_series(1,40)) s), 40::bigint, 'forty calls run');

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000005102',true);
select is((select count(*) from public.client_errors where profile_id='10000000-0000-4000-8000-000000005101'), 30::bigint,
  'a moderator sees them, capped at 30 per hour');
select is((select char_length(message) from public.client_errors where kind='CRASH'), 500, 'long messages are trimmed');

reset role;
select ok(not has_function_privilege('anon','public.report_client_error(text,text,text,text,text,text,text)','execute'),
  'visitors who are not signed in cannot report');

select * from finish();
rollback;
