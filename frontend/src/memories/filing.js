// Puts photos and videos where they belong: with the walk they were taken on,
// otherwise on their own day. Pure functions: they return what to write.

// A photo from just before the walk started, or just after it ended, is part of it.
const AROUND_WALK_MS = 5 * 60000;

export const dayOf = at => {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
// The same time of day on another day; noon when the time is not known.
const onDay = (day, at) => {
  const [year, month, date] = day.split('-').map(Number);
  const clock = at === null ? [12] : [new Date(at).getHours(), new Date(at).getMinutes(), new Date(at).getSeconds()];
  return new Date(year, month - 1, date, ...clock).getTime();
};

const inOrder = photos => [...photos].sort((a, b) => (a.at ?? Number.MAX_SAFE_INTEGER) - (b.at ?? Number.MAX_SAFE_INTEGER));

function withPhotos(memory, photos) {
  const sorted = inOrder(photos);
  if (memory.kind === 'walk') return { ...memory, photos: sorted };
  const dated = sorted.filter(photo => photo.at !== null);
  return { ...memory, photos: sorted, startedAt: dated[0]?.at ?? 0, endedAt: dated[dated.length - 1]?.at ?? 0 };
}

// The changes one action makes, and how to take them back.
function changes(before, after) {
  const put = [...after.values()].filter(memory => memory.photos.length || memory.kind === 'walk');
  const kept = new Set(put.map(memory => memory.id));
  const old = [...after.keys()].map(id => before.get(id)).filter(Boolean);
  const known = new Set(old.map(memory => memory.id));
  return {
    put, remove: old.filter(memory => !kept.has(memory.id)).map(memory => memory.id),
    undo: { put: old, remove: put.filter(memory => !known.has(memory.id)).map(memory => memory.id) },
  };
}

function filer({ memories, owner, animal }) {
  const before = new Map(memories.map(memory => [memory.id, memory]));
  const after = new Map();
  const animalId = animal?.id || null;
  const now = () => [...before.keys(), ...[...after.keys()].filter(id => !before.has(id))].map(id => after.get(id) || before.get(id));
  const mine = () => now().filter(memory => memory.animalId === animalId || (memory.kind === 'walk' && !memory.animalId));
  return {
    mine,
    get: id => after.get(id) || before.get(id),
    set: memory => after.set(memory.id, memory),
    walkAt: at => mine().find(memory => memory.kind === 'walk' && at >= memory.startedAt - AROUND_WALK_MS && at <= memory.endedAt + AROUND_WALK_MS),
    // One set of moments for each day, and one for photos without a day.
    momentsOn: day => mine().find(memory => memory.kind === 'moment' && memory.photos.length && (memory.startedAt ? dayOf(memory.startedAt) : null) === day)
      || { id: crypto.randomUUID(), owner, kind: 'moment', animalId, animalName: animal?.name || '', photos: [], startedAt: 0, endedAt: 0 },
    done: () => changes(before, after),
  };
}

// A picture that came back small from the safe copy is whole again once the
// same photo is picked again, whichever animal is on screen. Returns the picked
// photos that did this.
function makeWhole(photos, memories, files) {
  const small = memories.flatMap(memory => memory.photos.filter(photo => photo.small).map(kept => ({ id: memory.id, kept })));
  const used = new Set();
  const match = same => photos.filter(photo => !used.has(photo)).forEach(photo => {
    const found = small.findIndex(({ kept }) => same(kept, photo));
    if (found < 0) return;
    const [{ id, kept }] = small.splice(found, 1);
    const memory = files.get(id);
    const { small: _, ...known } = kept;
    files.set({ ...memory, photos: memory.photos.map(item => (item.id === kept.id ? { ...photo, ...known, key: photo.key, thumb: photo.thumb } : item)) });
    used.add(photo);
  });
  match((kept, photo) => kept.key === photo.key);
  // A gallery that saves space changes the file, but not when it was taken.
  match((kept, photo) => kept.exact && photo.exact && kept.at === photo.at && !kept.video === !photo.video);
  return used;
}

// Photos picked from the gallery. `into` is the id of the memory they were added
// from, which keeps its day. Without it, or when that memory has no day to
// give, each photo finds its own place.
// Picking the same photo again adds nothing.
export function filePhotos({ photos, into = null, ...place }) {
  const files = filer(place);
  const whole = makeWhole(photos, place.memories, files);
  const here = new Set(files.mine().flatMap(memory => memory.photos.map(photo => photo.key)));
  const added = photos.filter(photo => !whole.has(photo) && !here.has(photo.key) && here.add(photo.key));
  added.forEach(photo => {
    const memory = into && files.get(into);
    if (memory?.startedAt) {
      const at = memory.kind === 'walk' ? photo.at : onDay(dayOf(memory.startedAt), photo.at);
      files.set(withPhotos(memory, [...memory.photos, { ...photo, at }]));
      return;
    }
    const target = (photo.exact && files.walkAt(photo.at)) || files.momentsOn(photo.at === null ? null : dayOf(photo.at));
    files.set(withPhotos(target, [...target.photos, photo]));
  });
  return { ...files.done(), added, whole: whole.size };
}

// The person says these photos of a memory are from another day, or of another
// animal (`animal` is the one they belong to from now on).
export function movePhotos({ memory, ids, day = null, ...place }) {
  const files = filer(place);
  const moving = memory.photos.filter(photo => ids.includes(photo.id));
  files.set(withPhotos(memory, memory.photos.filter(photo => !ids.includes(photo.id))));
  moving.map(photo => (day ? { ...photo, at: onDay(day, photo.at), arrived: false } : photo)).forEach(photo => {
    const target = files.momentsOn(photo.at === null ? null : dayOf(photo.at));
    const note = target.note || (moving.length === memory.photos.length && memory.kind === 'moment' && memory.note);
    files.set({ ...withPhotos(target, [...target.photos, photo]), ...(note && { note }) });
  });
  return files.done();
}

export const replaceMemory = (memory, next) => ({ put: [next], remove: [], undo: { put: [memory], remove: [] } });
export const removePhoto = (memory, id) => replaceMemory(memory, withPhotos(memory, memory.photos.filter(photo => photo.id !== id)));
export const removeMemory = memory => ({ put: [], remove: [memory.id], undo: { put: [memory], remove: [] } });

// Two changes, one after the other, that are taken back together.
export function undoBoth(first, second) {
  const touched = new Set([...first.put.map(memory => memory.id), ...first.remove]);
  return {
    put: [...first.undo.put, ...second.undo.put.filter(memory => !touched.has(memory.id))],
    remove: [...first.undo.remove, ...second.undo.remove],
  };
}
