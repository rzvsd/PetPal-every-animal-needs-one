import { prepareImageForUpload } from '../services/imageUpload';
import { dateOf } from './mediaDate';

export const MAX_VIDEO_SECONDS = 60;
const PHOTO_PX = 2048;
const THUMB_PX = 360;
const VIDEO_WAIT_MS = 15000;
const SECOND_TRY_MS = 700;
const PRINT_BYTES = 1024 * 1024;

const failure = code => Object.assign(new Error(`Not added: ${code}`), { code });

function next(video, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(failure('UNREADABLE')), VIDEO_WAIT_MS);
    const settle = act => () => { clearTimeout(timer); act(); };
    video.addEventListener(event, settle(resolve), { once: true });
    video.addEventListener('error', settle(() => reject(failure('UNREADABLE'))), { once: true });
  });
}

// Checks the length and takes the picture that stands for the video.
async function stillOf(file) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const loaded = next(video, 'loadeddata');
    video.src = url;
    await loaded;
    if (video.duration > MAX_VIDEO_SECONDS + 1) throw failure('TOO_LONG');
    const sought = next(video, 'seeked');
    video.currentTime = Math.min(0.5, video.duration / 2);
    await sought;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

// The same photo has the same print on every phone. Its name does not: Android's
// picker gives a number that belongs to one phone.
async function printOf(file) {
  const print = await crypto.subtle.digest('SHA-256', await file.slice(0, PRINT_BYTES).arrayBuffer());
  return [...new Uint8Array(print, 0, 12)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function prepare(file) {
  const video = file.type.startsWith('video/');
  const date = await dateOf(file);
  const picture = video && await stillOf(file);
  // One after the other, and the small one from the result: a full photo takes a lot of memory.
  const blob = video ? file : await prepareImageForUpload(file, PHOTO_PX);
  const thumb = await prepareImageForUpload(picture || blob, THUMB_PX);
  return { id: crypto.randomUUID(), key: `${file.size}:${date.exact ? date.at : await printOf(file)}`, ...date, video, blob, thumb, ...(video && { still: picture }) };
}

// One photo or video, ready to keep. Photos are made smaller, which also drops
// where they were taken; videos stay whole.
export async function prepareMedia(file) {
  try { return await prepare(file); }
  catch (error) {
    // A phone short of memory can fail on a good photo, and open it a moment later.
    if (error?.code !== 'IMAGE_UNREADABLE') throw error;
    await new Promise(resolve => setTimeout(resolve, SECOND_TRY_MS));
    return prepare(file);
  }
}
