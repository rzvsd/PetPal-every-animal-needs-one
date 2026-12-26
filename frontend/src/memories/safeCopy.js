import { Capacitor, registerPlugin } from '@capacitor/core';
import { dayOf } from './filing';
import { forgetMemories, isSettled, listMemories, settle } from './memoryStore';

// What survives a lost phone, without a PetPal server: a small copy of the
// memories (days, words, routes and little pictures) in the one folder that
// Android's own backup saves. Android brings the folder back when PetPal is
// installed again, and the memories return from it. The full photos and videos
// stay in the phone's gallery.
const Keeper = registerPlugin('MemoryKeeper');
const onPhone = () => Capacitor.isNativePlatform();

// Android saves nothing at all of an app with more than 25 MB, so this stays well under.
export const COPY_BYTES = 20 * 1024 * 1024;
// What a file takes in a backup beside its own bytes.
const FILE_EXTRA = 1536;
const AT_ONCE = 20;
// About a metre: enough to draw a route, and a third of the size.
const DEGREES = 100000;

const bookName = owner => `${owner}.book`;
const pictureName = (owner, photo) => `${owner}.${photo.id}.jpg`;

// The bridge to Android carries text only. In parts: a whole photo is too long for one call.
async function toText(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let letters = '';
  for (let at = 0; at < bytes.length; at += 32768) letters += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(letters);
}
const toBlob = (text, type) => new Blob([Uint8Array.from(atob(text), letter => letter.charCodeAt(0))], { type });
const through = (blob, stream) => new Response(blob.stream().pipeThrough(stream)).blob();

export function packBook(memories) {
  const bare = memories.map(memory => ({
    ...memory,
    ...(memory.path && { path: memory.path.map(([lat, lon, at]) => [Math.round(lat * DEGREES) / DEGREES, Math.round(lon * DEGREES) / DEGREES, at]) }),
    photos: memory.photos.map(({ blob, still, thumb, small, ...photo }) => photo),
  }));
  return through(new Blob([JSON.stringify(bare)]), new CompressionStream('gzip'));
}
export const openBook = async blob => JSON.parse(await (await through(blob, new DecompressionStream('gzip'))).text());

// The newest pictures that fit in the room there is.
export function picturesThatFit(memories, room) {
  const chosen = [];
  let left = room;
  for (const photo of memories.flatMap(memory => memory.photos)) {
    if (!photo.thumb) continue;
    left -= photo.thumb.size + FILE_EXTRA;
    if (left < 0) break;
    chosen.push(photo);
  }
  return chosen;
}

async function restore(owner) {
  if (await isSettled(owner)) return;
  const { files } = await Keeper.list();
  const names = new Set(files.map(file => file.name));
  let returned = [];
  if (names.has(bookName(owner))) {
    const { data } = await Keeper.read({ name: bookName(owner) });
    const book = await openBook(toBlob(data)).catch(error => { console.warn('Copy of the memories not readable', error?.message); return []; });
    const here = new Set((await listMemories(owner)).map(memory => memory.id));
    returned = book.filter(memory => memory.owner === owner && !here.has(memory.id));
    const photos = returned.flatMap(memory => memory.photos);
    for (let i = 0; i < photos.length; i += AT_ONCE) {
      await Promise.all(photos.slice(i, i + AT_ONCE).map(async photo => {
        photo.small = true;
        const name = pictureName(owner, photo);
        if (names.has(name)) photo.thumb = toBlob((await Keeper.read({ name })).data, 'image/jpeg');
      }));
    }
  }
  await settle(owner, returned);
}

async function copy(owner) {
  await restore(owner);
  const memories = await listMemories(owner);
  const { files } = await Keeper.list();
  const mine = new Set(files.map(file => file.name).filter(name => name.startsWith(`${owner}.`)));
  const book = await packBook(memories);
  const others = files.filter(file => !mine.has(file.name)).reduce((sum, file) => sum + file.size + FILE_EXTRA, 0);
  const pictures = new Map(picturesThatFit(memories, COPY_BYTES - others - book.size - FILE_EXTRA).map(photo => [pictureName(owner, photo), photo]));
  // Old ones go first, so that the folder is never over the limit. The book is
  // last: it never names a picture that is still on its way.
  const gone = [...mine].filter(name => name !== bookName(owner) && !pictures.has(name));
  if (gone.length) await Keeper.remove({ names: gone });
  const missing = [...pictures].filter(([name]) => !mine.has(name));
  for (let i = 0; i < missing.length; i += AT_ONCE) {
    await Keeper.write({ files: await Promise.all(missing.slice(i, i + AT_ONCE).map(async ([name, photo]) => ({ name, data: await toText(photo.thumb) }))) });
  }
  const data = await toText(book);
  // The same book is not written again: Android then has nothing new to save.
  if (mine.has(bookName(owner)) && (await Keeper.read({ name: bookName(owner) })).data === data) return;
  await Keeper.write({ files: [{ name: bookName(owner), data }] });
}

// One at a time: a copy must never be written over one that is still coming back.
let queue = Promise.resolve();
function inTurn(work) {
  if (!onPhone()) return Promise.resolve();
  const turn = queue.then(work);
  queue = turn.catch(() => {});
  return turn;
}
// Once settled there is nothing to wait for, also while a copy is being made.
export const restoreCopy = async owner => { if (onPhone() && !await isSettled(owner)) await inTurn(() => restore(owner)); };
export const keepCopy = owner => inTurn(() => copy(owner));

// With the account gone, nobody could open its memories again.
export async function forgetEverything(owner) {
  await forgetMemories(owner);
  await inTurn(async () => {
    const { files } = await Keeper.list();
    await Keeper.remove({ names: files.map(file => file.name).filter(name => name.startsWith(`${owner}.`)) });
  });
}

// A photo taken on a walk goes to the gallery like any other, so it does not
// depend on PetPal. Tells whether it did; the walk goes on either way.
export async function saveToGallery(file) {
  if (!onPhone()) return false;
  const now = new Date();
  const clock = [now.getHours(), now.getMinutes(), now.getSeconds()].map(part => String(part).padStart(2, '0')).join('');
  try {
    await Keeper.saveToGallery({ name: `${dayOf(now).replaceAll('-', '')}_${clock}.jpg`, data: await toText(file) });
    return true;
  } catch (error) {
    console.warn('Photo not saved in the gallery', error?.message);
    return false;
  }
}
