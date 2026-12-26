import { Capacitor } from '@capacitor/core';
import { BackgroundGeolocation } from '@capgo/background-geolocation';
import { Keeper } from './keeper';
import { addFix, createTrack, endNow, tick } from './walkTracker';
import { clearActive, getMemory, putMemory, readActive, saveWalk, writeActive } from './memoryStore';

// One walk at a time, for the whole app: it keeps going while the person looks
// at another part of PetPal, or has the phone locked in a pocket.
//
// On the phone the location plugin also writes every fix to a log from native
// code. That log is the truth: whenever the app comes back to the screen, or
// starts again after it was closed, the walk is rebuilt from the log.

const TICK_MS = 15000;
// Reopened later than this after the last fix, the walk is saved as it was.
const RESUME_WITHIN_MS = 30 * 60000;
// Shorter than this without a photo was a mistaken tap.
const WORTH_SAVING_MS = 60000;
const LOG_PAGE = 5000;
// With an address to send locations to, the plugin goes on when the person
// closes PetPal; without one it stops there. This is no address, so that nothing
// is ever sent: each try ends on the phone. The log is all that is needed.
const NOWHERE = 'none';

const listeners = new Set();
let walk = null;
let track = null;
let pendingFixes = null;
let timer = null;
let notification = null;
let finishing = null;
let notice = null;
let state = { walk: null, notice: null };

function emit() {
  state = {
    walk: walk && {
      id: walk.id, animalId: walk.animalId, animalName: walk.animalName, startedAt: walk.startedAt, location: walk.location,
      photos: walk.photos, distance: track.distance, path: [...track.path], home: track.homeSince !== null, found: Boolean(track.start),
    },
    notice,
  };
  listeners.forEach(listener => listener());
}

export const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const getWalkState = () => state;

// What just happened: 'saved' (with the memory), 'nothing', 'lost' or 'failed'.
function tell(kind, memory) { notice = { kind, id: memory?.id || null, animalId: memory?.animalId || null, key: Date.now() }; }
export function dismissNotice() { if (notice) { notice = null; emit(); } }

const usesLog = () => Capacitor.isNativePlatform();

async function readLog(since) {
  const fixes = [];
  for (let afterId = 0; ;) {
    const { entries } = await BackgroundGeolocation.getLocationLog({ afterId, limit: LOG_PAGE });
    fixes.push(...entries.filter(entry => entry.time >= since));
    if (entries.length < LOG_PAGE) return fixes;
    afterId = entries[entries.length - 1].id;
  }
}

function receive(fix) {
  if (!walk || !fix?.time) return;
  if (pendingFixes) { pendingFixes.push(fix); return; }
  addFix(track, fix);
  settle();
}

function settle() {
  if (track?.ended) finish();
  else emit();
}

// Rebuilds the walk from the native log; the live callback may have been
// asleep while the phone was in a pocket.
async function catchUp() {
  if (!walk || pendingFixes || finishing) return;
  if (walk.location === 'on' && usesLog()) {
    const current = walk;
    pendingFixes = [];
    try {
      const rebuilt = (await readLog(current.startedAt)).reduce(addFix, createTrack(current.startedAt));
      // An empty or shorter log must never replace a walk already in memory.
      if (walk === current && rebuilt.fixes >= track.fixes) track = rebuilt;
    } catch (error) { console.warn('Walk log not read', error?.message); }
    const waiting = pendingFixes;
    pendingFixes = null;
    if (walk !== current) return;
    waiting.forEach(fix => addFix(track, fix));
  }
  tick(track, Date.now());
  settle();
}

// The person may be coming back from the settings, where they turned it on.
async function retryLocation() {
  const { id } = walk;
  const { location } = await BackgroundGeolocation.checkPermissions().catch(() => ({}));
  if (location !== 'granted' || walk?.id !== id || walk.location !== 'off' || track.ended || finishing) return;
  walk = { ...walk, location: 'on' };
  writeActive(walk).catch(() => {});
  startLocation(notification);
  emit();
}

const onVisible = () => {
  if (document.visibilityState !== 'visible') return;
  catchUp();
  if (walk?.location === 'off') retryLocation();
};

function watch() {
  clearInterval(timer);
  timer = setInterval(() => { if (walk && !pendingFixes) { tick(track, Date.now()); settle(); } }, TICK_MS);
  document.addEventListener('visibilitychange', onVisible);
}
function unwatch() {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', onVisible);
}

function locationOff(current) {
  if (walk !== current || track.start) return;
  walk = { ...walk, location: 'off' };
  writeActive(walk).catch(() => {});
  emit();
}

function startLocation(words, retry = true) {
  const current = walk;
  notification = words;
  BackgroundGeolocation.start({
    backgroundTitle: words.title, backgroundMessage: words.message,
    requestPermissions: true, stale: false, distanceFilter: 0, minIntervalMs: 2000,
    // Indoors GPS goes quiet; Wi-Fi based fixes notice that you are home.
    networkFallback: true, locationLog: true, url: NOWHERE,
  }, (fix, error) => {
    if (walk?.id !== current.id) return;
    if (!error) { receive(fix); return; }
    // The page was reloaded while the service was still running.
    if (error.code === 'ALREADY_STARTED' && retry) {
      BackgroundGeolocation.stop().catch(() => {}).then(() => { if (walk?.id === current.id) startLocation(words, false); });
      return;
    }
    // In a browser, code 3 only means that this fix took too long.
    if (error.code !== '3') locationOff(walk);
  }).catch(() => locationOff(walk));
  if (usesLog()) Keeper.guardWalk(track.start ? { latitude: track.start[0], longitude: track.start[1] } : {}).catch(() => {});
}

