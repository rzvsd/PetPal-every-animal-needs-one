import { canMate, missingMateDetails } from './mateRules';
import { emptyMatchFilters, matchesPreferences } from '../tabs/MatchesTab';

const max = { species: 'DOG', sex: 'MALE', ageMonths: 36, sterilizedStatus: 'NO', vaccineStatus: 'UP_TO_DATE', activeMatchModes: ['PLAY', 'MATE'] };
const luna = { ...max, sex: 'FEMALE', ageMonths: 12 };

test('a complete declaration has nothing missing', () => {
  expect(missingMateDetails(max)).toEqual([]);
  expect(missingMateDetails({ ...max, ageMonths: '36' })).toEqual([]);
});

test('each undeclared or unsuitable detail is named', () => {
  expect(missingMateDetails({ species: 'DOG', sex: 'UNKNOWN', ageMonths: '', sterilizedStatus: 'UNKNOWN', vaccineStatus: 'PARTIAL' }))
    .toEqual(['age', 'sex', 'sterilised', 'vaccines']);
  expect(missingMateDetails({ ...max, ageMonths: 11 })).toEqual(['age']);
  expect(missingMateDetails({ ...max, sterilizedStatus: 'YES' })).toEqual(['sterilised']);
});

test('dating pairs the same species and the other sex only', () => {
  expect(canMate(max, luna)).toBe(true);
  expect(canMate(max, { ...luna, sex: 'MALE' })).toBe(false);
  expect(canMate(max, { ...luna, species: 'CAT' })).toBe(false);
  expect(canMate({ ...max, vaccineStatus: 'EXPIRED' }, luna)).toBe(false);
});

test('Match shows an animal under Dating only when its owner opted in and the pair fits', () => {
  const shows = (animal, mine = max) => matchesPreferences({ animal }, 'MATE', emptyMatchFilters, mine);
  expect(shows(luna)).toBe(true);
  expect(shows({ ...luna, activeMatchModes: ['PLAY'] })).toBe(false);
  expect(shows({ ...luna, sterilizedStatus: 'YES' })).toBe(false);
  expect(matchesPreferences({ animal: luna }, 'PLAY', emptyMatchFilters, max)).toBe(true);
  expect(matchesPreferences({ animal: { ...luna, activeMatchModes: ['VERIFIED_MATE'] } }, 'VERIFIED_MATE', emptyMatchFilters, max)).toBe(false);
});
