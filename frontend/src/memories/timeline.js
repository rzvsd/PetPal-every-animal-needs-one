import { dayOf } from './filing';

const DAY = 24 * 3600000;

// Daily walks without a photo would bury the memories, so a run of them shares
// one page. The newest memory always has its own.
export function pagesOf(memories) {
  const pages = [];
  memories.forEach((memory, i) => {
    const plain = i > 0 && memory.kind === 'walk' && !memory.photos.length;
    const last = pages[pages.length - 1];
    if (plain && last?.walks) last.walks.push(memory);
    else pages.push({ id: memory.id, ...(plain ? { walks: [memory] } : { memory }) });
  });
  return pages.map(page => (page.walks?.length === 1 ? { id: page.id, memory: page.walks[0] } : page));
}
export const pageWith = (pages, id) => pages.findIndex(page => page.id === id || page.walks?.some(walk => walk.id === id));

// Months, newest first; walks without a photo are kept apart in each.
export function monthsOf(memories) {
  const months = [];
  memories.forEach(memory => {
    const key = memory.startedAt ? dayOf(memory.startedAt).slice(0, 7) : 'none';
    if (months[months.length - 1]?.key !== key) months.push({ key, startedAt: memory.startedAt, memories: [], walks: [] });
    months[months.length - 1][memory.photos.length ? 'memories' : 'walks'].push(memory);
  });
  return months;
}

// The memory with a photo from closest to this day in an earlier year, at most
// three days away. The most recent year wins.
export function yearsAgo(memories, now) {
  const today = new Date(now);
  for (let years = 1; years <= 30; years += 1) {
    const then = new Date(today.getFullYear() - years, today.getMonth(), today.getDate(), 12).getTime();
    const [closest] = memories.filter(memory => memory.photos.length && Math.abs(memory.startedAt - then) < 3.5 * DAY)
      .sort((a, b) => Math.abs(a.startedAt - then) - Math.abs(b.startedAt - then));
    if (closest) return { memory: closest, years };
  }
  return null;
}
