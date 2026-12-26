import { Capacitor } from '@capacitor/core';
import { BackgroundGeolocation } from '@capgo/background-geolocation';
import { Keeper } from './keeper';
import * as store from './memoryStore';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn() } }));
vi.mock('@capgo/background-geolocation', () => ({
  BackgroundGeolocation: { start: vi.fn(), stop: vi.fn(), getLocationLog: vi.fn(), clearLocationLog: vi.fn(), openSettings: vi.fn(), checkPermissions: vi.fn() },
}));
vi.mock('./keeper', () => ({ Keeper: { guardWalk: vi.fn(async () => {}), releaseWalk: vi.fn(async () => {}) } }));
vi.mock('./memoryStore', () => ({
  readActive: vi.fn(), writeActive: vi.fn(), clearActive: vi.fn(), saveWalk: vi.fn(), getMemory: vi.fn(), putMemory: vi.fn(),
}));

const T0 = Date.parse('2026-12-26T09:00:00Z');
const MIN = 60000;
const words = { title: 'Out', message: 'Walking' };
let engine;
let log;
let deliver;

const fix = (minute, metres) => ({ latitude: 44.4 + metres / 111195, longitude: 26.1, accuracy: 6, time: T0 + 1000 + minute * MIN });
// 400 m out and back in ten minutes, then ten minutes at home.
const loop = Array.from({ length: 121 }, (_, i) => fix(i / 6, i > 60 ? 0 : 400 - Math.abs(i - 30) / 30 * 400));

beforeEach(async () => {
  vi.useFakeTimers({ now: T0 });
  vi.resetModules();
  log = [];
  Capacitor.isNativePlatform.mockReturnValue(true);
  BackgroundGeolocation.start.mockImplementation((_options, callback) => { deliver = callback; return Promise.resolve('1'); });
  BackgroundGeolocation.stop.mockResolvedValue();
  BackgroundGeolocation.clearLocationLog.mockImplementation(async () => { log = []; });
  BackgroundGeolocation.getLocationLog.mockImplementation(async ({ afterId, limit }) => (
    { entries: log.map((entry, i) => ({ ...entry, id: i + 1 })).filter(entry => entry.id > afterId).slice(0, limit) }));
  BackgroundGeolocation.checkPermissions.mockResolvedValue({ location: 'denied' });
  store.readActive.mockResolvedValue(undefined);
  store.writeActive.mockResolvedValue();
  store.clearActive.mockResolvedValue();
  store.saveWalk.mockResolvedValue();
  engine = await import('./walkEngine');
});
afterEach(() => { vi.useRealTimers(); });

const start = () => engine.startWalk({ owner: 'ana', animal: { id: 'a1', name: 'Theo' }, words });
const settle = () => vi.advanceTimersByTimeAsync(0);
const saved = () => store.saveWalk.mock.calls[0][0];
const active = { id: 'w1', owner: 'ana', animalId: 'a1', animalName: 'Theo', startedAt: T0, location: 'on', photos: [] };
const restore = (owner = 'ana') => engine.restoreWalk({ owner, wordsFor: () => words });

test('a walk that comes home saves itself and stops the location', async () => {
  await start();
  for (const item of loop) { vi.setSystemTime(item.time); deliver(item); }
  await settle();
  expect(saved()).toMatchObject({ owner: 'ana', animalId: 'a1', check: { endedBy: 'home' } });
  expect(store.saveWalk).toHaveBeenCalledTimes(1);
  expect(BackgroundGeolocation.stop).toHaveBeenCalled();
  expect(engine.getWalkState()).toMatchObject({ walk: null, notice: { kind: 'saved' } });
});

test('fixes the sleeping app missed are read from the log when it is opened', async () => {
  await start();
  log = loop;
  vi.setSystemTime(loop.at(-1).time);
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(saved().check).toMatchObject({ endedBy: 'home', fixes: expect.any(Number) });
  expect(saved().distance).toBeGreaterThan(700);
  // The walk ended on arrival, not when the app was opened.
  expect(saved().endedAt).toBeLessThan(T0 + 12 * MIN);
});

test('a walk goes on after the app was closed and reopened soon after', async () => {
  store.readActive.mockResolvedValue(active);
  log = loop.slice(0, 20);
  vi.setSystemTime(log.at(-1).time + 5 * MIN);
  expect(await restore()).toBe(true);
  expect(engine.getWalkState().walk.distance).toBeGreaterThan(200);
  expect(BackgroundGeolocation.start).toHaveBeenCalledTimes(1);
  expect(BackgroundGeolocation.clearLocationLog).not.toHaveBeenCalled();
});

test('a walk found hours later is saved up to the last known moment', async () => {
  store.readActive.mockResolvedValue(active);
  log = loop.slice(0, 30);
  const lastSeen = log.at(-1).time;
  vi.setSystemTime(lastSeen + 45 * MIN);
  expect(await restore()).toBe(true);
  expect(saved()).toMatchObject({ endedAt: lastSeen, check: { endedBy: 'closed' } });
  expect(BackgroundGeolocation.start).not.toHaveBeenCalled();
});

