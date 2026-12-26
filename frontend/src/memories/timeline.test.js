import { monthsOf, pagesOf, pageWith, yearsAgo } from './timeline';

const at = (year, month, day) => new Date(year, month - 1, day, 12).getTime();
const memory = (id, startedAt, photos = 1, kind = 'moment') => ({ id, kind, startedAt, photos: Array(photos).fill({}) });
const walk = (id, startedAt) => memory(id, startedAt, 0, 'walk');

it('lets walks without photos share a page, except the newest', () => {
  const pages = pagesOf([walk('new', 9), walk('b', 8), walk('c', 7), memory('photo', 6), walk('d', 5), memory('old', 4)]);
  expect(pages.map(page => page.walks?.map(item => item.id) || page.memory.id)).toEqual(['new', ['b', 'c'], 'photo', 'd', 'old']);
  expect(pageWith(pages, 'c')).toBe(1);
  expect(pageWith(pages, 'gone')).toBe(-1);
});

it('groups by month, with photos without a date last', () => {
  const months = monthsOf([memory('a', at(2026, 7, 20)), walk('w', at(2026, 7, 9)), memory('b', at(2026, 7, 1)), memory('c', at(2025, 7, 1)), memory('d', 0)]);
  expect(months.map(month => [month.key, month.memories.length, month.walks.length])).toEqual([['2026-07', 2, 1], ['2025-07', 1, 0], ['none', 1, 0]]);
});

it('finds the closest photo from this time in an earlier year', () => {
  const memories = [memory('today', at(2026, 1, 1)), memory('near', at(2025, 1, 3)), memory('exact', at(2024, 1, 1)), memory('undated', 0)];
  expect(yearsAgo(memories, at(2026, 1, 1))).toMatchObject({ years: 1, memory: { id: 'near' } });
  expect(yearsAgo([memory('eve', at(2024, 12, 31))], at(2026, 1, 1))).toMatchObject({ years: 1, memory: { id: 'eve' } });
  expect(yearsAgo([memory('far', at(2025, 1, 6)), walk('walk', at(2025, 1, 1))], at(2026, 1, 1))).toBeNull();
});
