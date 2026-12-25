// What an owner must declare before an animal can use Dating. PetPal does not
// check any of it. The database enforces the same rules (mate_details_declared
// in migration 0052), so keep the two in step.
export function missingMateDetails(animal) {
  if (!animal) return [];
  const months = animal.ageMonths === '' || animal.ageMonths == null ? null : Number(animal.ageMonths);
  return [
    !(months >= 12) && 'age',
    !['MALE', 'FEMALE'].includes(animal.sex) && 'sex',
    animal.sterilizedStatus !== 'NO' && 'sterilised',
    animal.vaccineStatus !== 'UP_TO_DATE' && 'vaccines',
  ].filter(Boolean);
}

export const canMate = (mine, theirs) => Boolean(mine && theirs)
  && mine.species === theirs.species && mine.sex !== theirs.sex
  && !missingMateDetails(mine).length && !missingMateDetails(theirs).length;
