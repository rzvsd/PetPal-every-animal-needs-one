import { dayOf, filePhotos, movePhotos, removePhoto, undoBoth } from './filing';

const at = (month, day, hour = 12, minute = 0) => new Date(2025, month - 1, day, hour, minute).getTime();
const photo = (id, when) => ({ id, key: id, at: when, exact: when !== null, arrived: false });
const max = { id: 'max', name: 'Max' };
const walk = { id: 'w', owner: 'me', kind: 'walk', animalId: 'max', animalName: 'Max', startedAt: at(7, 14, 10), endedAt: at(7, 14, 11), photos: [], path: [], distance: 900 };
const place = { owner: 'me', animal: max, memories: [] };
const ids = memory => memory.photos.map(item => item.id);
// What is stored after a change.
const apply = (memories, { put, remove }) => [...memories.filter(memory => !remove.includes(memory.id) && !put.some(item => item.id === memory.id)), ...put];

it('gives each day its own memory, in the order the photos were taken', () => {
  const filed = filePhotos({ ...place, photos: [photo('b', at(7, 14, 20)), photo('c', at(8, 1)), photo('a', at(7, 14, 9))] });
  expect(filed.put.map(memory => [dayOf(memory.startedAt), ids(memory)])).toEqual([['2025-07-14', ['a', 'b']], ['2025-08-01', ['c']]]);
  expect(filed.put[0]).toMatchObject({ kind: 'moment', owner: 'me', animalId: 'max', animalName: 'Max' });
});

it('puts photos taken on a walk with that walk, and the rest of the day apart', () => {
  const filed = filePhotos({ ...place, memories: [walk], photos: [photo('before', at(7, 14, 9, 57)), photo('on', at(7, 14, 10, 30)), photo('evening', at(7, 14, 20))] });
  expect(filed.put.map(memory => [memory.kind, ids(memory)])).toEqual([['walk', ['before', 'on']], ['moment', ['evening']]]);
  expect(filed.put[0]).toMatchObject({ startedAt: walk.startedAt, distance: 900 });
});

it('leaves another animal alone', () => {
  const filed = filePhotos({ ...place, animal: { id: 'cleo', name: 'Cleo' }, memories: [walk], photos: [photo('on', at(7, 14, 10, 30))] });
  expect(filed.put).toHaveLength(1);
  expect(filed.put[0]).toMatchObject({ kind: 'moment', animalId: 'cleo' });
});

it('keeps everything in the memory it was added from', () => {
  const filed = filePhotos({ ...place, memories: [walk], into: 'w', photos: [photo('other day', at(9, 1)), photo('no date', null)] });
  expect(filed.put).toHaveLength(1);
  expect(ids(filed.put[0])).toEqual(['other day', 'no date']);
});

it('matches a walk only by a time the photo itself knows', () => {
  const named = { ...photo('IMG-20250714-WA0003', at(7, 14, 10, 30)), exact: false };
  expect(filePhotos({ ...place, memories: [walk], photos: [named] }).put.map(memory => memory.kind)).toEqual(['moment']);
});

it('keeps the day of the memory that photos are added to', () => {
  const day = filePhotos({ ...place, photos: [photo('a', at(7, 14))] }).put;
  const older = filePhotos({ ...place, memories: day, into: day[0].id, photos: [photo('b', at(2, 1, 9))] });
  expect(older.put).toHaveLength(1);
  expect(older.put[0].startedAt).toBe(at(7, 14, 9));
  const lost = filePhotos({ ...place, photos: [photo('x', null)] }).put;
  const mixed = filePhotos({ ...place, memories: lost, into: lost[0].id, photos: [photo('b', at(2, 1)), photo('y', null)] });
  expect(mixed.put.map(memory => [memory.startedAt, ids(memory)])).toEqual([[at(2, 1), ['b']], [0, ['x', 'y']]]);
});

it('gives photos to another animal, each on its own day', () => {
  const stored = filePhotos({ ...place, memories: [walk], photos: [photo('on', at(7, 14, 10, 30)), photo('b', at(7, 14, 10, 40))] }).put;
  const cleo = { id: 'cleo', name: 'Cleo' };
  const after = apply(stored, movePhotos({ ...place, memories: stored, memory: stored[0], ids: ['b'], animal: cleo }));
  expect(after.map(memory => [memory.animalId, memory.kind, ids(memory)])).toEqual([['max', 'walk', ['on']], ['cleo', 'moment', ['b']]]);
});

it('takes back adding and answering the day in one go', () => {
  const day = filePhotos({ ...place, photos: [photo('a', at(7, 14))] }).put;
  const filed = filePhotos({ ...place, memories: day, photos: [photo('new', at(8, 1)), photo('x', null)] });
  const stored = apply(day, filed);
  const moved = movePhotos({ ...place, memories: stored, memory: stored.find(memory => !memory.startedAt), ids: ['x'], day: '2025-07-14' });
  const after = apply(stored, moved);
  expect(after.map(ids)).toEqual(expect.arrayContaining([['new'], ['a', 'x']]));
  expect(apply(after, undoBoth(filed, moved))).toEqual(day);
});

it('adds the same photo only once', () => {
  const first = filePhotos({ ...place, photos: [photo('a', at(7, 14)), photo('a', at(7, 14))] });
  expect(first.added).toHaveLength(1);
  const again = filePhotos({ ...place, memories: first.put, photos: [photo('a', at(7, 14)), photo('b', at(7, 14))] });
  expect(again.added.map(item => item.id)).toEqual(['b']);
  expect(again.put).toHaveLength(1);
  expect(ids(again.put[0])).toEqual(['a', 'b']);
});

it('keeps photos without a date together, and moves them once the day is known', () => {
  const day = filePhotos({ ...place, photos: [photo('a', at(7, 14))] }).put;
  const filed = filePhotos({ ...place, memories: day, photos: [photo('x', null), photo('y', null)] });
  const stored = apply(day, filed);
  const lost = stored.find(memory => !memory.startedAt);
  expect(ids(lost)).toEqual(['x', 'y']);
  const moved = movePhotos({ ...place, memories: stored, memory: lost, ids: ['x', 'y'], day: '2025-07-14' });
  const after = apply(stored, moved);
  expect(after).toHaveLength(1);
  expect(ids(after[0]).sort()).toEqual(['a', 'x', 'y']);
  expect(apply(after, moved.undo).map(ids).sort()).toEqual([['a'], ['x', 'y']]);
});

it('moves a day with its words, and keeps the time of day', () => {
  const [memory] = filePhotos({ ...place, photos: [photo('a', at(7, 14, 18, 30))] }).put;
  const noted = { ...memory, note: 'First swim' };
  const { put, remove } = movePhotos({ ...place, memories: [memory], memory: noted, ids: ['a'], day: '2024-06-02' });
  expect(remove).toEqual([memory.id]);
  expect(put).toHaveLength(1);
  expect(put[0]).toMatchObject({ note: 'First swim', startedAt: new Date(2024, 5, 2, 18, 30).getTime() });
});

it('undoes adding to a walk and removing a photo', () => {
  const filed = filePhotos({ ...place, memories: [walk], photos: [photo('on', at(7, 14, 10, 30)), photo('later', at(7, 15))] });
  const stored = apply([walk], filed);
  expect(stored).toHaveLength(2);
  expect(apply(stored, filed.undo)).toEqual([walk]);
  const removed = removePhoto(filed.put[0], 'on');
  expect(ids(removed.put[0])).toEqual([]);
  expect(removed.undo.put).toEqual([filed.put[0]]);
});
