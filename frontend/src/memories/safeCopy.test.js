// @vitest-environment node
import { beforeEach, vi } from 'vitest';
import { filePhotos } from './filing';

const phone = vi.hoisted(() => ({ files: new Map(), memories: [], settled: false, failing: null }));
vi.mock('@capacitor/core', () => {
  const step = (name, work) => async input => {
    if (phone.failing === name) throw new Error(`${name} failed`);
    return work(input);
  };
  return {
    Capacitor: { isNativePlatform: () => true },
    registerPlugin: () => ({
      list: step('list', () => ({ files: [...phone.files].map(([name, data]) => ({ name, size: atob(data).length })) })),
      read: step('read', ({ name }) => ({ data: phone.files.get(name) })),
      write: step('write', ({ files }) => files.forEach(({ name, data }) => phone.files.set(name, data))),
      remove: step('remove', ({ names }) => names.forEach(name => phone.files.delete(name))),
    }),
  };
});
vi.mock('./memoryStore', () => ({
  isSettled: async () => phone.settled,
  settle: async (owner, returned) => { phone.settled = true; phone.memories.push(...returned); },
  listMemories: async owner => phone.memories.filter(memory => memory.owner === owner),
  forgetMemories: async owner => { phone.memories = phone.memories.filter(memory => memory.owner !== owner); phone.settled = false; },
}));

const { COPY_BYTES, forgetEverything, keepCopy, picturesThatFit, restoreCopy } = await import('./safeCopy');

const picture = (bytes = 40) => new Blob([new Uint8Array(bytes).fill(7)], { type: 'image/jpeg' });
const photo = (id, at) => ({ id, key: `100:${at}`, at, exact: true, arrived: false, video: false, thumb: picture() });
const day = { id: 'day', owner: 'me', kind: 'moment', animalId: 'max', animalName: 'Max', note: 'First swim', startedAt: 2000, endedAt: 2000, photos: [photo('p1', 2000), photo('p2', 2000)] };
const walk = { id: 'walk', owner: 'me', kind: 'walk', animalId: 'max', animalName: 'Max', startedAt: 1000, endedAt: 1900, distance: 812.5, photos: [], path: [[44.426812345, 26.102534567, 1000], [44.4279, 26.1031, 1500]] };
const newPhone = () => { phone.memories = []; phone.settled = false; };
const names = () => [...phone.files.keys()].sort();

beforeEach(() => { Object.assign(phone, { files: new Map(), memories: [day, walk], settled: true, failing: null }); });

it('brings days, words, routes and small pictures back on a new phone', async () => {
  await keepCopy('me');
  newPhone();
  await restoreCopy('me');
  const [first, second] = phone.memories;
  expect(first).toMatchObject({ ...day, photos: [{ id: 'p1', at: 2000, small: true }, { id: 'p2', small: true }] });
  expect(first.photos[0].thumb).toMatchObject({ size: 40, type: 'image/jpeg' });
  expect(second).toMatchObject({ distance: 812.5, path: [[44.42681, 26.10253, 1000], [44.4279, 26.1031, 1500]] });
});

it('brings them back before the copy is written again', async () => {
  await keepCopy('me');
  newPhone();
  await keepCopy('me');
  expect(phone.memories.map(memory => memory.id)).toEqual(['day', 'walk']);
  expect(names()).toEqual(['me.book', 'me.p1.jpg', 'me.p2.jpg']);
});

it('never overwrites a copy that could not be read back', async () => {
  await keepCopy('me');
  const before = new Map(phone.files);
  newPhone();
  phone.failing = 'read';
  await expect(keepCopy('me')).rejects.toThrow('read failed');
  expect(phone.files).toEqual(before);
  expect(phone.settled).toBe(false);
});

it('does not bring back what was deleted on this phone', async () => {
  await keepCopy('me');
  phone.memories = [walk];
  await restoreCopy('me');
  await keepCopy('me');
  expect(phone.memories).toEqual([walk]);
  expect(names()).toEqual(['me.book']);
});

it('leaves another account alone', async () => {
  phone.memories.push({ ...day, id: 'hers', owner: 'her', photos: [photo('h1', 5)] });
  await keepCopy('her');
  await keepCopy('me');
  expect(names()).toEqual(['her.book', 'her.h1.jpg', 'me.book', 'me.p1.jpg', 'me.p2.jpg']);
  await forgetEverything('me');
  expect(names()).toEqual(['her.book', 'her.h1.jpg']);
  expect(phone.memories.map(memory => memory.owner)).toEqual(['her']);
});

it('keeps the newest pictures when they do not all fit', () => {
  const big = id => ({ ...photo(id, 1), thumb: { size: COPY_BYTES / 2 - 2000 } });
  const memories = [{ photos: [big('new'), big('older')] }, { photos: [photo('oldest', 1)] }];
  expect(picturesThatFit(memories, COPY_BYTES).map(item => item.id)).toEqual(['new', 'older']);
});

it('makes small pictures whole when they are picked again', async () => {
  await keepCopy('me');
  newPhone();
  await restoreCopy('me');
  const picked = [
    { ...photo('n1', 2000), blob: picture(100) },
    { ...photo('n2', 2000), key: '90:2000', blob: picture(90) },
    { ...photo('n3', 3000), blob: picture(80) }];
  const filed = filePhotos({ photos: picked, memories: phone.memories, owner: 'me', animal: { id: 'cleo', name: 'Cleo' } });
  expect(filed.whole).toBe(2);
  expect(filed.added.map(item => item.id)).toEqual(['n3']);
  const [back] = filed.put;
  expect(back).toMatchObject({ id: 'day', animalId: 'max', note: 'First swim' });
  expect(back.photos.map(item => [item.id, item.blob.size, item.small])).toEqual([['p1', 100, undefined], ['p2', 90, undefined]]);
});