test('a walk that came home while PetPal was closed ends at the moment of arrival', async () => {
  store.readActive.mockResolvedValue(active);
  // GPS goes quiet indoors, a minute after coming home.
  log = loop.slice(0, 67);
  vi.setSystemTime(T0 + 5 * 60 * MIN);
  expect(await restore()).toBe(true);
  expect(saved().check.endedBy).toBe('home');
  expect(saved().endedAt).toBeLessThan(T0 + 12 * MIN);
  expect(Keeper.releaseWalk).toHaveBeenCalled();
});

test('a phone that went silent was not standing still: what is known is saved', async () => {
  store.readActive.mockResolvedValue(active);
  log = Array.from({ length: 31 }, (_, i) => fix(i / 6, 0));
  const lastSeen = log.at(-1).time;
  vi.setSystemTime(T0 + 6 * 60 * MIN);
  expect(await restore()).toBe(true);
  expect(saved()).toMatchObject({ endedAt: lastSeen, check: { endedBy: 'closed' } });
});

test('a walk of which nothing is known is not dropped in silence', async () => {
  store.readActive.mockResolvedValue(active);
  vi.setSystemTime(T0 + 6 * 60 * MIN);
  expect(await restore()).toBe(true);
  expect(store.saveWalk).not.toHaveBeenCalled();
  expect(engine.getWalkState().notice.kind).toBe('lost');
});

test('the walk goes on when PetPal is closed, and sends its places nowhere', async () => {
  await start();
  const { url } = BackgroundGeolocation.start.mock.calls[0][0];
  expect(url).toBeTruthy();
  expect(() => new URL(url)).toThrow();
  expect(Keeper.guardWalk).toHaveBeenCalledWith({});
});

test('a walk picked up again still knows where home is', async () => {
  store.readActive.mockResolvedValue(active);
  log = loop.slice(0, 20);
  vi.setSystemTime(log.at(-1).time + MIN);
  await restore();
  expect(Keeper.guardWalk).toHaveBeenCalledWith({ latitude: loop[0].latitude, longitude: loop[0].longitude });
});

test('location left on without a walk is turned off', async () => {
  expect(await restore()).toBe(false);
  expect(BackgroundGeolocation.stop).toHaveBeenCalled();
});

test("another account never sees someone else's walk", async () => {
  store.readActive.mockResolvedValue(active);
  expect(await restore('mihai')).toBe(false);
  expect(engine.getWalkState().walk).toBeNull();
});

test('without location the walk counts time until End now', async () => {
  await start();
  deliver(undefined, { code: 'NOT_AUTHORIZED' });
  expect(engine.getWalkState().walk.location).toBe('off');
  vi.setSystemTime(T0 + 25 * MIN);
  await engine.endWalk();
  expect(saved()).toMatchObject({ endedAt: T0 + 25 * MIN, distance: null, check: { endedBy: 'button' } });
});

test('a mistaken tap saves nothing', async () => {
  await start();
  vi.setSystemTime(T0 + 5000);
  await engine.endWalk();
  expect(store.saveWalk).not.toHaveBeenCalled();
  expect(engine.getWalkState().notice.kind).toBe('nothing');
});

test('a walk that cannot be saved is kept, and End now tries again', async () => {
  store.saveWalk.mockRejectedValueOnce(new Error('QuotaExceededError'));
  await start();
  vi.setSystemTime(T0 + 10 * MIN);
  await engine.endWalk();
  expect(engine.getWalkState()).toMatchObject({ walk: { animalName: 'Theo' }, notice: { kind: 'failed' } });
  await engine.endWalk();
  expect(engine.getWalkState()).toMatchObject({ walk: null, notice: { kind: 'saved' } });
});

test('photos belong to the walk, also one taken as it ended', async () => {
  await start();
  await engine.addPhoto('first');
  await engine.endWalk();
  expect(saved().photos).toEqual(['first']);
  store.getMemory.mockResolvedValue(saved());
  await engine.addPhoto('second');
  expect(store.putMemory.mock.calls[0][0].photos).toEqual(['first', 'second']);
});

test('signing out while a walk is being restored leaves it alone', async () => {
  store.readActive.mockResolvedValue(active);
  let signedIn = true;
  BackgroundGeolocation.getLocationLog.mockImplementation(async () => { signedIn = false; return { entries: [] }; });
  expect(await engine.restoreWalk({ owner: 'ana', wordsFor: () => words, isCurrent: () => signedIn })).toBe(false);
  expect(engine.getWalkState().walk).toBeNull();
  expect(BackgroundGeolocation.start).not.toHaveBeenCalled();
});

test('turning location on in the settings starts recording the same walk', async () => {
  await start();
  deliver(undefined, { code: 'NOT_AUTHORIZED' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(BackgroundGeolocation.start).toHaveBeenCalledTimes(1);
  BackgroundGeolocation.checkPermissions.mockResolvedValue({ location: 'granted' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(engine.getWalkState().walk.location).toBe('on');
  expect(BackgroundGeolocation.start).toHaveBeenCalledTimes(2);
  deliver(loop[0]);
  expect(engine.getWalkState().walk.found).toBe(true);
});
