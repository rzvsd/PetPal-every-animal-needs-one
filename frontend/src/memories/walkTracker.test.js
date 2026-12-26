import { addFix, createTrack, drawRoute, endNow, metersBetween, tick } from './walkTracker';

const HOME = [44.4268, 26.1025];
const T0 = 1_800_000_000_000;
const MIN = 60000;

// A small repeatable random source, so a failure can be reproduced.
function noise(seed) {
  let value = seed;
  return () => { value = (value * 16807) % 2147483647; return value / 2147483647; };
}

const at = (east, north) => [HOME[0] + north / 111195, HOME[1] + east / (111195 * Math.cos(HOME[0] * Math.PI / 180))];

// Walks through the points (metres east and north of home) and returns fixes.
// A point is [east, north] or { wait: ms }.
function fixesFor(points, { speed = 1.3, every = 2000, accuracy = 6, seed = 7, from = T0 } = {}) {
  const random = noise(seed);
  const wobble = () => (random() + random() - 1) * accuracy;
  const fixes = [];
  let time = from;
  let [x, y] = points[0];
  const emit = () => {
    const [latitude, longitude] = at(x + wobble(), y + wobble());
    fixes.push({ latitude, longitude, accuracy, time });
    time += every;
  };
  emit();
  for (const point of points.slice(1)) {
    if (point.wait) { for (const until = time + point.wait; time < until;) emit(); continue; }
    const steps = Math.max(1, Math.ceil(Math.hypot(point[0] - x, point[1] - y) / (speed * every / 1000)));
    const [dx, dy] = [(point[0] - x) / steps, (point[1] - y) / steps];
    for (let i = 0; i < steps; i += 1) { x += dx; y += dy; emit(); }
  }
  return fixes;
}

const follow = (fixes, startedAt = T0) => fixes.reduce(addFix, createTrack(startedAt));
const LOOP = [[0, 0], [400, 0], [400, 400], [0, 400], [0, 0]];

test('a loop ends by itself at home, at the moment of arrival', () => {
  const fixes = fixesFor([...LOOP, { wait: 5 * MIN }]);
  const arrived = fixesFor(LOOP).at(-1).time;
  const track = follow(fixes);
  expect(track.ended.reason).toBe('home');
  expect(Math.abs(track.ended.at - arrived)).toBeLessThan(MIN);
  expect(track.distance).toBeGreaterThan(1600 * 0.93);
  expect(track.distance).toBeLessThan(1600 * 1.07);
});

test.each([3, 11, 29, 101, 997])('an out-and-back walk with poor GPS still ends by itself (%i)', seed => {
  const track = follow(fixesFor([[0, 0], [700, 100], [0, 0], { wait: 5 * MIN }], { accuracy: 20, seed }));
  expect(track.ended.reason).toBe('home');
  expect(track.distance).toBeGreaterThan(1414 * 0.85);
  expect(track.distance).toBeLessThan(1414 * 1.2);
});

test.each([1.3, 0.8])('passing the start on the way does not end the walk (%f m/s)', speed => {
  const track = follow(fixesFor([[0, 0], [300, 0], [0, 0], [-500, 0]], { speed }));
  expect(track.ended).toBeNull();
});

test('waiting by the door before leaving does not end the walk', () => {
  const track = follow(fixesFor([[0, 0], { wait: 10 * MIN }, [300, 0]]));
  expect(track.ended).toBeNull();
});

test('a long stop in the park does not end the walk', () => {
  const track = follow(fixesFor([[0, 0], [500, 0], { wait: 40 * MIN }, [300, 0]]));
  expect(track.ended).toBeNull();
});

test('losing GPS indoors at home still ends the walk', () => {
  const fixes = fixesFor(LOOP);
  const track = follow(fixes);
  expect(track.ended).toBeNull();
  tick(track, fixes.at(-1).time + 3 * MIN);
  expect(track.ended.reason).toBe('home');
});

test('a forgotten walk ends where it stopped', () => {
  const fixes = fixesFor([[0, 0], [900, 0], { wait: 70 * MIN }]);
  const stopped = fixesFor([[0, 0], [900, 0]]).at(-1).time;
  const track = follow(fixes);
  expect(track.ended.reason).toBe('still');
  expect(Math.abs(track.ended.at - stopped)).toBeLessThan(2 * MIN);
});

test('a single GPS jump is ignored', () => {
  const fixes = fixesFor([[0, 0], [300, 0]]);
  const [latitude, longitude] = at(5000, 5000);
  fixes.splice(40, 0, { latitude, longitude, accuracy: 10, time: fixes[39].time + 1000 });
  expect(follow(fixes).distance).toBeLessThan(330);
});

test('standing still does not collect distance', () => {
  expect(follow(fixesFor([[0, 0], { wait: 30 * MIN }], { accuracy: 8 })).distance).toBeLessThan(60);
});

test('replaying fixes that already arrived changes nothing', () => {
  const fixes = fixesFor([[0, 0], [300, 200]]);
  const track = follow(fixes);
  const before = JSON.stringify(track);
  fixes.forEach(fix => addFix(track, fix));
  expect(JSON.stringify(track)).toBe(before);
});

test('imprecise fixes and fixes from before the walk are not used', () => {
  const [latitude, longitude] = HOME;
  const track = follow([{ latitude, longitude, accuracy: 5, time: T0 - 5000 }, { latitude, longitude, accuracy: 200, time: T0 + 1000 }]);
  expect(track.start).toBeNull();
  expect(track.fixes).toBe(1);
});

test('End now ends the walk at once, also without any location', () => {
  expect(endNow(createTrack(T0), T0 + 20 * MIN).ended).toEqual({ at: T0 + 20 * MIN, reason: 'button' });
  const fixes = fixesFor([[0, 0], [300, 0]]);
  const now = fixes.at(-1).time + 1000;
  expect(endNow(follow(fixes), now).ended).toEqual({ at: now, reason: 'button' });
});

test('the drawing keeps north up and stays inside its box', () => {
  const { d, start, end } = drawRoute([[...at(0, 0), 0], [...at(300, 0), 1], [...at(300, 600), 2]]);
  expect(d.startsWith('M')).toBe(true);
  expect(end[0]).toBeGreaterThan(start[0]);
  expect(end[1]).toBeLessThan(start[1]);
  for (const value of [...start, ...end]) { expect(value).toBeGreaterThanOrEqual(0); expect(value).toBeLessThanOrEqual(300); }
  expect(drawRoute([[...HOME, 0]])).toBeNull();
  expect(metersBetween(at(0, 0), at(300, 0))).toBeCloseTo(300, 0);
});
