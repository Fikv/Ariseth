import { TaskDto } from '../tasks/task.service';
import { isDateKey, nearestTaskDate, splitAllDay, toPlannerTask, visibleRange } from './planner.logic';

const dto = (patch: Partial<TaskDto>): TaskDto => ({
  id: 1, title: 'T', description: null, status: 'todo', priority: 'medium', tag: null,
  dueDate: '2026-11-29', sortOrder: 0, progress: 0, startsAt: null, endsAt: null, ...patch
});

describe('planner logic', () => {
  it('maps a task without time to all-day and keeps timed tasks timed', () => {
    const allDay = toPlannerTask(dto({}))!;
    expect(allDay.allDay).toBeTrue();
    expect(allDay.startTime).toBe('');

    const timed = toPlannerTask(dto({ startsAt: '2026-11-29T10:00:00', endsAt: '2026-11-29T11:00:00', categoryId: 3, noteCount: 2 }))!;
    expect(timed.allDay).toBeFalse();
    expect(timed.startTime).toBe('10:00');
    expect(timed.durationMinutes).toBe(60);
    expect(timed.categoryId).toBe(3);
    expect(timed.noteCount).toBe(2);
  });

  it('drops tasks without a due date', () => {
    expect(toPlannerTask(dto({ dueDate: null }))).toBeNull();
  });

  it('splits all-day and timed, sorting timed by start', () => {
    const { allDay, timed } = splitAllDay([
      { allDay: false, startTime: '12:00' },
      { allDay: true, startTime: '' },
      { allDay: false, startTime: '08:30' }
    ]);
    expect(allDay.length).toBe(1);
    expect(timed.map(t => t.startTime)).toEqual(['08:30', '12:00']);
  });

  it('computes visible ranges (weeks start on Monday)', () => {
    const thu = new Date(2026, 11, 3);
    expect(visibleRange('day', thu)).toEqual({ from: '2026-12-03', to: '2026-12-03' });
    expect(visibleRange('week', thu)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(visibleRange('month', thu)).toEqual({ from: '2026-11-30', to: '2027-01-03' });
    expect(visibleRange('year', thu)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('finds the nearest task date and validates date keys', () => {
    expect(nearestTaskDate([{ date: '2026-11-29' }, { date: '2027-02-01' }], '2026-12-03')).toBe('2026-11-29');
    expect(nearestTaskDate([], '2026-12-03')).toBeNull();
    expect(isDateKey('2026-12-03')).toBeTrue();
    expect(isDateKey('2026-02-30')).toBeFalse();
    expect(isDateKey('x')).toBeFalse();
  });
});
