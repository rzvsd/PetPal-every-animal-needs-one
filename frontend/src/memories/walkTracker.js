// Turns raw location fixes into a walk, and decides when the walk is over.
// Pure and time-driven by the fixes themselves, so the same code can follow a
// walk live or replay the phone's location log after the app was closed.

export const RULES = {
  // Fixes less precise than this say too little about where the phone is.
  usableAccuracyM: 50,
  // Only precise fixes are drawn and measured.
  routeAccuracyM: 30,
  // The start is the most precise fix in the first moments.
  startWindowMs: 15000,
  // The walk has really begun once the phone was this far from the start.
  leftM: 80,
  // Back home: this close to the start for this long. Passing the start on the
  // way takes well under this, so it does not end the walk.
  homeM: 40,
  homeMs: 120000,
  // Forgotten walks: no movement at all for an hour ends the walk where it stopped.
  stillM: 40,
  stillMs: 60 * 60000,
  // Faster than any walk or run: a GPS jump, unless it keeps happening.
  jumpMps: 12,
  // How much the position may drift per second between fixes, for smoothing.
  driftMps: 1.5,
};

const EARTH_M = 6371000;
const rad = degrees => degrees * Math.PI / 180;

export function metersBetween([lat1, lon1], [lat2, lon2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const pathLength = path => path.reduce((sum, point, i) => (i ? sum + metersBetween(path[i - 1], point) : 0), 0);

export function createTrack(startedAt) {
  return {
    startedAt,
    start: null, startAccuracy: null, firstFixAt: null,
    path: [], distance: 0,
    raw: null, smooth: null, spread: 0,
    lastFixAt: null, fixes: 0, longestGapMs: 0,
    farFixes: 0, left: false, homeSince: null,
    stillAt: null, stillSince: null,
    jumps: 0,
    ended: null,
  };
}

// Averages each fix with the ones before it, trusting precise fixes more (a
// one-dimensional Kalman filter). GPS wobble would otherwise add up to hundreds
// of metres that nobody walked.
function smoothen(track, here, error, time) {
  if (!track.smooth) {
    track.smooth = here;
    track.spread = error ** 2;
  } else {
    track.spread += (time - track.raw[2]) / 1000 * RULES.driftMps ** 2;
    const trust = track.spread / (track.spread + error ** 2);
    track.smooth = track.smooth.map((value, i) => value + trust * (here[i] - value));
    track.spread *= 1 - trust;
  }
  track.raw = [...here, time];
}

function end(track, at, reason) {
  const path = track.path.filter(point => point[2] <= at);
  if (reason === 'home') path.push([...track.start, at]);
  track.path = path;
  track.distance = pathLength(path);
  track.ended = { at: Math.max(at, track.startedAt), reason };
}

// Checks the rules that depend on time passing. Called with every fix and by a
// timer, because a phone that is indoors may stop getting fixes altogether.
export function tick(track, now) {
  if (track.ended) return track;
  if (track.homeSince !== null && now - track.homeSince >= RULES.homeMs) end(track, track.homeSince, 'home');
  else if (track.stillSince !== null && now - track.stillSince >= RULES.stillMs) end(track, track.stillSince, 'still');
  return track;
}

export function addFix(track, { latitude, longitude, accuracy, time }) {
  // The live callback and the replayed log can both deliver the same fix.
  if (track.ended || time < track.startedAt || (track.lastFixAt !== null && time <= track.lastFixAt)) return track;
  // Time that passed without a fix counts before this fix does.
  tick(track, time);
  if (track.ended) return track;

  track.longestGapMs = Math.max(track.longestGapMs, time - (track.lastFixAt ?? track.startedAt));
  track.lastFixAt = time;
  track.fixes += 1;
  const error = accuracy ?? Infinity;
  if (error > RULES.usableAccuracyM) return track;
  const here = [latitude, longitude];

  track.firstFixAt ??= time;
  if (!track.start || (time - track.firstFixAt <= RULES.startWindowMs && error < track.startAccuracy)) {
    track.start = here;
    track.startAccuracy = error;
    track.path = [[...here, time]];
    track.distance = 0;
    track.stillAt = here;
    track.stillSince = time;
    track.smooth = null;
    smoothen(track, here, error, time);
    return track;
  }

  const jump = Math.max(0, metersBetween(track.raw, here) - error) / Math.max(1, (time - track.raw[2]) / 1000) > RULES.jumpMps;
  track.jumps = jump ? track.jumps + 1 : 0;
  if (jump) {
    if (track.jumps < 3) return track;
    track.jumps = 0;
    track.smooth = null;
  }
  smoothen(track, here, error, time);

  const fromStart = metersBetween(track.start, here);
  track.farFixes = fromStart - error > RULES.leftM ? track.farFixes + 1 : 0;
  if (track.farFixes >= 2) track.left = true;
  if (track.left) {
    if (fromStart <= RULES.homeM) track.homeSince ??= time;
    else if (fromStart - error > RULES.homeM) track.homeSince = null;
  }

  if (metersBetween(track.stillAt, track.smooth) > RULES.stillM) {
    track.stillAt = track.smooth;
    track.stillSince = time;
  }

  const step = metersBetween(track.path[track.path.length - 1], track.smooth);
  if (error <= RULES.routeAccuracyM && step >= Math.max(10, error)) {
    track.path.push([...track.smooth, time]);
    track.distance += step;
  }
  return track;
}

// Ends the walk because the person said so.
export function endNow(track, now) {
  tick(track, now);
  if (!track.ended) end(track, now, 'button');
  return track;
}

// The route as an SVG path in a box, north up, keeping its shape.
export function drawRoute(path, width = 300, height = 240, margin = 24) {
  if (path.length < 2) return null;
  const squeeze = Math.cos(rad(path[0][0]));
  const xs = path.map(point => point[1] * squeeze);
  const ys = path.map(point => -point[0]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // A very short route is not blown up to fill the box.
  const smallest = 100 / EARTH_M * 180 / Math.PI;
  const scale = Math.min((width - 2 * margin) / Math.max(maxX - minX, smallest), (height - 2 * margin) / Math.max(maxY - minY, smallest));
  const points = path.map((_, i) => [
    width / 2 + (xs[i] - (minX + maxX) / 2) * scale,
    height / 2 + (ys[i] - (minY + maxY) / 2) * scale,
  ].map(value => Math.round(value * 10) / 10));
  return { d: `M${points.map(point => point.join(' ')).join('L')}`, start: points[0], end: points[points.length - 1] };
}
