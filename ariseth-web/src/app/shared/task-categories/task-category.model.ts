export interface TaskCategory {
  id: number;
  name: string;
  color: string;
  icon: string;
  sortOrder: number;
  taskCount: number;
}

export interface TaskCategoryWrite {
  name: string;
  color: string;
  icon: string;
  sortOrder?: number;
}

/** 'all' = no filter, 'none' = only uncategorised, number = category id. */
export type CategoryFilter = 'all' | 'none' | number;

export const CATEGORY_PALETTE: readonly string[] = [
  '#4c8dff', '#06b6d4', '#22c55e', '#84cc16', '#f59e0b', '#f97316',
  '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#64748b', '#a3a3a3'
];
