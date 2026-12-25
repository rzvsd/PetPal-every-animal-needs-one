-- Animal dating (2026-12-25): pairing two animals for breeding, next to
-- Playdate and Social walk. See docs/adr/0004-owner-declared-animal-dating.md.
--
-- The mode is new ('MATE') and rests only on what owners declare. The withdrawn
-- 'VERIFIED_MATE' mode, which needed PetPal to approve animals, stays closed.
-- Nobody is switched on by this migration: owners enable it per animal.

alter table public.owner_animal_profiles drop constraint owner_animal_profiles_modes_check;
alter table public.owner_animal_profiles add constraint owner_animal_profiles_modes_check
  check (active_match_modes <@ array['PLAY','SOCIAL','MATE','VERIFIED_MATE']);
alter table public.animal_match_likes drop constraint animal_match_likes_mode_check;
alter table public.animal_match_likes add constraint animal_match_likes_mode_check
  check (mode in ('PLAY','SOCIAL','MATE','VERIFIED_MATE'));
alter table public.animal_matches drop constraint animal_matches_mode_check;
alter table public.animal_matches add constraint animal_matches_mode_check
  check (mode in ('PLAY','SOCIAL','MATE','VERIFIED_MATE'));
alter table public.match_passes drop constraint match_passes_mode_check;
alter table public.match_passes add constraint match_passes_mode_check
  check (mode in ('PLAY','SOCIAL','MATE'));

-- What an owner must have declared before an animal takes part. A declaration
-- is not a check by PetPal. Keep in step with frontend/src/services/mateRules.js.
create or replace function public.mate_details_declared(age_months integer, sex_value text, sterilized text, vaccines text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(age_months >= 12 and sex_value in ('MALE','FEMALE') and sterilized = 'NO' and vaccines = 'UP_TO_DATE', false);
$$;
revoke all on function public.mate_details_declared(integer,text,text,text) from public, anon, authenticated;

create or replace function public.discover_match_candidates(
  my_animal_id_input uuid, mode_input text, filters_input jsonb default '{}'::jsonb,
  saved_only_input boolean default false, after_id_input uuid default null
) returns setof public.match_candidates_view
language plpgsql stable security definer set search_path = public as $$
declare
  mine public.owner_animal_profiles;
begin
  select * into mine from public.owner_animal_profiles where id = my_animal_id_input and owner_id = auth.uid();
  if not public.foster_actor_active(auth.uid()) or mine.id is null then raise exception 'Animal not accessible'; end if;
  if mode_input is null or mode_input not in ('PLAY','SOCIAL','MATE') then raise exception 'This match mode is not available'; end if;
  if mode_input = 'MATE' and not public.mate_details_declared(mine.approximate_age_months, mine.sex, mine.sterilized_status, mine.vaccine_status) then
    raise exception 'Dating needs age, sex, vaccines and sterilisation details for your animal'; end if;
  return query select c.* from public.match_candidates_view c where mode_input = any(c.active_match_modes)
    and public.foster_actor_active(c.owner_id) and (after_id_input is null or c.animal_id > after_id_input)
    and (mode_input <> 'MATE' or (c.species = mine.species and c.sex <> mine.sex
      and public.mate_details_declared(c.approximate_age_months, c.sex, c.sterilized_status, c.vaccine_status)))
    and (nullif(filters_input->>'species','') is null or c.species::text = filters_input->>'species')
    and (nullif(filters_input->>'breed','') is null or c.breed_or_mix = filters_input->>'breed')
    and (nullif(filters_input->>'sex','') is null or c.sex = filters_input->>'sex')
    and (nullif(filters_input->>'size','') is null or c.size_label = filters_input->>'size')
    and (nullif(filters_input->>'area','') is null or c.city = filters_input->>'area' or c.coarse_area = filters_input->>'area')
    and (not saved_only_input or exists(select 1 from public.saved_animals s where s.profile_id = auth.uid() and s.animal_id = c.animal_id))
    and (saved_only_input or not exists(select 1 from public.match_passes p where p.my_animal_id = my_animal_id_input
      and p.target_animal_id = c.animal_id and p.mode = mode_input))
    order by c.animal_id limit 20;
end $$;

create or replace function public.like_match_candidate(
  my_animal_id_input uuid, target_animal_id_input uuid, mode_input text
) returns table(matched boolean, match_id uuid, conversation_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  my_owner uuid; target_owner uuid; a_id uuid; b_id uuid;
  match_result uuid; conversation_result uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if mode_input is null or mode_input not in ('PLAY', 'SOCIAL', 'MATE', 'VERIFIED_MATE') then
    raise exception 'Unsupported match mode'; end if;
  a_id := least(my_animal_id_input, target_animal_id_input);
  b_id := greatest(my_animal_id_input, target_animal_id_input);
  -- Serialize this pair before reading reciprocal likes; distinct pairs stay independent.
  perform pg_advisory_xact_lock(hashtextextended(a_id::text || b_id::text || mode_input, 0));
  select owner_id into my_owner from public.owner_animal_profiles where id = my_animal_id_input;
  select owner_id into target_owner from public.owner_animal_profiles where id = target_animal_id_input;
  if my_owner is distinct from auth.uid() or target_owner is null or target_owner = auth.uid()
    or public.is_profile_blocked_between(my_owner, target_owner) then
    raise exception 'Match candidate not available'; end if;
  if not exists (
    select 1 from public.owner_animal_profiles where id = my_animal_id_input
      and mode_input = any(active_match_modes)
      and (mode_input <> 'VERIFIED_MATE' or
        (health_document_status = 'VERIFIED' and admin_mate_approval_status = 'VERIFIED'))
  ) or not exists (
    select 1 from public.match_candidates_view where animal_id = target_animal_id_input
      and mode_input = any(active_match_modes)
      and (mode_input <> 'VERIFIED_MATE' or
        (health_document_status = 'VERIFIED' and admin_mate_approval_status = 'VERIFIED'))
  ) then raise exception 'Match mode is not available for both animals'; end if;
  if mode_input = 'MATE' and not exists (
    select 1 from public.owner_animal_profiles mine join public.owner_animal_profiles theirs on theirs.id = target_animal_id_input
    where mine.id = my_animal_id_input and mine.species = theirs.species and mine.sex <> theirs.sex
      and public.mate_details_declared(mine.approximate_age_months, mine.sex, mine.sterilized_status, mine.vaccine_status)
      and public.mate_details_declared(theirs.approximate_age_months, theirs.sex, theirs.sterilized_status, theirs.vaccine_status)
  ) then raise exception 'Match mode is not available for both animals'; end if;
  insert into public.animal_match_likes (my_animal_id,target_animal_id,liker_id,mode)
    values (my_animal_id_input,target_animal_id_input,auth.uid(),mode_input) on conflict do nothing;
  if exists (select 1 from public.animal_match_likes where my_animal_id = target_animal_id_input
    and target_animal_id = my_animal_id_input and mode = mode_input) then
    insert into public.animal_matches (animal_a_id,animal_b_id,mode) values (a_id,b_id,mode_input)
      on conflict (animal_a_id,animal_b_id,mode) do update set status = 'ACTIVE' returning id into match_result;
    insert into public.conversations (source,match_id) values ('MATCH',match_result)
      on conflict on constraint conversations_match_id_key do update set match_id = excluded.match_id
      returning id into conversation_result;
    insert into public.conversation_participants (conversation_id,profile_id)
      values (conversation_result,my_owner),(conversation_result,target_owner) on conflict do nothing;
    return query select true,match_result,conversation_result;
  else return query select false,null::uuid,null::uuid;
  end if;
end $$;