async function stopLocation() {
  await BackgroundGeolocation.stop().catch(() => {});
  if (usesLog()) await Keeper.releaseWalk().catch(() => {});
}

export async function startWalk({ owner, animal, words }) {
  if (walk || finishing) return;
  const startedAt = Date.now();
  walk = { id: crypto.randomUUID(), owner, animalId: animal?.id || null, animalName: animal?.name || '', startedAt, location: 'on', photos: [] };
  track = createTrack(startedAt);
  notice = null;
  emit();
  const current = walk;
  try {
    await writeActive(current);
    if (usesLog()) await BackgroundGeolocation.clearLocationLog();
  } catch (error) { console.warn('Walk not kept for restarts', error?.message); }
  if (walk?.id !== current.id) return;
  watch();
  startLocation(words);
}

// After a restart. Resolves to true when there is something to show: a walk
// still going, or one that ended while the app was closed. `isCurrent` turns
// false when the account changes meanwhile; nothing may be restored after that.
export async function restoreWalk({ owner, wordsFor, isCurrent = () => true }) {
  await finishing;
  if (walk) return walk.owner === owner;
  const saved = await readActive().catch(() => null);
  // Nobody could end a recording that belongs to no walk here.
  if (saved === undefined || (saved && saved.owner !== owner)) { if (!walk) await stopLocation(); return false; }
  if (!saved) return false;
  const rebuilt = createTrack(saved.startedAt);
  if (saved.location === 'on' && usesLog()) {
    try { (await readLog(saved.startedAt)).reduce(addFix, rebuilt); }
    catch (error) { console.warn('Walk log not read', error?.message); }
  }
  if (!isCurrent() || walk || finishing) return false;
  walk = saved;
  track = rebuilt;
  const lastSeen = track.lastFixAt ?? saved.startedAt;
  const silent = saved.location === 'on' && Date.now() - lastSeen > RESUME_WITHIN_MS;
  // GPS goes quiet at home. Anywhere else a long silence says nothing, least of
  // all that the phone stood still, so the walk ends with the last thing known.
  tick(track, silent && track.homeSince === null ? lastSeen : Date.now());
  if (silent && !track.ended) {
    endNow(track, lastSeen);
    track.ended.reason = 'closed';
  }
  if (track.ended) { await finish(); return true; }
  watch();
  notification = wordsFor(saved.animalName);
  if (saved.location === 'on') startLocation(notification);
  emit();
  return true;
}

function finish() {
  finishing ??= (async () => {
    const { ended } = track;
    const memory = {
      id: walk.id, owner: walk.owner, kind: 'walk', animalId: walk.animalId, animalName: walk.animalName,
      startedAt: walk.startedAt, endedAt: ended.at, photos: walk.photos,
      path: track.path, distance: track.path.length > 1 ? track.distance : null,
      // How well the recording went, for testing on real walks. No places in it.
      check: {
        endedBy: ended.reason, fixes: track.fixes, longestGapMs: track.longestGapMs, location: walk.location,
        startAccuracy: track.startAccuracy, startDelayMs: track.firstFixAt === null ? null : track.firstFixAt - walk.startedAt,
      },
    };
    await stopLocation();
    try {
      if (memory.photos.length || memory.endedAt - memory.startedAt >= WORTH_SAVING_MS) {
        await saveWalk(memory);
        tell('saved', memory);
      } else {
        await clearActive();
        tell(ended.reason === 'closed' ? 'lost' : 'nothing');
      }
    } catch (error) {
      // Storage is full or broken: keep the walk, so End now can try again.
      console.warn('Walk not saved', error?.message);
      tell('failed');
      return;
    }
    unwatch();
    walk = null;
    track = null;
    if (usesLog()) await BackgroundGeolocation.clearLocationLog().catch(() => {});
  })().finally(() => { finishing = null; emit(); });
  return finishing;
}

export async function endWalk() {
  if (!walk) return;
  if (usesLog()) await catchUp();
  if (!walk) return;
  if (!track.ended) endNow(track, Date.now());
  await finish();
}

// A photo taken as the walk ended still belongs to it.
export async function addPhoto(photo) {
  if (walk && !finishing) {
    walk = { ...walk, photos: [...walk.photos, photo] };
    emit();
    await writeActive(walk);
    return;
  }
  await finishing;
  const memory = notice?.kind === 'saved' && await getMemory(notice.id);
  if (!memory) throw new Error('No walk for this photo.');
  await putMemory({ ...memory, photos: [...memory.photos, photo] });
  tell('saved', memory);
  emit();
}

export const openLocationSettings = () => BackgroundGeolocation.openSettings().catch(() => {});
