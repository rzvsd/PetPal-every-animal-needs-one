import { dateOf } from './mediaDate';

const NOW = new Date(2026, 11, 26, 17, 0).getTime();
beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

const file = (parts, name, type, lastModified = NOW) => new File(parts, name, { type, lastModified });

// A photo's EXIF block with one date in it, in either byte order.
function photo(date, little) {
  const view = new DataView(new ArrayBuffer(80));
  const write = (at, word) => [...word].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  write(0, 'Exif\0\0');
  const tiff = 6;
  write(tiff, little ? 'II' : 'MM');
  view.setUint16(tiff + 2, 42, little);
  view.setUint32(tiff + 4, 8, little);
  const entry = (table, tag, value) => { view.setUint16(tiff + table, 1, little); view.setUint16(tiff + table + 2, tag, little); view.setUint32(tiff + table + 10, value, little); };
  entry(8, 0x8769, 26);
  entry(26, 0x9003, 44);
  write(tiff + 44, date);
  return new Uint8Array(view.buffer);
}

function video(takenAt) {
  const view = new DataView(new ArrayBuffer(24 + 8 + 28));
  const box = (at, size, name) => { view.setUint32(at, size); [...name].forEach((letter, i) => view.setUint8(at + 4 + i, letter.charCodeAt(0))); };
  box(0, 24, 'ftyp');
  box(24, 36, 'moov');
  box(32, 28, 'mvhd');
  view.setUint32(44, takenAt ? takenAt / 1000 + 2082844800 : 0);
  return new Uint8Array(view.buffer);
}

it.each([true, false])('reads the day a photo was taken (little endian: %s)', async little => {
  const jpeg = [new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 80]), photo('2025:07:14 18:30:05', little)];
  expect(await dateOf(file(jpeg, '1000170931.jpg', 'image/jpeg'))).toEqual({ at: new Date(2025, 6, 14, 18, 30, 5).getTime(), exact: true, arrived: false });
});

it('reads the day a video was taken', async () => {
  const at = Date.UTC(2024, 2, 3, 9);
  expect(await dateOf(file([video(at)], '1000170932.mp4', 'video/mp4'))).toEqual({ at, exact: true, arrived: false });
});

it.each([
  ['20230805_120102.jpg', [2023, 7, 5], false],
  ['IMG-20260714-WA0003.jpg', [2026, 6, 14], true],
  ['WhatsApp Image 2026-07-14 at 15.30.12.jpeg', [2026, 6, 14], true],
])('falls back to the day in the name %s', async (name, day, arrived) => {
  expect(await dateOf(file(['x'], name, 'image/jpeg'))).toEqual({ at: new Date(...day, 12).getTime(), exact: false, arrived });
});

it('uses the day the file reached the phone, and says so', async () => {
  const at = new Date(2026, 8, 1, 10).getTime();
  expect(await dateOf(file(['x'], '1000170933.jpg', 'image/jpeg', at))).toEqual({ at, exact: false, arrived: true });
});

it('never guesses today: no date at all stays unknown', async () => {
  const unknown = { at: null, exact: false, arrived: false };
  expect(await dateOf(file(['x'], '1000170934.jpg', 'image/jpeg', NOW - 1000))).toEqual(unknown);
  expect(await dateOf(file([photo('0000:00:00 00:00:00', true)], '1.jpg', 'image/jpeg'))).toEqual(unknown);
  expect(await dateOf(file([photo('2031:01:01 10:00:00', true)], '1.jpg', 'image/jpeg'))).toEqual(unknown);
  expect(await dateOf(file([photo('2025:07:14 18:30:05', true).slice(0, 40)], '1.jpg', 'image/jpeg'))).toEqual(unknown);
  expect(await dateOf(file([video(0)], '1.mp4', 'video/mp4'))).toEqual(unknown);
  expect(await dateOf(file([], '1.mp4', 'video/mp4'))).toEqual(unknown);
});
