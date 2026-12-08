import { NgZone } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { I18nService } from '../../core/i18n/i18n.service';
import { ShellStateService } from '../../shared/app-shell/shell-state.service';
import { FinanceService, FinanceSummary } from '../finance/finance.service';
import { JournalEntry, JournalService } from '../journal/journal.service';
import { TaskDto, TaskService } from '../tasks/task.service';
import { HomeComponent } from './home.component';

const NOW = new Date(2026, 11, 8, 12, 30, 15); // Tue 8 Dec 2026, 12:30:15
const TODAY = '2026-12-08';

const at = (h: number, m = 0, day = 8) => new Date(2026, 11, day, h, m).toISOString();
function task(over: Partial<TaskDto>): TaskDto {
  return {
    id: 1, title: 'T', description: null, status: 'todo', priority: 'medium', tag: null,
    dueDate: TODAY, sortOrder: 0, progress: 0, startsAt: null, endsAt: null, ...over
  };
}
function entry(over: Partial<JournalEntry> = {}): JournalEntry {
  return { date: TODAY, noteId: 1, rev: 'r1', mood: null, energy: null, tags: [], gratitude: [], body: 'hello', ...over };
}

describe('HomeComponent', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let c: HomeComponent;
  let tasksApi: jasmine.SpyObj<TaskService>;
  let fin: jasmine.SpyObj<FinanceService>;
  let journal: jasmine.SpyObj<JournalService>;

  beforeEach(async () => {
    // Deterministic time. afterNextRender (data loading + live clock) already runs on createComponent,
    // so the mock clock must be installed before the fixture is created.
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 11, 8, 12, 30, 15, 200));
    window.localStorage.removeItem('ariseth-lang');
    window.localStorage.removeItem('token');
    tasksApi = jasmine.createSpyObj<TaskService>('TaskService', ['list']);
    tasksApi.list.and.returnValue(of([]));
    fin = jasmine.createSpyObj<FinanceService>('FinanceService', ['summary']);
    fin.summary.and.returnValue(of({ month: '2026-12', spent: 0, income: 0, balance: 0, budgetTotal: 0, byCategory: [], daily: [] }));
    journal = jasmine.createSpyObj<JournalService>('JournalService', ['get', 'save']);
    journal.get.and.returnValue(of(entry()));
    journal.save.and.callFake((_d, b) => of(entry({ mood: b.mood, rev: 'r2' })));

    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: TaskService, useValue: tasksApi },
        { provide: FinanceService, useValue: fin },
        { provide: JournalService, useValue: journal }
      ]
    }).compileComponents();
    TestBed.inject(I18nService).setLang('pl');
    fixture = TestBed.createComponent(HomeComponent);
    c = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    jasmine.clock().uninstall();
    window.localStorage.removeItem('ariseth-lang');
  });

  const setNow = (d: Date = NOW) => c.now.set(d);

  it('should create and load data after the first render', () => {
    fixture.detectChanges();
    expect(c).toBeTruthy();
    expect(tasksApi.list).toHaveBeenCalled();
    expect(fin.summary).toHaveBeenCalled();
    expect(journal.get).toHaveBeenCalled();
    expect(c.moodState()).toBe('ready');
  });

  describe('clock', () => {
    it('formats time parts with zero padding', () => {
      setNow(new Date(2026, 0, 2, 3, 4, 5));
      expect(c.hours()).toBe('03');
      expect(c.minutes()).toBe('04');
      expect(c.seconds()).toBe('05');
      expect(c.timeChars()).toEqual(['0', '3', ':', '0', '4']);
      expect(c.secondChars()).toEqual(['0', '5']);
    });

    it('greeting depends on the hour (morning <12, afternoon <18, evening)', () => {
      const i18n = TestBed.inject(I18nService);
      for (const [h, key] of [[5, 'morning'], [11, 'morning'], [12, 'afternoon'], [17, 'afternoon'], [18, 'evening'], [23, 'evening']] as const) {
        setNow(new Date(2026, 11, 8, h));
        expect(c.greeting()).toBe(i18n.t('home.greeting.' + key));
      }
    });

    describe('live ticking (jasmine mock clock)', () => {
      it('re-aligns to wall-clock seconds and updates the signal every second', () => {
        expect(c.seconds()).toBe('15');
        jasmine.clock().tick(1000); // next wall-clock second boundary is at +805ms
        expect(c.seconds()).toBe('16');
        jasmine.clock().tick(1000);
        expect(c.seconds()).toBe('17');
        jasmine.clock().tick(60_000);
        expect(c.minutes()).toBe('31');
      });

      it('stops ticking after destroy', () => {
        fixture.destroy();
        const before = c.now().getTime();
        jasmine.clock().tick(5000);
        expect(c.now().getTime()).toBe(before);
      });

      it('runs the update inside the Angular zone (OnPush views refresh)', () => {
        const spy = spyOn(TestBed.inject(NgZone), 'run').and.callThrough();
        jasmine.clock().tick(1000);
        expect(spy).toHaveBeenCalled();
      });
    });
  });

  describe('ruler', () => {
    beforeEach(() => setNow());

    it('window is 6h: 1h back, 5h ahead, with 7 hour labels', () => {
      const r = c.ruler();
      expect(r.hours.map(h => h.label)).toEqual(['11', '12', '13', '14', '15', '16', '17']);
      expect(r.hours[0].left).toBe(0);
      expect(r.hours[6].left).toBe(100);
      expect(r.nowPct).toBeCloseTo(((1 * 60 + 30 + 15 / 60) / 360) * 100, 5);
    });

    it('places spans with left/width relative to the window and flags past/live', () => {
      c.allTasks.set([
        task({ id: 1, title: 'past', startsAt: at(11, 0), endsAt: at(12, 0) }),
        task({ id: 2, title: 'live', startsAt: at(12, 0), endsAt: at(13, 0) }),
        task({ id: 3, title: 'later', startsAt: at(15, 0), endsAt: at(16, 0) })
      ]);
      const [past, live, later] = c.ruler().spans;
      expect(past.past).toBeTrue();
      expect(past.live).toBeFalse();
      expect(live.live).toBeTrue();
      expect(live.past).toBeFalse();
      expect(later.past || later.live).toBeFalse();
      expect(past.left).toBe(0);
      expect(past.width).toBeCloseTo(100 / 6, 5);
      expect(later.left).toBeCloseTo((4 / 6) * 100, 5);
      expect(live.time).toBe('12:00');
    });

    it('defaults to a 30 min span when end is missing or not after start (min width 2%)', () => {
      c.allTasks.set([
        task({ id: 1, startsAt: at(14, 0), endsAt: null }),
        task({ id: 2, startsAt: at(15, 0), endsAt: at(14, 0) })
      ]);
      const [a, b] = c.ruler().spans;
      expect(a.width).toBeCloseTo((30 / 360) * 100, 5);
      expect(b.width).toBeCloseTo((30 / 360) * 100, 5);
    });

    it('overlapping tasks use two lanes; a third overlapping task is dropped', () => {
      c.allTasks.set([
        task({ id: 1, startsAt: at(13, 0), endsAt: at(14, 0) }),
        task({ id: 2, startsAt: at(13, 15), endsAt: at(14, 15) }),
        task({ id: 3, startsAt: at(13, 30), endsAt: at(14, 30) }),
        task({ id: 4, startsAt: at(14, 0), endsAt: at(15, 0) }) // lane 0 is free again
      ]);
      const spans = c.ruler().spans;
      expect(spans.map(s => [s.id, s.lane])).toEqual([[1, 0], [2, 1], [4, 0]]);
    });

    it('ignores tasks outside the window, done tasks, other days, and counts all-day ones', () => {
      c.allTasks.set([
        task({ id: 1, startsAt: at(8, 0), endsAt: at(9, 0) }),            // before window
        task({ id: 2, startsAt: at(18, 0), endsAt: at(19, 0) }),          // after window
        task({ id: 3, startsAt: at(13, 0), endsAt: at(14, 0), status: 'done' }),
        task({ id: 4, startsAt: at(13, 0, 9), endsAt: at(14, 0, 9), dueDate: '2026-12-09' }),
        task({ id: 5 }),                                                  // all-day
        task({ id: 6, startsAt: 'not a date' })                           // broken time → all-day
      ]);
      const r = c.ruler();
      expect(r.spans).toEqual([]);
      expect(r.allDay).toBe(2); // ids 5 and 6 are all-day; 1 and 2 are timed
    });

    it('sorts by start regardless of input order', () => {
      c.allTasks.set([
        task({ id: 1, startsAt: at(15, 0), endsAt: at(15, 30) }),
        task({ id: 2, startsAt: at(13, 0), endsAt: at(13, 30) })
      ]);
      expect(c.ruler().spans.map(s => s.id)).toEqual([2, 1]);
    });

    it('window rolls with the clock', () => {
      setNow(new Date(2026, 11, 8, 23, 10));
      expect(c.ruler().hours.map(h => h.label)).toEqual(['22', '23', '00', '01', '02', '03', '04']);
    });
  });

  describe('schedule (today\'s calendar items)', () => {
    beforeEach(() => setNow());

    it('keeps only today\'s open items; timed first by start, then all-day', () => {
      c.allTasks.set([
        task({ id: 1, title: 'allday' }),
        task({ id: 2, title: 'late', startsAt: at(16, 0), endsAt: at(17, 30) }),
        task({ id: 3, title: 'early', startsAt: at(9, 0) }),
        task({ id: 4, title: 'done', status: 'done', startsAt: at(8, 0) }),
        task({ id: 5, title: 'tomorrow', dueDate: '2026-12-09' }),
        task({ id: 6, title: 'undated', dueDate: null })
      ]);
      const s = c.schedule();
      expect(s.map(i => i.id)).toEqual([3, 2, 1]);
      expect(s[0].time).toBe('09:00');
      expect(s[1].time).toBe('16:00–17:30');
      expect(s[2].time).toBeNull();
    });

    it('invalid start is treated as all-day', () => {
      c.allTasks.set([task({ id: 1, startsAt: 'xx' }), task({ id: 2, startsAt: at(9, 0) })]);
      expect(c.schedule().map(i => [i.id, i.time])).toEqual([[2, '09:00'], [1, null]]);
    });
  });

  describe('undated tasks card', () => {
    it('lists only tasks without dueDate, open first then done (muted), max 8', () => {
      const list = [
        task({ id: 1, dueDate: null, status: 'done', title: 'd' }),
        task({ id: 2, dueDate: null, title: 'o1' }),
        task({ id: 3, dueDate: TODAY, title: 'dated' }),
        ...Array.from({ length: 10 }, (_, i) => task({ id: 10 + i, dueDate: null, title: 'x' + i }))
      ];
      c.allTasks.set(list);
      const rows = c.tasks();
      expect(rows.length).toBe(8);
      expect(rows.some(r => r.id === 3)).toBeFalse();
      expect(rows[0].id).toBe(2);
      expect(rows.every(r => !r.muted)).toBeTrue(); // 11 open fill all 8 slots
      c.allTasks.set([list[0], list[1]]);
      expect(c.tasks().map(r => [r.id, r.muted])).toEqual([[2, false], [1, true]]);
    });

    it('maps priority to high/medium/low with medium as fallback; missing tag → "—"', () => {
      c.allTasks.set([
        task({ id: 1, dueDate: null, priority: 'high' }),
        task({ id: 2, dueDate: null, priority: 'low' }),
        task({ id: 3, dueDate: null, priority: 'weird' })
      ]);
      expect(c.tasks().map(r => r.priority)).toEqual(['high', 'low', 'medium']);
      expect(c.tasks()[0].project).toBe('—');
      expect(c.priorityKey('high')).toBe('common.priority.high');
    });
  });

  describe('counters', () => {
    it('open/done/completion', () => {
      expect(c.completionPct()).toBe(0);
      c.allTasks.set([task({ id: 1, status: 'done' }), task({ id: 2 }), task({ id: 3 }), task({ id: 4, status: 'done' }), task({ id: 5, status: 'done' })]);
      expect(c.openCount()).toBe(2);
      expect(c.doneCount()).toBe(3);
      expect(c.completionPct()).toBe(60);
    });

    it('reload publishes the open count to the shell badge; failures clear the list', () => {
      const shell = TestBed.inject(ShellStateService);
      tasksApi.list.and.returnValue(of([task({ id: 1 }), task({ id: 2, status: 'done' })]));
      c.reload();
      expect(shell.taskBadge()).toBe(1);
      expect(c.allTasks().length).toBe(2);
      tasksApi.list.and.returnValue(throwError(() => new Error('x')));
      c.reload();
      expect(c.allTasks()).toEqual([]);
    });

    it('weekDone marks Mon–Sun days where every dated task is done', () => {
      setNow(); // Tuesday
      c.allTasks.set([
        task({ id: 1, dueDate: '2026-12-07', status: 'done' }),                 // Mon done
        task({ id: 2, dueDate: '2026-12-08', status: 'done' }),
        task({ id: 3, dueDate: '2026-12-08', status: 'todo' }),                 // Tue partially
        task({ id: 4, dueDate: '2026-12-13', status: 'done' })                  // Sun done
      ]);
      expect(c.weekDone()).toEqual([true, false, false, false, false, false, true]);
    });
  });

  describe('finance card', () => {
    it('finView is null before data; computes pct/over/rest and top-3 non-zero categories', () => {
      c.finSummary.set(null);
      expect(c.finView()).toBeNull();
      const s: FinanceSummary = {
        month: '2026-12', spent: 1200, income: 0, balance: 0, budgetTotal: 1000, daily: [],
        byCategory: [
          { categoryId: 1, name: 'a', color: '#1', spent: 100, budget: null },
          { categoryId: 2, name: 'b', color: '#2', spent: 700, budget: null },
          { categoryId: 3, name: 'c', color: '#3', spent: 0, budget: null },
          { categoryId: 4, name: 'd', color: '#4', spent: 300, budget: null },
          { categoryId: 5, name: 'e', color: '#5', spent: 200, budget: null }
        ]
      };
      c.finSummary.set(s);
      const v = c.finView()!;
      expect(v.over).toBeTrue();
      expect(v.pct).toBe(100);
      expect(v.rest).toBe(200);
      expect(v.top.map(t => t.name)).toEqual(['b', 'd', 'e']);
    });

    it('without a budget there is no percentage and never "over"', () => {
      c.finSummary.set({ month: 'm', spent: 50, income: 0, balance: 0, budgetTotal: 0, daily: [], byCategory: [] });
      const v = c.finView()!;
      expect(v.pct).toBe(0);
      expect(v.over).toBeFalse();
    });

    it('sets finError when the summary request fails', () => {
      fin.summary.and.returnValue(throwError(() => new Error('x')));
      (c as unknown as { loadFinance(): void }).loadFinance();
      expect(c.finError()).toBeTrue();
    });
  });

  describe('mood card', () => {
    it('keeps body/rev/tags when saving only the mood', () => {
      journal.get.and.returnValue(of(entry({ body: 'keep me', rev: 'r7', tags: ['t'], gratitude: ['g'], energy: 3 })));
      c.setMood(4);
      expect(journal.save).toHaveBeenCalledWith(jasmine.any(String), {
        mood: 4, energy: 3, tags: ['t'], gratitude: ['g'], body: 'keep me', baseRev: 'r7'
      });
      expect(c.moodState()).toBe('ready');
      expect(c.todayEntry()!.mood).toBe(4);
    });

    it('load failure: vault_not_connected → vault, other → error', () => {
      const load = () => (c as unknown as { loadMood(): void }).loadMood();
      journal.get.and.returnValue(throwError(() => ({ status: 409, error: { error: 'vault_not_connected' } })));
      load();
      expect(c.moodState()).toBe('vault');
      journal.get.and.returnValue(throwError(() => ({ status: 500 })));
      load();
      expect(c.moodState()).toBe('error');
    });

    it('save failure: 403 → vault, generic → error', () => {
      journal.save.and.returnValue(throwError(() => ({ status: 403 })));
      c.setMood(2);
      expect(c.moodState()).toBe('vault');
      journal.save.and.returnValue(throwError(() => ({ status: 500 })));
      c.setMood(2);
      expect(c.moodState()).toBe('error');
    });

    it('ignores clicks while a save is in progress', () => {
      c.moodState.set('saving');
      c.setMood(1);
      expect(journal.save).not.toHaveBeenCalled();
    });
  });

  describe('spark', () => {
    it('builds a smooth path starting at the first point, within bounds', () => {
      const d = c.spark([1, 2, 3], 100, 30);
      expect(d.startsWith('M0,')).toBeTrue();
      expect((d.match(/C/g) ?? []).length).toBe(2);
      expect(d).not.toContain('NaN');
    });
    it('handles a flat series without NaN', () => {
      expect(c.spark([5, 5, 5])).not.toContain('NaN');
    });
  });

  it('headerTitle combines greeting and user name', () => {
    setNow();
    expect(c.headerTitle()).toContain(', ');
    expect(c.headerTitle()).toContain(c.user().name);
  });
});
