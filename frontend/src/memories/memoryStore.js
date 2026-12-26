// Memories live on this phone: walks, routes and photos are never uploaded to
// PetPal. IndexedDB keeps photos as files, which localStorage cannot. See
// safeCopy.js for what survives the phone.
const DB_NAME = 'petpal-memories';
const MEMORIES = 'memories';
const MEDIA = 'media';
const ACTIVE = 'active';
const CURRENT = 'current';

let opening = null;

const listeners = new Set();
export const onStored = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const tellStored = result => { listeners.forEach(listener => listener()); return result; };

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        request.result.createObjectStore(MEMORIES, { keyPath: 'id' }).createIndex('owner', 'owner');
        request.result.createObjectStore(ACTIVE);
      }
      request.result.createObjectStore(MEDIA);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = null; reject(request.error); };
  });
  return opening;
}

async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    const request = work(...stores.map(name => transaction.objectStore(name)));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// The first test version kept a walk's photos as bare files.
const read = memory => memory && { ...memory, photos: memory.photos.map((photo, i) => (photo instanceof Blob
  ? { id: `${memory.id}-${i}`, key: `${memory.id}-${i}`, at: memory.startedAt, arrived: false, video: false, blob: photo, thumb: photo } : photo)) };

export async function listMemories(owner) {
  const all = await run([MEMORIES], 'readonly', store => store.index('owner').getAll(owner));
  return all.map(read).sort((a, b) => b.startedAt - a.startedAt);
}
export const getMemory = id => run([MEMORIES], 'readonly', store => store.get(id)).then(read);

// The photo or video itself is kept apart from its memory, so that changing a
// few words never writes a whole video again. Of a photo that came back from
// the safe copy there is only a small one, until the person picks it again.
function write(memories, media, memory) {
  memories.put({ ...memory, photos: memory.photos.map(({ blob, still, ...photo }) => {
    if (blob) media.put({ blob, still }, photo.id);
    return photo;
  }) });
}
export const fileOf = photo => (photo.small ? Promise.resolve({ blob: photo.thumb, still: photo.thumb }) : photo.blob ? Promise.resolve(photo) : run([MEDIA], 'readonly', store => store.get(photo.id)));

export const putMemory = memory => run([MEMORIES, MEDIA], 'readwrite', (memories, media) => write(memories, media, memory)).then(tellStored);
// Several memories change together or not at all. Files of removed photos stay
// until `tidy`, so that a change can be taken back.
export const applyChanges = ({ put, remove }) => run([MEMORIES, MEDIA], 'readwrite', (memories, media) => {
  remove.forEach(id => memories.delete(id));
  put.forEach(memory => write(memories, media, memory));
}).then(tellStored);
export const tidy = () => run([MEMORIES, MEDIA], 'readwrite', (memories, media) => {
  memories.getAll().onsuccess = ({ target }) => {
    const used = new Set(target.result.flatMap(memory => memory.photos.map(photo => photo.id)));
    media.getAllKeys().onsuccess = keys => keys.target.result.filter(id => !used.has(id)).forEach(id => media.delete(id));
  };
});

// The walk in progress, kept so it survives the app being closed.
export const readActive = () => run([ACTIVE], 'readonly', store => store.get(CURRENT)).then(read);
export const writeActive = walk => run([ACTIVE], 'readwrite', store => store.put(walk, CURRENT));
export const clearActive = () => run([ACTIVE], 'readwrite', store => store.delete(CURRENT));

// Saving the memory and closing the walk happen together or not at all.
export const saveWalk = memory => run([MEMORIES, MEDIA, ACTIVE], 'readwrite', (memories, media, active) => {
  write(memories, media, memory);
  active.delete(CURRENT);
}).then(tellStored);

// Whether this phone's own memories are the ones that count. Only before that
// is anything brought back from the safe copy. The mark goes with the memories:
// when Android loses them, it is lost too.
const settled = owner => `settled:${owner}`;
export const isSettled = owner => run([ACTIVE], 'readonly', store => store.get(settled(owner))).then(Boolean);
export const settle = (owner, returned) => run([MEMORIES, ACTIVE], 'readwrite', (memories, active) => {
  returned.forEach(memory => memories.put(memory));
  active.put(true, settled(owner));
});

export const forgetMemories = owner => run([MEMORIES, ACTIVE], 'readwrite', (memories, active) => {
  memories.index('owner').getAllKeys(owner).onsuccess = ({ target }) => target.result.forEach(id => memories.delete(id));
  active.delete(settled(owner));
}).then(tidy);
