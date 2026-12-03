import { TaskDto } from '../tasks/task.service';

export type PlannerView = 'day' | 'week' | 'month' | 'year';

export interface PlannerTask {
  id: string;
  title: string;
  date: string;
  /** 'HH:mm'; empty string for all-day tasks */
  startTime: string;
  durationMinutes: number;
  allDay: boolean;
  isRecurring: boolean;
  recurrenceEndDate?: string | null;
  categoryId: number | null;
  noteCount: number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isDateKey(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseDateKey(value);
  return !isNaN(d.getTime()) && dateKey(d) === value;
}

export function startOfWeek(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = result.getDay() || 7;
  result.setDate(result.getDate() - day + 1);
  return result;
}

/**
 * Maps an API task to the planner model. Tasks without dueDate are dropped;
 * tasks without startsAt become all-day (instead of being forced to 09:00).
 */
export function toPlannerTask(dto: TaskDto): PlannerTask | null {
  const date = dto.dueDate;
  if (!date) return null;
  let startTime = '';
  let durationMinutes = 0;
  let allDay = true;
  if (dto.startsAt) {
    const start = new Date(dto.startsAt);
    if (!isNaN(start.getTime())) {
      allDay = false;
      startTime = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
      durationMinutes = 60;
      if (dto.endsAt) {
        const end = new Date(dto.endsAt);
        if (!isNaN(end.getTime())) {
          durationMinutes = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
        }
      }
    }
  }
  return {
    id: String(dto.id),
    title: dto.title,
    date,
    startTime,
    durationMinutes,
    allDay,
    isRecurring: false,
    recurrenceEndDate: null,
    categoryId: dto.categoryId ?? dto.category?.id ?? null,
    noteCount: dto.noteCount ?? 0
  };
}

/** Splits tasks into all-day and timed (timed sorted by start time). */
export function splitAllDay<T extends Pick<PlannerTask, 'allDay' | 'startTime'>>(tasks: readonly T[]): { allDay: T[]; timed: T[] } {
  const allDay: T[] = [];
  const timed: T[] = [];
  for (const task of tasks) (task.allDay ? allDay : timed).push(task);
  timed.sort((a, b) => a.startTime.localeCompare(b.startTime));
  return { allDay, timed };
}

/** First and last visible day (inclusive) for a view; month grids start on Monday. */
export function visibleRange(view: PlannerView, anchor: Date): { from: string; to: string } {
  if (view === 'day') {
    const key = dateKey(anchor);
    return { from: key, to: key };
  }
  if (view === 'week') {
    const start = startOfWeek(anchor);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: dateKey(start), to: dateKey(end) };
  }
  if (view === 'year') {
    return { from: `${anchor.getFullYear()}-01-01`, to: `${anchor.getFullYear()}-12-31` };
  }
  return monthGridRange(anchor);
}

export function monthGridRange(anchor: Date): { from: string; to: string } {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const days = Math.round((last.getTime() - start.getTime()) / 86_400_000) + 1;
  const weeks = Math.max(5, Math.ceil(days / 7));
  const end = new Date(start);
  end.setDate(end.getDate() + weeks * 7 - 1);
  return { from: dateKey(start), to: dateKey(end) };
}

/** Task date closest to the anchor (prefers the future on ties); null when no tasks. */
export function nearestTaskDate(tasks: readonly Pick<PlannerTask, 'date'>[], anchorKey: string): string | null {
  let best: string | null = null;
  let bestDiff = Infinity;
  const anchor = parseDateKey(anchorKey).getTime();
  for (const t of tasks) {
    const diff = Math.abs(parseDateKey(t.date).getTime() - anchor);
    if (diff < bestDiff || (diff === bestDiff && best !== null && t.date > best)) {
      best = t.date;
      bestDiff = diff;
    }
  }
  return best;
}
