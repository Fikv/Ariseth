import { CategoryFilter, TaskCategory } from './task-category.model';

export interface CategoryGroup<T> {
  /** null = uncategorised */
  category: TaskCategory | null;
  items: T[];
}

/** Treats ids of categories that no longer exist as uncategorised. */
export function effectiveCategoryId(id: number | null | undefined, categories: readonly TaskCategory[]): number | null {
  if (id == null) return null;
  return categories.some(c => c.id === id) ? id : null;
}

export function sortCategories(categories: readonly TaskCategory[]): TaskCategory[] {
  return [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

/**
 * Groups items by category in sortOrder; the uncategorised group goes last.
 * Empty groups are dropped unless keepEmpty is set.
 */
export function groupByCategory<T>(
  items: readonly T[],
  categoryIdOf: (item: T) => number | null | undefined,
  categories: readonly TaskCategory[],
  keepEmpty = false
): CategoryGroup<T>[] {
  const buckets = new Map<number | null, T[]>();
  for (const item of items) {
    const key = effectiveCategoryId(categoryIdOf(item), categories);
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  const groups: CategoryGroup<T>[] = sortCategories(categories).map(category => ({
    category,
    items: buckets.get(category.id) ?? []
  }));
  groups.push({ category: null, items: buckets.get(null) ?? [] });
  return keepEmpty ? groups : groups.filter(g => g.items.length > 0);
}

export function matchesCategory(
  id: number | null | undefined,
  filter: CategoryFilter,
  categories: readonly TaskCategory[]
): boolean {
  if (filter === 'all') return true;
  const effective = effectiveCategoryId(id, categories);
  return filter === 'none' ? effective === null : effective === filter;
}
