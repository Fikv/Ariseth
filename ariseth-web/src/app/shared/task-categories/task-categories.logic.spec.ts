import { TaskCategory } from './task-category.model';
import { groupByCategory, matchesCategory } from './task-categories.logic';

const cat = (id: number, sortOrder: number): TaskCategory => ({
  id, name: 'C' + id, color: '#000', icon: 'tag', sortOrder, taskCount: 0
});

describe('task category logic', () => {
  const categories = [cat(1, 2), cat(2, 1), cat(3, 3)];
  const items = [
    { t: 'a', c: 1 },
    { t: 'b', c: null },
    { t: 'c', c: 2 },
    { t: 'd', c: 1 },
    { t: 'e', c: 99 }
  ];

  it('groups by sortOrder with uncategorised last and drops empty groups', () => {
    const groups = groupByCategory(items, i => i.c, categories);
    expect(groups.map(g => g.category?.id ?? null)).toEqual([2, 1, null]);
    expect(groups[1].items.map(i => i.t)).toEqual(['a', 'd']);
    expect(groups[2].items.map(i => i.t)).toEqual(['b', 'e']);
  });

  it('keeps empty groups on request', () => {
    const groups = groupByCategory([], (i: { c: number }) => i.c, categories, true);
    expect(groups.length).toBe(4);
  });

  it('filters all / none / id, unknown ids count as uncategorised', () => {
    expect(matchesCategory(1, 'all', categories)).toBeTrue();
    expect(matchesCategory(null, 'none', categories)).toBeTrue();
    expect(matchesCategory(99, 'none', categories)).toBeTrue();
    expect(matchesCategory(1, 'none', categories)).toBeFalse();
    expect(matchesCategory(1, 1, categories)).toBeTrue();
    expect(matchesCategory(2, 1, categories)).toBeFalse();
  });
});
