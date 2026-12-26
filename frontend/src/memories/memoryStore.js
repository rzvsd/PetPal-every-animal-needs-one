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

export async function listMemories(owner) {
  const all = await run([MEMORIES], 'readonly', store => store.index('owner').getAll(owner));
  return all.sort((a, b) => b.startedAt - a.startedAt);
}
export const getMemory = id => run([MEMORIES], 'readonly', store => store.get(id));
export const putMemory = memory => run([MEMORIES], 'readwrite', store => store.put(memory));
export const deleteMemory = id => run([MEMORIES], 'readwrite', store => store.delete(id));

// The walk in progress, kept so it survives the app being closed.
export const readActive = () => run([ACTIVE], 'readonly', store => store.get(CURRENT));
export const writeActive = walk => run([ACTIVE], 'readwrite', store => store.put(walk, CURRENT));
export const clearActive = () => run([ACTIVE], 'readwrite', store => store.delete(CURRENT));

// Saving the memory and closing the walk happen together or not at all.
export const saveWalk = memory => run([MEMORIES, ACTIVE], 'readwrite', (memories, active) => {
  memories.put(memory);
  active.delete(CURRENT);
});
