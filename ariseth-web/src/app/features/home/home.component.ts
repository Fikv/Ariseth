import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  NgZone,
  afterNextRender,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  LucideArrowUp,
  LucideArrowUpRight,
  LucideBell,
  LucideCalendar,
  LucideCode,
  LucideFlame,
  LucideLayoutGrid,
  LucideList,
  LucidePlus,
  LucidePaintbrush,
  LucideMail,
  LucideSquareCheck,
  type LucideIconInput,
  LucideDynamicIcon
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { ModuleSlotComponent } from '../../core/modules/module-slot.component';
import { CurrentUserService } from '../../shared/user/current-user.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ShellStateService } from '../../shared/app-shell/shell-state.service';
import { TaskDto, TaskService } from '../tasks/task.service';
import { FinanceService, FinanceSummary, formatAmount, formatWhole, isoDate as isoDay, monthKey } from '../finance/finance.service';
import { JournalEntry, JournalService, isNoWritePermission, isVaultNotConnected, normalizeEntry } from '../journal/journal.service';
import { switchMap } from 'rxjs';

interface ScheduleItem {
  id: number;
  title: string;
  time: string | null;
  category: string;
  icon: LucideIconInput;
}

interface TaskRow {
  id: number;
  title: string;
  icon: LucideIconInput;
  project: string;
  priority: 'high' | 'medium' | 'low';
  progress: number;
  trend: number[];
  muted?: boolean;
}

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    ModuleSlotComponent,
    PageHeaderComponent,
    LucidePlus,
    LucideBell,
    LucideCalendar,
    LucideList,
    LucideLayoutGrid,
    LucideArrowUp,
    LucideArrowUpRight,
    LucideFlame,
    LucideDynamicIcon,
    RouterLink,
    TPipe
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HomeComponent {
  readonly user = inject(CurrentUserService).user;
  readonly i18n = inject(I18nService);
  private readonly api = inject(TaskService);
  private readonly shell = inject(ShellStateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private readonly finance = inject(FinanceService);
  private readonly journal = inject(JournalService);

  /** "How was your day?" card: today's journal entry (null until loaded). */
  readonly moodLevels = [1, 2, 3, 4, 5] as const;
  readonly todayEntry = signal<JournalEntry | null>(null);
  readonly moodState = signal<'loading' | 'ready' | 'saving' | 'error' | 'vault'>('loading');

  /** "This month" finance card */
  readonly finSummary = signal<FinanceSummary | null>(null);
  readonly finError = signal(false);
  readonly fmt = formatAmount;
  readonly whole = formatWhole;
  readonly finMonth = computed(() => {
    const s = new Intl.DateTimeFormat(this.i18n.locale(), { month: 'long' }).format(this.now());
    return s.charAt(0).toUpperCase() + s.slice(1);
  });
  readonly finView = computed(() => {
    const s = this.finSummary();
    if (!s) return null;
    const budget = s.budgetTotal ?? 0;
    return {
      spent: s.spent,
      budget,
      pct: budget > 0 ? Math.min(100, (s.spent / budget) * 100) : 0,
      over: budget > 0 && s.spent > budget,
      rest: Math.abs(budget - s.spent),
      top: [...s.byCategory].filter(c => c.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 3)
    };
  });

  readonly now = signal(new Date());
  readonly hours = computed(() => String(this.now().getHours()).padStart(2, '0'));
  readonly minutes = computed(() => String(this.now().getMinutes()).padStart(2, '0'));
  readonly seconds = computed(() => String(this.now().getSeconds()).padStart(2, '0'));
  readonly timeChars = computed(() => `${this.hours()}:${this.minutes()}`.split(''));
  readonly secondChars = computed(() => this.seconds().split(''));
  readonly dateLabel = computed(() => {
    this.i18n.lang();
    return new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'long', day: 'numeric' }).format(this.now());
  });
  readonly greeting = computed(() => {
    this.i18n.lang();
    const h = this.now().getHours();
    const key = h < 12 ? 'home.greeting.morning' : h < 18 ? 'home.greeting.afternoon' : 'home.greeting.evening';
    return this.i18n.t(key);
  });
  readonly headerTitle = computed(() => `${this.greeting()}, ${this.user().name}`);

  readonly allTasks = signal<TaskDto[]>([]);
  /** "Now" card: today's next 2 open tasks (timed first, by start; then all-day). */
  /** Day ruler under the clock: a rolling 6h window (1h back, 5h ahead) with today's timed tasks as spans. */
  readonly ruler = computed(() => {
    const now = this.now();
    const HOUR = 3_600_000;
    const SPAN = 6;
    const start = new Date(now);
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() - 1);
    const from = start.getTime();
    const len = SPAN * HOUR;
    const pos = (t: number) => Math.min(100, Math.max(0, ((t - from) / len) * 100));
    const today = this.isoDate(now);
    const hh = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

    const todays = this.allTasks().filter(t => t.dueDate === today && t.status !== 'done');
    const timed = todays
      .map(t => {
        const s = t.startsAt ? new Date(t.startsAt) : null;
        if (!s || isNaN(s.getTime())) return null;
        const e = t.endsAt ? new Date(t.endsAt) : null;
        const end = e && !isNaN(e.getTime()) && e > s ? e : new Date(s.getTime() + 30 * 60_000);
        return { id: t.id, title: t.title, s, end };
      })
      .filter((t): t is NonNullable<typeof t> => !!t && t.end.getTime() > from && t.s.getTime() < from + len)
      .sort((x, y) => x.s.getTime() - y.s.getTime());

    // Greedy two-lane packing; anything that fits in neither lane is dropped from the ruler.
    const laneEnd = [-Infinity, -Infinity];
    const spans = [];
    for (const t of timed) {
      const lane = laneEnd.findIndex(e => e <= t.s.getTime());
      if (lane < 0) continue;
      laneEnd[lane] = t.end.getTime();
      const left = pos(t.s.getTime());
      spans.push({
        id: t.id,
        title: t.title,
        time: hh(t.s),
        lane,
        left,
        width: Math.max(pos(t.end.getTime()) - left, 2),
        past: t.end <= now,
        live: t.s <= now && t.end > now
      });
    }

    const hours = Array.from({ length: SPAN + 1 }, (_, i) => {
      const d = new Date(from + i * HOUR);
      return { label: String(d.getHours()).padStart(2, '0'), left: (i / SPAN) * 100 };
    });

    return {
      spans,
      hours,
      nowPct: pos(now.getTime()),
      allDay: todays.length - todays.filter(t => t.startsAt && !isNaN(new Date(t.startsAt).getTime())).length
    };
  });

  readonly openCount = computed(() => this.allTasks().filter(t => t.status !== 'done').length);
  readonly doneCount = computed(() => this.allTasks().filter(t => t.status === 'done').length);
  readonly completionPct = computed(() => {
    const all = this.allTasks().length;
    return all ? Math.round((this.doneCount() / all) * 100) : 0;
  });

  constructor() {
    afterNextRender(() => {
      this.startLiveClock();
      this.reload();
      this.loadFinance();
      this.loadMood();
    });
  }

  /**
   * afterNextRender runs outside the Angular zone (v17), so ticks must re-enter it or the
   * OnPush view only refreshes when something else triggers change detection.
   * Each tick re-aligns to the next wall-clock second, so seconds never skip or repeat.
   */
  private startLiveClock(): void {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        this.zone.run(() => this.now.set(new Date()));
        schedule();
      }, 1000 - (Date.now() % 1000) + 5);
    };
    const resync = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      this.zone.run(() => this.now.set(new Date()));
      schedule();
    };
    this.zone.run(() => this.now.set(new Date()));
    schedule();
    document.addEventListener('visibilitychange', resync);
    this.destroyRef.onDestroy(() => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resync);
    });
  }

  reload(): void {
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: list => {
          this.allTasks.set(list);
          this.shell.taskBadge.set(list.filter(t => t.status !== 'done').length);
        },
        error: () => this.allTasks.set([])
      });
  }

  private loadFinance(): void {
    this.finance
      .summary(monthKey(new Date()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: s => {
          this.finSummary.set(s);
          this.finError.set(false);
        },
        error: () => this.finError.set(true)
      });
  }

  private loadMood(): void {
    this.journal
      .get(isoDay(new Date()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: e => {
          this.todayEntry.set(normalizeEntry(e));
          this.moodState.set('ready');
        },
        error: err => this.moodState.set(isVaultNotConnected(err) ? 'vault' : 'error')
      });
  }

  /** One-click mood: re-reads today's entry first so body / rev are kept, then saves only the mood. */
  setMood(mood: number): void {
    if (this.moodState() === 'saving') return;
    const date = isoDay(new Date());
    this.moodState.set('saving');
    this.journal
      .get(date)
      .pipe(
        switchMap(raw => {
          const e = normalizeEntry(raw);
          return this.journal.save(date, {
            mood,
            energy: e.energy,
            tags: e.tags,
            gratitude: e.gratitude,
            body: e.body,
            baseRev: e.rev
          });
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: e => {
          this.todayEntry.set(normalizeEntry(e));
          this.moodState.set('ready');
        },
        error: err => this.moodState.set(isVaultNotConnected(err) || isNoWritePermission(err) ? 'vault' : 'error')
      });
  }

  /** Today's open calendar entries: timed (by start) first, then all-day. */
  readonly schedule = computed<ScheduleItem[]>(() => {
    const today = this.isoDate(this.now());
    return this.allTasks()
      .filter(t => t.dueDate === today && t.status !== 'done')
      .map(t => {
        const start = t.startsAt ? new Date(t.startsAt) : null;
        const timed = !!start && !isNaN(start.getTime());
        return { t, sort: timed ? start!.getTime() : Infinity, timed };
      })
      .sort((a, b) => (a.timed === b.timed ? a.sort - b.sort : a.timed ? -1 : 1))
      .map(({ t, timed }) => ({
        id: t.id,
        title: t.title,
        time: timed ? this.formatRange(t.startsAt, t.endsAt) : null,
        category: t.tag ?? '',
        icon: this.iconFor(t)
      }));
  });

  /** Undated to-dos: open first, done ones (muted) after. */
  readonly tasks = computed<TaskRow[]>(() => {
    const undated = this.allTasks().filter(t => !t.dueDate);
    const ordered = [...undated.filter(t => t.status !== 'done'), ...undated.filter(t => t.status === 'done')];
    return ordered.slice(0, 8).map(t => ({
      id: t.id,
      title: t.title,
      icon: this.iconFor(t),
      project: t.tag ?? '—',
      priority: (t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium') as TaskRow['priority'],
      progress: t.progress ?? 0,
      trend: [6, 8, 7, 9, 10, 9, 11],
      muted: t.status === 'done'
    }));
  });

  spark(values: number[], w = 92, h = 28): string {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const step = w / (values.length - 1);
    const pts = values.map((v, i) => [i * step, h - 2 - ((v - min) / span) * (h - 4)]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const cx = (pts[i - 1][0] + pts[i][0]) / 2;
      d += ` C${cx},${pts[i - 1][1]} ${cx},${pts[i][1]} ${pts[i][0]},${pts[i][1]}`;
    }
    return d;
  }

  readonly weekKeys = [
    'common.dayShort.0',
    'common.dayShort.1',
    'common.dayShort.2',
    'common.dayShort.3',
    'common.dayShort.4',
    'common.dayShort.5',
    'common.dayShort.6'
  ];
  readonly weekDone = computed(() => {
    const list = this.allTasks();
    const today = this.startOfDay(this.now());
    const monday = new Date(today);
    const dow = monday.getDay() || 7;
    monday.setDate(monday.getDate() - dow + 1);
    return Array.from({ length: 7 }, (_, i) => {
      const day = new Date(monday);
      day.setDate(monday.getDate() + i);
      const key = this.isoDate(day);
      const dayTasks = list.filter(t => t.dueDate === key);
      return dayTasks.length > 0 && dayTasks.every(t => t.status === 'done');
    });
  });

  priorityKey(p: TaskRow['priority']): string {
    return `common.priority.${p}`;
  }

  private iconFor(t: TaskDto): LucideIconInput {
    const tag = (t.tag ?? '').toLowerCase();
    if (tag.includes('design')) return LucidePaintbrush;
    if (tag.includes('mail') || tag.includes('email')) return LucideMail;
    if (tag.includes('event') || tag.includes('calendar')) return LucideCalendar;
    if (t.status === 'done') return LucideSquareCheck;
    return LucideCode;
  }

  private formatRange(startsAt: string | null, endsAt: string | null): string {
    if (!startsAt) return '—';
    const s = new Date(startsAt);
    if (isNaN(s.getTime())) return '—';
    const a = `${String(s.getHours()).padStart(2, '0')}:${String(s.getMinutes()).padStart(2, '0')}`;
    if (!endsAt) return a;
    const e = new Date(endsAt);
    if (isNaN(e.getTime())) return a;
    const b = `${String(e.getHours()).padStart(2, '0')}:${String(e.getMinutes()).padStart(2, '0')}`;
    return `${a}–${b}`;
  }

  private startOfDay(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  private isoDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}
