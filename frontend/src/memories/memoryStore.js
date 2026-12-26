// Memories live only on this phone for now: walks, routes and photos are never
// uploaded. IndexedDB keeps photos as files, which localStorage cannot.
const DB_NAME = 'petpal-memories';
const MEMORIES = 'memories';
const ACTIVE = 'active';
const CURRENT = 'current';

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(MEMORIES, { keyPath: 'id' }).createIndex('owner', 'owner');
      request.result.createObjectStore(ACTIVE);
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
export const putMemory = memory => run([MEMORIES], 'readwrite', store => store.put(memory));
// Several memories change together or not at all.
export const applyChanges = ({ put, remove }) => run([MEMORIES], 'readwrite', store => {
  remove.forEach(id => store.delete(id));
  put.forEach(memory => store.put(memory));
});

// The walk in progress, kept so it survives the app being closed.
export const readActive = () => run([ACTIVE], 'readonly', store => store.get(CURRENT)).then(read);
export const writeActive = walk => run([ACTIVE], 'readwrite', store => store.put(walk, CURRENT));
export const clearActive = () => run([ACTIVE], 'readwrite', store => store.delete(CURRENT));

// Saving the memory and closing the walk happen together or not at all.
export const saveWalk = memory => run([MEMORIES, ACTIVE], 'readwrite', (memories, active) => {
  memories.put(memory);
  active.delete(CURRENT);
});
