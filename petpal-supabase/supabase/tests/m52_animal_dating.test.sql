begin;
select no_plan();

-- Animal dating (0052). Fixtures as postgres; client actions as the real
-- authenticated role; everything rolls back.
insert into public.owner_animal_profiles(id,owner_id,name,species,sex,approximate_age_months,sterilized_status,vaccine_status,photo_urls,profile_completeness,active_match_modes)
values
  ('5a000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Mine','DOG','MALE',36,'NO','UP_TO_DATE',array['https://example.test/1.jpg'],100,array['PLAY','MATE']),
  ('5a000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','Fits','DOG','FEMALE',24,'NO','UP_TO_DATE',array['https://example.test/2.jpg'],100,array['PLAY','MATE']),
  ('5a000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004','Same sex','DOG','MALE',24,'NO','UP_TO_DATE',array['https://example.test/3.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','Cat','CAT','FEMALE',24,'NO','UP_TO_DATE',array['https://example.test/4.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000004','Too young','DOG','FEMALE',11,'NO','UP_TO_DATE',array['https://example.test/5.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000004','Sterilised','DOG','FEMALE',24,'YES','UP_TO_DATE',array['https://example.test/6.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000004','No vaccines','DOG','FEMALE',24,'NO','UNKNOWN',array['https://example.test/7.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000004','No age','DOG','FEMALE',null,'NO','UP_TO_DATE',array['https://example.test/8.jpg'],100,array['MATE']),
  ('5a000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000004','Not dating','DOG','FEMALE',24,'NO','UP_TO_DATE',array['https://example.test/9.jpg'],100,array['PLAY']),
  ('5a000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000003','Mine, no details','DOG','MALE',36,'UNKNOWN','UNKNOWN',array['https://example.test/10.jpg'],100,array['MATE']);

set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);

select results_eq($$select name from public.discover_match_candidates('5a000000-0000-4000-8000-000000000001','MATE','{}')
  where animal_id::text like '5a000000-%'$$, array['Fits'],
  'dating shows only the same species, the other sex, adult, not sterilised, vaccinated and opted in');
select throws_ok($$select * from public.discover_match_candidates('5a000000-0000-4000-8000-000000000010','MATE','{}')$$,'P0001',
  'Dating needs age, sex, vaccines and sterilisation details for your animal','an animal without declared details cannot browse');
select throws_ok($$select * from public.discover_match_candidates('5a000000-0000-4000-8000-000000000002','MATE','{}')$$,'P0001',
  'Animal not accessible','someone else''s animal cannot be used to browse');
select throws_ok($$select * from public.discover_match_candidates('5a000000-0000-4000-8000-000000000001','VERIFIED_MATE','{}')$$,'P0001',
  'This match mode is not available','the withdrawn verified mode stays closed');

-- The like enforces the same rules, whatever the app sends.
select throws_ok(format($$select * from public.like_match_candidate('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-0000000000%s','MATE')$$,suffix),
  'P0001','Match mode is not available for both animals','dating like refused: '||reason)
  from (values ('03','same sex'),('04','other species'),('05','under 12 months'),('06','sterilised'),('07','vaccines not declared'),
    ('08','age not declared'),('09','not opted in')) as refused(suffix,reason);
select throws_ok($$select * from public.like_match_candidate('5a000000-0000-4000-8000-000000000010','5a000000-0000-4000-8000-000000000002','MATE')$$,
  'P0001','Match mode is not available for both animals','dating like refused when my own details are missing');

select lives_ok($$insert into public.match_passes(profile_id,my_animal_id,target_animal_id,mode)
  values(auth.uid(),'5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000002','MATE')$$,'a dating pass is remembered');
select is((select count(*)::integer from public.discover_match_candidates('5a000000-0000-4000-8000-000000000001','MATE','{}')
  where animal_id='5a000000-0000-4000-8000-000000000002'),0,'a passed animal leaves dating');
select is((select count(*)::integer from public.discover_match_candidates('5a000000-0000-4000-8000-000000000001','PLAY','{}')
  where animal_id='5a000000-0000-4000-8000-000000000002'),1,'but stays in Playdate');

-- A match needs both likes in the same mode.
select is((select matched from public.like_match_candidate('5a000000-0000-4000-8000-000000000001','5a000000-0000-4000-8000-000000000002','MATE')),
  false,'the first dating like is not a match');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',true);
select is((select matched from public.like_match_candidate('5a000000-0000-4000-8000-000000000002','5a000000-0000-4000-8000-000000000001','PLAY')),
  false,'a playdate like does not answer a dating like');
select is((select matched from public.like_match_candidate('5a000000-0000-4000-8000-000000000002','5a000000-0000-4000-8000-000000000001','MATE')),
  true,'two dating likes make a match');
select is((select count(*)::integer from public.conversation_inbox_view where match_mode='MATE'),1,'the match opens one chat marked as dating');
select throws_ok($$update public.owner_animal_profiles set active_match_modes=array['VERIFIED_MATE'] where id='5a000000-0000-4000-8000-000000000002'$$,
  'P0001','Verified Mate is not available','the withdrawn mode still cannot be switched on');

reset role;
select * from finish();
rollback;
