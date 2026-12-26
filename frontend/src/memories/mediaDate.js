// When a photo or video from the gallery was taken, read from the file itself,
// so that nobody has to choose a day.

const EARLIEST = Date.UTC(1990, 0, 1);
const HOUR = 3600000;
// A file the phone cannot date is given the moment it was picked.
const JUST_NOW_MS = 2 * 60000;
const HEAD_BYTES = 512 * 1024;
const EXIF_POINTER = 0x8769;
const DATE_TAKEN = 0x9003;
const SECONDS_1904_TO_1970 = 2082844800;

const possible = at => (at >= EARLIEST && at <= Date.now() + 24 * HOUR ? at : null);
const bytes = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
const text = (view, at, length) => Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(at + i))).join('');

function find(view, word) {
  const codes = [...word].map(letter => letter.charCodeAt(0));
  for (let at = 0; at <= view.byteLength - codes.length; at += 1) {
    if (codes.every((code, i) => view.getUint8(at + i) === code)) return at;
  }
  return -1;
}

// The value stored under a tag in one table of the EXIF block.
function exifValue(view, table, tag, little) {
  const count = view.getUint16(table, little);
  for (let i = 0; i < count; i += 1) {
    const entry = table + 2 + i * 12;
    if (view.getUint16(entry, little) === tag) return view.getUint32(entry + 8, little);
  }
  return null;
}

// EXIF writes the clock on the wall, without a time zone.
async function photoTakenAt(file) {
  const view = await bytes(file, 0, HEAD_BYTES);
  const marker = find(view, 'Exif\0\0');
  if (marker < 0) return null;
  const start = marker + 6;
  const little = view.getUint16(start) === 0x4949;
  const details = exifValue(view, start + view.getUint32(start + 4, little), EXIF_POINTER, little);
  if (details === null) return null;
  const date = exifValue(view, start + details, DATE_TAKEN, little);
  if (date === null) return null;
  const parts = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text(view, start + date, 19));
  return parts && new Date(+parts[1], parts[2] - 1, +parts[3], +parts[4], +parts[5], +parts[6]).getTime();
}

// MP4 and MOV files are a row of boxes; the film's own date is in the "moov" box.
async function videoTakenAt(file) {
  for (let at = 0; at + 16 <= file.size;) {
    const head = await bytes(file, at, at + 16);
    const long = head.getUint32(0) === 1;
    const size = long ? Number(head.getBigUint64(8)) : head.getUint32(0);
    if (text(head, 4, 4) === 'moov') {
      const box = await bytes(file, at, at + 4096);
      const film = find(box, 'mvhd');
      if (film < 0) return null;
      const seconds = box.getUint8(film + 4) === 1 ? Number(box.getBigUint64(film + 8)) : box.getUint32(film + 8);
      return seconds && (seconds - SECONDS_1904_TO_1970) * 1000;
    }
    if (size < 8) return null;
    at += size;
  }
  return null;
}

const NAMED_DATE = /(?:^|\D)((?:19|20)\d\d)[-_]?(0[1-9]|1[0-2])[-_]?(0[1-9]|[12]\d|3[01])(?:\D|$)/;
function dateInName(name) {
  const parts = NAMED_DATE.exec(name);
  return parts && new Date(+parts[1], parts[2] - 1, +parts[3], 12).getTime();
}

// `exact` means the file itself knows the time it was taken, not only a day.
// `arrived` means the day is when the file reached this phone (a photo from
// WhatsApp has lost its own date), not when it was taken.
export async function dateOf(file) {
  let taken = null;
  // A cut or damaged date is the same as no date.
  try { taken = possible(await (file.type.startsWith('video/') ? videoTakenAt(file) : photoTakenAt(file))); }
  catch { taken = null; }
  if (taken) return { at: taken, exact: true, arrived: false };
  const named = possible(dateInName(file.name));
  if (named) return { at: named, exact: false, arrived: /-WA\d|whatsapp/i.test(file.name) };
  if (possible(file.lastModified) && Date.now() - file.lastModified > JUST_NOW_MS) return { at: file.lastModified, exact: false, arrived: true };
  return { at: null, exact: false, arrived: false };
}
