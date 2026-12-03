import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
  LucideEllipsis,
  LucideFlame,
  LucideLayoutGrid,
  LucideList,
  LucidePlus,
  LucideLock,
  LucidePaintbrush,
  LucideMail,
  LucideSquareCheck,
  type LucideIconInput,
  LucideDynamicIcon
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { CurrentUserService } from '../../shared/user/current-user.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ShellStateService } from '../../shared/app-shell/shell-state.service';
import { TaskDto, TaskService } from '../tasks/task.service';

interface ScheduleItem {
  title: string;
  time: string;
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

interface FocusDay {
  dayKey: string;
  planned: number;
  done: number;
}

const DAY_KEYS = [
  'common.day.sun',
  'common.day.mon',
  'common.day.tue',
  'common.day.wed',
  'common.day.thu',
  'common.day.fri',
  'common.day.sat'
];

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    PageHeaderComponent,
    LucidePlus,
    LucideBell,
    LucideCalendar,
    LucideEllipsis,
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

  readonly now = signal(new Date());
  readonly hours = computed(() => String(this.now().getHours()).padStart(2, '0'));
  readonly minutes = computed(() => String(this.now().getMinutes()).padStart(2, '0'));
  readonly seconds = computed(() => String(this.now().getSeconds()).padStart(2, '0'));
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
  readonly todayNext = computed(() => {
    const now = this.now();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const items = this.allTasks()
      .filter(t => t.dueDate === today && t.status !== 'done')
      .map(t => {
        const start = t.startsAt ? new Date(t.startsAt) : null;
        const end = t.endsAt ? new Date(t.endsAt) : null;
        const timed = !!start && !isNaN(start.getTime());
        return { id: t.id, title: t.title, start: timed ? start : null, end: end && !isNaN(end.getTime()) ? end : null };
      })
      .filter(t => !t.start || (t.end ?? t.start) > now)
      .sort((a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity));
    return items.slice(0, 2).map(t => ({
      id: t.id,
      title: t.title,
      time: t.start ? `${String(t.start.getHours()).padStart(2, '0')}:${String(t.start.getMinutes()).padStart(2, '0')}` : null
    }));
  });

  /** Time until the next timed task today, e.g. "1H 30M"; null when nothing is scheduled. */
  readonly nextIn = computed(() => {
    const now = this.now();
    const next = this.allTasks()
      .map(t => (t.startsAt && t.status !== 'done' ? new Date(t.startsAt) : null))
      .filter((d): d is Date => !!d && !isNaN(d.getTime()) && d > now && d.toDateString() === now.toDateString())
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (!next) return null;
    const minutes = Math.round((next.getTime() - now.getTime()) / 60_000);
    const h = Math.floor(minutes / 60);
    return h > 0 ? `${h}H ${minutes % 60}M` : `${minutes}M`;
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
    });
  }

  private startLiveClock(): void {
    const tick = () => this.now.set(new Date());
    tick();
    const align = window.setTimeout(() => {
      tick();
      const timer = window.setInterval(tick, 1000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    }, 1000 - (Date.now() % 1000));
    this.destroyRef.onDestroy(() => clearTimeout(align));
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

  readonly focus = computed<FocusDay[]>(() => {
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
      const planned = dayTasks.length;
      const done = dayTasks.filter(t => t.status === 'done').length;
      return { dayKey: DAY_KEYS[day.getDay()], planned, done };
    });
  });
  readonly focusMax = computed(() => Math.max(4, ...this.focus().map(d => d.planned), 1));
  readonly focusTicks = computed(() => {
    const max = this.focusMax();
    return [max, Math.round(max * 0.75), Math.round(max * 0.5)].filter((v, i, a) => a.indexOf(v) === i);
  });
  pct(v: number): number {
    return (v / this.focusMax()) * 100;
  }

  readonly scheduleTabs = [
    { id: 'all' as const, key: 'home.schedule.all' },
    { id: 'work' as const, key: 'home.schedule.work' },
    { id: 'personal' as const, key: 'home.schedule.personal' },
    { id: 'health' as const, key: 'home.schedule.health' }
  ];
  readonly scheduleTab = signal<(typeof this.scheduleTabs)[number]['id']>('all');

  readonly schedule = computed<ScheduleItem[]>(() => {
    const today = this.isoDate(this.now());
    const tab = this.scheduleTab();
    return this.allTasks()
      .filter(t => t.dueDate === today && t.status !== 'done')
      .filter(t => {
        if (tab === 'all') return true;
        const tag = (t.tag ?? '').toLowerCase();
        return tag.includes(tab);
      })
      .map(t => ({
        title: t.title,
        time: this.formatRange(t.startsAt, t.endsAt),
        category: t.tag ?? '',
        icon: this.iconFor(t)
      }));
  });

  readonly taskTabs = [
    { id: 'mine', key: 'home.myTasks' },
    { id: 'projects', key: 'home.projects' }
  ];
  readonly taskFilters = [
    { id: 'today', key: 'home.filter.today' },
    { id: 'upcoming', key: 'home.filter.upcoming' },
    { id: 'overdue', key: 'home.filter.overdue' }
  ];
  readonly ranges = ['1D', '1W', '1M'];
  readonly taskTab = signal('mine');
  readonly taskFilter = signal<string | null>(null);
  readonly range = signal('1D');

  readonly tasks = computed<TaskRow[]>(() => {
    const today = this.isoDate(this.now());
    let list = this.allTasks();
    const filter = this.taskFilter();
    if (filter === 'today') list = list.filter(t => t.dueDate === today);
    else if (filter === 'upcoming') list = list.filter(t => !!t.dueDate && t.dueDate > today && t.status !== 'done');
    else if (filter === 'overdue') list = list.filter(t => !!t.dueDate && t.dueDate < today && t.status !== 'done');
    return list.slice(0, 8).map(t => ({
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
    if (tag.includes('vault') || tag.includes('security')) return LucideLock;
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
