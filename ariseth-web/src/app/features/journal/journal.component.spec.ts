import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { I18nService } from '../../core/i18n/i18n.service';
import { FinanceService } from '../finance/finance.service';
import { TaskService } from '../tasks/task.service';
import { JournalComponent } from './journal.component';
import { JournalEntry, JournalListItem, JournalService } from './journal.service';

const TODAY = '2026-12-08'; // Tuesday

function entry(over: Partial<JournalEntry> = {}): JournalEntry {
  return { date: TODAY, noteId: 1, rev: 'r1', mood: null, energy: null, tags: [], gratitude: [], body: '', ...over };
}
function item(date: string, mood: number | null = null): JournalListItem {
  return { date, noteId: 1, mood, energy: null, tags: [], excerpt: '', wordCount: 0 };
}

describe('JournalComponent', () => {
  let fixture: ComponentFixture<JournalComponent>;
  let c: JournalComponent;
  let api: jasmine.SpyObj<JournalService>;
  let query$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigate: jasmine.Spy;

  beforeEach(async () => {
    window.localStorage.removeItem('ariseth-lang');
    api = jasmine.createSpyObj<JournalService>('JournalService', ['list', 'get', 'save', 'stats']);
    api.list.and.returnValue(of([]));
    api.get.and.callFake(d => of(entry({ date: d })));
    api.save.and.callFake((d, b) => of(entry({ date: d, rev: 'r2', mood: b.mood, tags: b.tags, body: b.body })));
    api.stats.and.returnValue(of({ streak: 1, longestStreak: 1, total: 1, moodSeries: [] }));
    const tasks = jasmine.createSpyObj<TaskService>('TaskService', ['list']);
    tasks.list.and.returnValue(of([]));
    const fin = jasmine.createSpyObj<FinanceService>('FinanceService', ['transactions']);
    fin.transactions.and.returnValue(of([]));
    query$ = new BehaviorSubject(convertToParamMap({}));
    navigate = jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true));

    await TestBed.configureTestingModule({
      imports: [JournalComponent],
      providers: [
        provideRouter([]),
        { provide: JournalService, useValue: api },
        { provide: TaskService, useValue: tasks },
        { provide: FinanceService, useValue: fin },
        { provide: ActivatedRoute, useValue: { queryParamMap: query$ } }
      ]
    }).compileComponents();

    spyOn(TestBed.inject(Router), 'navigate').and.callFake(navigate as never);
    fixture = TestBed.createComponent(JournalComponent);
    c = fixture.componentInstance;
    TestBed.inject(I18nService).setLang('pl');
  });

  afterEach(() => window.localStorage.removeItem('ariseth-lang'));

  /** Pin "today" to TODAY and (re)load it. */
  function pin(selectDate = TODAY) {
    c.today.set(TODAY);
    c.month.set(new Date(2026, 11, 1));
    c.select(selectDate, false, true);
  }

  it('should create and load today\'s entry', () => {
    fixture.detectChanges();
    expect(c).toBeTruthy();
    expect(api.get).toHaveBeenCalled();
    expect(c.state()).toBe('idle');
  });

  describe('selection', () => {
    it('ignores future dates', () => {
      pin();
      api.get.calls.reset();
      c.select('2026-12-09', false);
      expect(c.selected()).toBe(TODAY);
      expect(api.get).not.toHaveBeenCalled();
    });

    it('?date= query selects that day; invalid or future values fall back to today', () => {
      const real = c.today();
      query$.next(convertToParamMap({ date: '2020-01-02' }));
      expect(c.selected()).toBe('2020-01-02');
      query$.next(convertToParamMap({ date: 'garbage' }));
      expect(c.selected()).toBe(real);
      query$.next(convertToParamMap({ date: '2999-01-01' }));
      expect(c.selected()).toBe(real);
    });

    it('updates the URL, clearing ?date for today', () => {
      pin();
      c.select('2026-12-02');
      expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { date: '2026-12-02' } }));
      c.select(TODAY);
      expect(navigate.calls.mostRecent().args[1].queryParams).toEqual({ date: null });
    });

    it('switching to another month loads that month', () => {
      pin();
      api.list.calls.reset();
      c.select('2026-11-20', false);
      expect(c.month().getMonth()).toBe(10);
      expect(api.list).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
    });

    it('shiftMonth cannot go past the current month', () => {
      pin();
      c.shiftMonth(1);
      expect(c.month().getMonth()).toBe(11);
      expect(c.canNextMonth()).toBeFalse();
      c.shiftMonth(-1);
      expect(c.month().getMonth()).toBe(10);
      expect(c.canNextMonth()).toBeTrue();
    });
  });

  describe('calendar generation', () => {
    it('is Monday-first and padded to whole weeks (Dec 2026 starts on Tuesday)', () => {
      pin();
      const cal = c.calendar();
      expect(cal.length % 7).toBe(0);
      expect(cal.length).toBe(35);
      expect(cal[0].date).toBe('2026-11-30');
      expect(cal[0].inMonth).toBeFalse();
      expect(cal[1].date).toBe('2026-12-01');
      expect(cal[1].inMonth).toBeTrue();
      expect(cal.filter(d => d.inMonth).length).toBe(31);
      expect(cal[34].date).toBe('2027-01-03');
    });

    it('a month starting on Monday has no leading padding (Feb 2027 = 28 days → 4 weeks)', () => {
      pin();
      c.month.set(new Date(2027, 1, 1));
      const cal = c.calendar();
      expect(cal.length).toBe(28);
      expect(cal[0].date).toBe('2027-02-01');
      expect(cal[0].inMonth).toBeTrue();
    });

    it('a month needing 6 rows gets 42 cells (Aug 2026 starts on Saturday)', () => {
      pin();
      c.month.set(new Date(2026, 7, 1));
      expect(c.calendar().length).toBe(42);
    });

    it('marks today/future and carries mood + entry presence from month and recent lists', () => {
      pin();
      c.recentItems.set([item('2026-12-03', 2), item('2026-12-04', null)]);
      c.monthItems.set([item('2026-12-03', 5)]); // month list wins
      const by = (d: string) => c.calendar().find(x => x.date === d)!;
      expect(by(TODAY).isToday).toBeTrue();
      expect(by('2026-12-09').future).toBeTrue();
      expect(by('2026-12-07').future).toBeFalse();
      expect(by('2026-12-03').mood).toBe(5);
      expect(by('2026-12-04').hasEntry).toBeTrue();
      expect(by('2026-12-04').mood).toBeNull();
      expect(by('2026-12-05').hasEntry).toBeFalse();
    });
  });

  describe('mood helpers', () => {
    it('moodLabel is empty for null and "Nastrój: n/5 · …" otherwise', () => {
      pin();
      expect(c.moodLabel(null)).toBe('');
      const label = c.moodLabel(4);
      expect(label).toContain('4/5');
      expect(label).not.toContain('jr.mood.4'); // key resolved
    });

    it('setMood toggles off when the same level is chosen again', () => {
      pin();
      c.setMood(3);
      expect(c.draft().mood).toBe(3);
      c.setMood(3);
      expect(c.draft().mood).toBeNull();
      c.setEnergy(2);
      c.setEnergy(2);
      expect(c.draft().energy).toBeNull();
    });

    it('moodAvg averages only days with a mood; hasMoodData reflects it', () => {
      pin();
      expect(c.moodAvg()).toBeNull();
      expect(c.hasMoodData()).toBeFalse();
      c.stats.set({
        streak: 0, longestStreak: 0, total: 3,
        moodSeries: [{ date: '2026-12-06', mood: 2 }, { date: '2026-12-07', mood: null }, { date: TODAY, mood: 5 }]
      });
      expect(c.moodAvg()).toBe('3.5');
      expect(c.hasMoodData()).toBeTrue();
      expect(c.moodSeries().find(p => p.isToday)!.day).toBe(8);
    });
  });

  describe('draft & derived', () => {
    it('wordCount splits on whitespace and is 0 for blank text', () => {
      pin();
      c.setBody({ target: { value: '  ' } } as unknown as Event);
      expect(c.wordCount()).toBe(0);
      c.setBody({ target: { value: 'jeden  dwa\ntrzy' } } as unknown as Event);
      expect(c.wordCount()).toBe(3);
    });

    it('addTag cleans, dedupes case-insensitively and supports comma lists', () => {
      pin();
      c.addTag('#Praca, deep work ,praca');
      expect(c.draft().tags).toEqual(['Praca', 'deep-work']);
      c.addTag('PRACA');
      expect(c.draft().tags).toEqual(['Praca', 'deep-work']);
      c.removeTag('Praca');
      expect(c.draft().tags).toEqual(['deep-work']);
    });

    it('filteredRecent filters by excerpt or tag (leading # ignored) and caps at 40 without a query', () => {
      pin();
      const many = Array.from({ length: 60 }, (_, i) => item(`2026-10-${String((i % 28) + 1).padStart(2, '0')}`));
      c.recentItems.set(many);
      expect(c.filteredRecent().length).toBe(40);
      c.recentItems.set([
        { ...item('2026-12-01'), excerpt: 'Spacer po lesie' },
        { ...item('2026-12-02'), tags: ['Praca'] }
      ]);
      c.search.set('LAS');
      expect(c.filteredRecent().map(i => i.date)).toEqual([]);
      c.search.set('lesie');
      expect(c.filteredRecent().map(i => i.date)).toEqual(['2026-12-01']);
      c.search.set('#praca');
      expect(c.filteredRecent().map(i => i.date)).toEqual(['2026-12-02']);
    });

    it('editing is locked for the future and while loading', () => {
      pin();
      c.state.set('loading');
      c.setMood(2);
      expect(c.draft().mood).toBeNull();
    });

    it('dayTasks keeps only the selected day, sorted by time with untimed last', () => {
      pin();
      const d = (id: number, dueDate: string | null, startsAt: string | null, status = 'todo') =>
        ({ id, title: 't' + id, dueDate, startsAt, status }) as never;
      c.allTasks.set([
        d(1, TODAY, null),
        d(2, TODAY, new Date(2026, 11, 8, 14, 30).toISOString(), 'done'),
        d(3, TODAY, new Date(2026, 11, 8, 9, 5).toISOString()),
        d(4, '2026-12-07', null)
      ]);
      expect(c.dayTasks().map(t => t.id)).toEqual([3, 2, 1]);
      expect(c.dayTasks()[0].time).toBe('09:05');
      expect(c.dayTasks()[1].done).toBeTrue();
    });
  });

  describe('autosave', () => {
    it('debounces: many edits within 1s produce one save, sent after 1s', fakeAsync(() => {
      pin();
      c.setMood(4);
      expect(c.state()).toBe('dirty');
      tick(600);
      c.addTag('a');
      tick(600); // 1200ms since first edit but only 600 since last
      expect(api.save).not.toHaveBeenCalled();
      tick(400);
      expect(api.save).toHaveBeenCalledTimes(1);
      const [date, body] = api.save.calls.mostRecent().args;
      expect(date).toBe(TODAY);
      expect(body.mood).toBe(4);
      expect(body.tags).toEqual(['a']);
      expect(body.baseRev).toBe('r1');
      expect(c.state()).toBe('saved');
    }));

    it('uses the rev returned by the previous save for the next one', fakeAsync(() => {
      pin();
      c.setMood(1);
      tick(1000);
      c.setMood(2);
      tick(1000);
      expect(api.save.calls.argsFor(1)[1].baseRev).toBe('r2');
    }));

    it('trims and drops empty gratitude lines', fakeAsync(() => {
      pin();
      c.setGratitude(0, '  kawa ');
      c.setGratitude(1, '   ');
      tick(1000);
      expect(api.save.calls.mostRecent().args[1].gratitude).toEqual(['kawa']);
    }));

    it('Ctrl+S saves immediately; other keys do not', fakeAsync(() => {
      pin();
      c.setMood(2);
      c.onKeydown(new KeyboardEvent('keydown', { key: 's' }));
      expect(api.save).not.toHaveBeenCalled();
      c.onKeydown(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
      expect(api.save).toHaveBeenCalledTimes(1);
      tick(2000);
      expect(api.save).toHaveBeenCalledTimes(1); // timer was cleared
    }));

    it('edits made while a save is in flight trigger a follow-up save', fakeAsync(() => {
      pin();
      const pending = new Subject<JournalEntry>();
      api.save.and.returnValues(pending, of(entry({ rev: 'r3' })));
      c.setMood(1);
      tick(1000); // save #1 in flight
      c.setMood(2);
      tick(1000); // would be save #2 but one is in flight → deferred
      expect(api.save).toHaveBeenCalledTimes(1);
      pending.next(entry({ rev: 'r2' }));
      pending.complete();
      expect(api.save).toHaveBeenCalledTimes(2);
      expect(api.save.calls.mostRecent().args[1].baseRev).toBe('r2');
    }));

    it('switching date flushes unsaved edits for the old date', fakeAsync(() => {
      pin();
      c.setMood(5);
      c.select('2026-12-02', false);
      expect(api.save).toHaveBeenCalledTimes(1);
      expect(api.save.calls.mostRecent().args[0]).toBe(TODAY);
      tick(2000);
      expect(api.save).toHaveBeenCalledTimes(1);
    }));
  });

  describe('save errors and conflict state', () => {
    function failWith(err: unknown) {
      api.save.and.returnValue(throwError(() => err));
      c.setMood(3);
      c.saveNow();
    }

    it('generic failure → error state, and Ctrl+S retries from it', () => {
      pin();
      failWith({ status: 500 });
      expect(c.state()).toBe('error');
      api.save.and.returnValue(of(entry({ rev: 'r9' })));
      c.saveNow();
      expect(c.state()).toBe('saved');
    });

    it('409 vault_not_connected → vault (not conflict); locks the editor', () => {
      pin();
      failWith({ status: 409, error: { error: 'vault_not_connected' } });
      expect(c.state()).toBe('vault');
      expect(c.locked()).toBeTrue();
    });

    it('403 → noWrite', () => {
      pin();
      failWith({ status: 403 });
      expect(c.state()).toBe('noWrite');
    });

    it('409 with remoteBody → conflict; further edits are ignored', () => {
      pin();
      failWith({ status: 409, error: { message: 'm', remoteBody: 'srv', remoteRev: 'rr' } });
      expect(c.state()).toBe('conflict');
      c.setMood(1);
      expect(c.draft().mood).toBe(3);
      expect(c.state()).toBe('conflict');
    });

    it('conflictOverwrite re-saves with the remote rev', () => {
      pin();
      failWith({ status: 409, error: { message: 'm', remoteBody: 'srv', remoteRev: 'rr' } });
      api.save.and.returnValue(of(entry({ rev: 'r10' })));
      c.conflictOverwrite();
      expect(api.save.calls.mostRecent().args[1].baseRev).toBe('rr');
      expect(c.state()).toBe('saved');
    });

    it('conflictReload reloads the entry from the server', () => {
      pin();
      failWith({ status: 409, error: { remoteBody: 'srv', remoteRev: 'rr' } });
      api.get.calls.reset();
      api.get.and.returnValue(of(entry({ body: 'server text', rev: 'rr' })));
      c.conflictReload();
      expect(api.get).toHaveBeenCalledWith(TODAY);
      expect(c.draft().body).toBe('server text');
      expect(c.state()).toBe('idle');
    });
  });

  describe('loading entry', () => {
    it('hydrates draft (3 gratitude slots) and rev from the server', () => {
      pin();
      api.get.and.returnValue(of(entry({ mood: 4, energy: 2, tags: ['x'], gratitude: ['a'], body: 'hej', rev: 'rz' })));
      c.retryLoad();
      expect(c.draft()).toEqual({ mood: 4, energy: 2, tags: ['x'], gratitude: ['a', '', ''], body: 'hej' });
      expect(c.hasNote()).toBeTrue();
    });

    it('vault_not_connected on load → vault; other errors → loadError', () => {
      pin();
      api.get.and.returnValue(throwError(() => ({ status: 409, error: { error: 'vault_not_connected' } })));
      c.retryLoad();
      expect(c.state()).toBe('vault');
      api.get.and.returnValue(throwError(() => ({ status: 500 })));
      c.retryLoad();
      expect(c.state()).toBe('loadError');
      expect(c.locked()).toBeTrue();
    });

    it('a late response for a previously selected date is ignored', () => {
      pin();
      const slow = new Subject<JournalEntry>();
      api.get.and.returnValue(slow);
      c.select('2026-12-02', false);
      api.get.and.returnValue(of(entry({ date: '2026-12-03', body: 'B' })));
      c.select('2026-12-03', false);
      slow.next(entry({ date: '2026-12-02', body: 'A' }));
      expect(c.draft().body).toBe('B');
    });
  });
});
