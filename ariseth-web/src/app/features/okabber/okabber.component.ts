import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import {
  LucideCalendarClock,
  LucideChevronLeft,
  LucideChevronRight,
  LucideClock,
  LucidePaperclip,
  LucidePlus,
  LucideRepeat,
  LucideTrash2,
  LucideX
} from '@lucide/angular';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TPipe } from '../../core/i18n/t.pipe';
import { ModuleSlotComponent } from '../../core/modules/module-slot.component';
import { ArisethHostService } from '../../core/modules/ariseth-host.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TaskService, TaskWrite } from '../tasks/task.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ToggleSwitchComponent } from '../../shared/toggle-switch/toggle-switch.component';
import { CategorySelectComponent } from '../../shared/task-categories/category-select.component';
import { CategoryFilterComponent } from '../../shared/task-categories/category-filter.component';
import { TaskCategoriesService } from '../../shared/task-categories/task-categories.service';
import { CategoryFilter } from '../../shared/task-categories/task-category.model';
import { matchesCategory } from '../../shared/task-categories/task-categories.logic';
import { NoteLinksComponent } from '../../shared/note-links/note-links.component';
import { NoteLinksService } from '../../shared/note-links/note-links.service';
import { noteDayKeys } from '../../shared/note-links/note-links.logic';
import {
  PlannerTask,
  PlannerView,
  isDateKey,
  monthGridRange,
  nearestTaskDate,
  splitAllDay,
  toPlannerTask,
  visibleRange
} from './planner.logic';

interface CalendarDay {
  date: Date;
  key: string;
  inCurrentMonth: boolean;
}

interface UpcomingTask {
  task: PlannerTask;
  start: Date;
  end: Date;
  relative: string;
  ongoing: boolean;
}

function taskTimingValidator(control: AbstractControl): ValidationErrors | null {
  const hours = Number(control.get('durationHours')?.value ?? 0);
  const minutes = Number(control.get('durationMinutePart')?.value ?? 0);
  const isRecurring = control.get('isRecurring')?.value === true;
  const taskDate = control.get('date')?.value as string | undefined;
  const recurrenceEndDate = control.get('recurrenceEndDate')?.value as string | undefined;
  const errors: ValidationErrors = {};

  if (control.get('allDay')?.value !== true && hours * 60 + minutes <= 0) {
    errors['durationRequired'] = true;
  }

  if (isRecurring && !recurrenceEndDate) {
    errors['recurrenceEndDateRequired'] = true;
  } else if (isRecurring && taskDate && recurrenceEndDate && recurrenceEndDate < taskDate) {
    errors['recurrenceEndDateBeforeTask'] = true;
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

const WORKDAY_START_HOUR = 8;
const WORKDAY_END_HOUR = 20;

@Component({
  selector: 'app-okabber',
  standalone: true,
  imports: [
    ModuleSlotComponent,
    PageHeaderComponent,
    ToggleSwitchComponent,
    ReactiveFormsModule,
    LucideCalendarClock,
    LucideChevronLeft,
    LucideChevronRight,
    LucideClock,
    LucidePaperclip,
    LucidePlus,
    LucideRepeat,
    LucideTrash2,
    LucideX,
    CategorySelectComponent,
    CategoryFilterComponent,
    NoteLinksComponent,
    TPipe
  ],
  templateUrl: './okabber.component.html',
  styleUrls: ['./okabber.component.css', './okabber-side.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OkabberComponent {
  private readonly api = inject(TaskService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly notesApi = inject(NoteLinksService);
  private readonly i18n = inject(I18nService);
  readonly categories = inject(TaskCategoriesService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly rowHeight = 60;
  private readonly timelineStartHour = 0;

  private readonly gridScroll = viewChild<ElementRef<HTMLElement>>('gridScroll');

  readonly view = signal<PlannerView>('week');
  readonly anchorDate = signal(this.startOfDay(new Date()));
  readonly miniMonth = signal(this.startOfMonth(new Date()));
  readonly tasks = signal<PlannerTask[]>([]);
  readonly isEditorOpen = signal(false);
  readonly editingTaskId = signal<string | null>(null);
  readonly searchQuery = signal('');
  readonly categoryFilter = signal<CategoryFilter>('all');
  readonly loaded = signal(false);
  readonly noteCounts = signal<Record<string, number>>({});
  readonly now = signal(new Date());

  readonly hours = Array.from({ length: 24 }, (_, index) => this.timelineStartHour + index);
  readonly weekDayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  readonly miniWeekDayLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  readonly monthLabels = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  readonly taskForm = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)]
    }),
    date: new FormControl(this.formatDateKey(new Date()), {
      nonNullable: true,
      validators: [Validators.required]
    }),
    startTime: new FormControl('09:00', {
      nonNullable: true,
      validators: [Validators.required]
    }),
    durationHours: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(168)]
    }),
    durationMinutePart: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(59)]
    }),
    isRecurring: new FormControl(false, { nonNullable: true }),
    categoryId: new FormControl<number | null>(null),
    allDay: new FormControl(false, { nonNullable: true }),
    recurrenceEndDate: new FormControl('', { nonNullable: true })
  }, { validators: taskTimingValidator });

  readonly todayKey = computed(() => this.formatDateKey(this.now()));

  readonly visibleTasks = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const filter = this.categoryFilter();
    const cats = this.categories.categories();
    return this.tasks().filter(task =>
      (!query || task.title.toLowerCase().includes(query)) && matchesCategory(task.categoryId, filter, cats)
    );
  });

  /** Per day: all-day tasks first, then timed tasks by start time. */
  readonly tasksByDate = computed(() => {
    const groups = new Map<string, PlannerTask[]>();
    for (const task of this.visibleTasks()) {
      const list = groups.get(task.date) ?? [];
      list.push(task);
      groups.set(task.date, list);
    }
    const map = new Map<string, { all: PlannerTask[]; allDay: PlannerTask[]; timed: PlannerTask[] }>();
    for (const [key, list] of groups) {
      const split = splitAllDay(list);
      map.set(key, { all: [...split.allDay, ...split.timed], ...split });
    }
    return map;
  });

  readonly hasAllDay = computed(() =>
    this.gridDays().some(day => this.allDayForDate(day).length > 0)
  );

  readonly anchorKey = computed(() => this.formatDateKey(this.anchorDate()));

  readonly anchorLabel = computed(() =>
    new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(this.anchorDate())
  );

  readonly viewRange = computed(() => visibleRange(this.view(), this.anchorDate()));

  /** Shown when the current range is empty but other tasks exist (e.g. the only task is last week). */
  readonly emptyRangeJump = computed(() => {
    if (!this.loaded()) return null;
    const tasks = this.visibleTasks();
    if (tasks.length === 0) return null;
    const { from, to } = this.viewRange();
    if (tasks.some(t => t.date >= from && t.date <= to)) return null;
    const target = nearestTaskDate(tasks, this.anchorKey());
    if (!target) return null;
    const label = new Intl.DateTimeFormat(this.i18n.locale(), { day: 'numeric', month: 'short', year: 'numeric' })
      .format(this.parseDateKey(target));
    return { date: target, label };
  });

  readonly noteDays = computed(() => {
    const mini = monthGridRange(this.miniMonth());
    const view = this.viewRange();
    return noteDayKeys(this.noteCounts(), mini.from < view.from ? mini.from : view.from, mini.to > view.to ? mini.to : view.to);
  });

  readonly weekDays = computed(() => {
    const start = this.startOfWeek(this.anchorDate());
    return Array.from({ length: 7 }, (_, index) => this.addDays(start, index));
  });

  readonly gridDays = computed(() => this.view() === 'day' ? [this.anchorDate()] : this.weekDays());

  readonly monthDays = computed<CalendarDay[]>(() => this.buildMonthGrid(this.anchorDate()));
  readonly miniDays = computed<CalendarDay[]>(() => this.buildMonthGrid(this.miniMonth()));

  readonly yearMonths = computed(() => {
    const year = this.anchorDate().getFullYear();
    return this.monthLabels.map((label, monthIndex) => ({
      label,
      monthIndex,
      taskCount: this.visibleTasks().filter(task => {
        const date = this.parseDateKey(task.date);
        return date.getFullYear() === year && date.getMonth() === monthIndex;
      }).length
    }));
  });

  readonly rangeTitle = computed(() => {
    const anchor = this.anchorDate();
    const view = this.view();

    if (view === 'year') {
      return String(anchor.getFullYear());
    }

    if (view === 'month') {
      return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(anchor);
    }

    if (view === 'day') {
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'long', month: 'short', day: 'numeric', year: 'numeric'
      }).format(anchor);
    }

    const days = this.weekDays();
    const start = days[0];
    const end = days[6];
    const sameMonth = start.getMonth() === end.getMonth();
    const startText = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(start);
    const endText = sameMonth
      ? String(end.getDate())
      : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(end);
    return `${startText} – ${endText}, ${end.getFullYear()}`;
  });

  readonly miniMonthLabel = computed(() => this.monthLabels[this.miniMonth().getMonth()]);

  readonly upcoming = computed<UpcomingTask[]>(() => {
    const now = this.now();
    return this.tasks()
      .filter(task => !task.allDay)
      .map(task => {
        const start = this.taskStart(task);
        const end = new Date(start.getTime() + task.durationMinutes * 60_000);
        return { task, start, end };
      })
      .filter(item => item.end > now)
      .sort((first, second) => first.start.getTime() - second.start.getTime())
      .map(item => ({
        ...item,
        ongoing: item.start <= now,
        relative: this.relativeLabel(item.start, item.end, now)
      }));
  });

  readonly upNext = computed(() => this.upcoming().slice(0, 3));

  readonly highlightedTaskId = computed(() => this.upcoming()[0]?.task.id ?? null);

  readonly remainingToday = computed(() => {
    const today = this.todayKey();
    return this.upcoming().filter(item => item.task.date === today).length;
  });

  readonly freeMinutesToday = computed(() => {
    const now = this.now();
    const dayStart = this.startOfDay(now);
    const windowStart = Math.max(now.getTime(), this.atHour(dayStart, WORKDAY_START_HOUR).getTime());
    const windowEnd = this.atHour(dayStart, WORKDAY_END_HOUR).getTime();
    if (windowEnd <= windowStart) return 0;

    const busy = this.busyIntervals(windowStart, windowEnd);
    const busyMinutes = busy.reduce((sum, [start, end]) => sum + (end - start), 0) / 60_000;
    return Math.max(0, Math.round((windowEnd - windowStart) / 60_000 - busyMinutes));
  });

  readonly freeTimeLabel = computed(() => {
    const minutes = this.freeMinutesToday();
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return `${rest}m`;
    return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  });

  readonly nowTop = computed(() => {
    const now = this.now();
    return ((now.getHours() - this.timelineStartHour) + now.getMinutes() / 60) * this.rowHeight;
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const date = params.get('date');
      if (isDateKey(date)) {
        this.setAnchor(this.parseDateKey(date));
        this.view.set('day');
      }
    });

    // Data loads only in the browser: on the server there is no token (401) and nothing to render.
    if (this.isBrowser) {
      this.categories.ensureLoaded();
      this.reload();
    }

    // Shell-wide selected date for module widgets (@ariseth/sdk ArisethContext.selectedDate).
    const arisethHost = inject(ArisethHostService);
    effect(() => {
      const day = this.anchorKey();
      untracked(() => arisethHost.setSelectedDate(day));
    }, { allowSignalWrites: true });
    this.destroyRef.onDestroy(() => arisethHost.setSelectedDate(null));

    // Note-count dots for the union of the mini calendar and the main view.
    let lastRange = '';
    effect(() => {
      const mini = monthGridRange(this.miniMonth());
      const view = this.viewRange();
      const from = mini.from < view.from ? mini.from : view.from;
      const to = mini.to > view.to ? mini.to : view.to;
      const key = `${from}|${to}`;
      if (!this.isBrowser || key === lastRange) return;
      lastRange = key;
      untracked(() => this.loadNoteCounts(from, to));
    });

    afterNextRender(() => {
      const timer = setInterval(() => this.now.set(new Date()), 30_000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
      this.scrollGridToMorning();
    });
  }

  reload(): void {
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: list => {
          this.tasks.set(list.map(toPlannerTask).filter((t): t is PlannerTask => t !== null));
          this.loaded.set(true);
          setTimeout(() => this.scrollGridToMorning());
        },
        error: () => {
          this.tasks.set([]);
          this.loaded.set(true);
        }
      });
  }

  private loadNoteCounts(from: string, to: string): void {
    this.notesApi
      .dayCounts(from, to)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: counts => this.noteCounts.set(counts ?? {}), error: () => undefined });
  }

  onDayNotesChange(count: number): void {
    const key = this.anchorKey();
    if ((this.noteCounts()[key] ?? 0) !== count) {
      this.noteCounts.update(c => ({ ...c, [key]: count }));
    }
  }

  onTaskNotesChange(count: number): void {
    const id = this.editingTaskId();
    if (!id) return;
    this.tasks.update(list => list.map(t => (t.id === id && t.noteCount !== count ? { ...t, noteCount: count } : t)));
  }

  jumpTo(date: string): void {
    this.setAnchor(this.parseDateKey(date));
    if (this.view() === 'year') this.view.set('week');
    setTimeout(() => this.scrollGridToMorning());
  }

  colorOf(task: PlannerTask): string | null {
    return this.categories.get(task.categoryId)?.color ?? null;
  }

  setView(view: PlannerView): void {
    this.view.set(view);
    if (view === 'day' || view === 'week') {
      setTimeout(() => this.scrollGridToMorning());
    }
  }

  navigate(direction: -1 | 1): void {
    const anchor = this.anchorDate();
    const view = this.view();
    if (view === 'day') {
      this.setAnchor(this.addDays(anchor, direction));
    } else if (view === 'week') {
      this.setAnchor(this.addDays(anchor, direction * 7));
    } else if (view === 'month') {
      this.setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1));
    } else {
      this.setAnchor(new Date(anchor.getFullYear() + direction, 0, 1));
    }
  }

  goToToday(): void {
    this.setAnchor(this.startOfDay(new Date()));
  }

  navigateMini(direction: -1 | 1): void {
    const month = this.miniMonth();
    this.miniMonth.set(new Date(month.getFullYear(), month.getMonth() + direction, 1));
  }

  selectDay(date: Date): void {
    this.setAnchor(date);
    if (this.view() === 'year') {
      this.view.set('week');
    }
  }

  openNewTask(date = this.anchorDate(), startTime = '09:00'): void {
    this.editingTaskId.set(null);
    const filter = this.categoryFilter();
    this.taskForm.reset({
      categoryId: typeof filter === 'number' ? filter : null,
      allDay: false,
      title: '',
      date: this.formatDateKey(date),
      startTime,
      durationHours: 1,
      durationMinutePart: 0,
      isRecurring: false,
      recurrenceEndDate: ''
    });
    this.isEditorOpen.set(true);
  }

  openNewTaskAt(day: Date, event: MouseEvent): void {
    const target = event.currentTarget as HTMLElement;
    const offset = event.clientY - target.getBoundingClientRect().top;
    const halfHours = Math.max(0, Math.min(47, Math.floor(offset / (this.rowHeight / 2))));
    this.openNewTask(day, this.formatTime(Math.floor(halfHours / 2), (halfHours % 2) * 30));
  }

  scheduleFocus(): void {
    const slot = this.findFreeSlot(60);
    this.openNewTask(slot, this.formatTime(slot.getHours(), slot.getMinutes()));
    this.taskForm.controls.title.setValue('Focus block');
  }

  editTask(task: PlannerTask, event?: Event): void {
    event?.stopPropagation();
    this.editingTaskId.set(task.id);
    const minutes = task.allDay ? 60 : task.durationMinutes;
    this.taskForm.reset({
      title: task.title,
      date: task.date,
      startTime: task.allDay ? '09:00' : task.startTime,
      durationHours: Math.floor(minutes / 60),
      durationMinutePart: minutes % 60,
      categoryId: this.categories.get(task.categoryId) ? task.categoryId : null,
      allDay: task.allDay,
      isRecurring: task.isRecurring ?? false,
      recurrenceEndDate: task.recurrenceEndDate ?? ''
    });
    this.isEditorOpen.set(true);
  }

  /** An existing timed task can't become all-day (PUT ignores null times), so the toggle is hidden then. */
  readonly canToggleAllDay = computed(() => {
    const id = this.editingTaskId();
    return !id || this.tasks().find(t => t.id === id)?.allDay === true;
  });

  closeEditor(): void {
    this.isEditorOpen.set(false);
    this.editingTaskId.set(null);
  }

  saveTask(): void {
    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      return;
    }

    const formValue = this.taskForm.getRawValue();
    const editingId = this.editingTaskId();
    const durationMinutes = formValue.durationHours * 60 + formValue.durationMinutePart;
    const startsAt = formValue.allDay ? null : `${formValue.date}T${formValue.startTime}:00`;
    const endsAt = startsAt ? this.addMinutesIso(startsAt, durationMinutes) : null;
    const body: TaskWrite = {
      title: formValue.title,
      dueDate: formValue.date,
      startsAt,
      endsAt,
      // backend PUT is partial: null keeps the old value, 0 clears the category
      categoryId: formValue.categoryId ?? (editingId ? 0 : null)
    };
    if (!editingId) {
      body.tag = 'Event';
      body.status = 'todo';
    }

    const req$ = editingId
      ? this.api.update(Number(editingId), body)
      : this.api.create(body);

    req$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: dto => {
        const mapped = toPlannerTask(dto);
        if (!mapped) return;
        this.tasks.update(tasks =>
          editingId
            ? tasks.map(t => (t.id === editingId ? mapped : t))
            : [...tasks, mapped]
        );
        this.closeEditor();
      }
    });
  }

  deleteTask(): void {
    const editingId = this.editingTaskId();
    if (!editingId) return;
    const prev = this.tasks();
    this.tasks.update(tasks => tasks.filter(task => task.id !== editingId));
    this.api
      .remove(Number(editingId))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.closeEditor(),
        error: () => {
          this.tasks.set(prev);
        }
      });
  }

  /** All tasks of a day (all-day first) – month pills. */
  tasksForDate(date: Date | string): PlannerTask[] {
    return this.dayBucket(date)?.all ?? [];
  }

  timedForDate(date: Date | string): PlannerTask[] {
    return this.dayBucket(date)?.timed ?? [];
  }

  allDayForDate(date: Date | string): PlannerTask[] {
    return this.dayBucket(date)?.allDay ?? [];
  }

  hasTasks(key: string): boolean {
    return this.tasksByDate().has(key);
  }

  hasNotes(key: string): boolean {
    return this.noteDays().has(key);
  }

  private dayBucket(date: Date | string) {
    const key = typeof date === 'string' ? date : this.formatDateKey(date);
    return this.tasksByDate().get(key);
  }

  taskTop(task: PlannerTask): number {
    const [hour, minute] = task.startTime.split(':').map(Number);
    return Math.max(0, ((hour - this.timelineStartHour) + minute / 60) * this.rowHeight);
  }

  taskHeight(task: PlannerTask): number {
    return Math.max(30, task.durationMinutes / 60 * this.rowHeight - 4);
  }

  taskEndTime(task: PlannerTask): string {
    const [hour, minute] = task.startTime.split(':').map(Number);
    const total = (hour * 60 + minute + task.durationMinutes) % (24 * 60);
    return this.formatTime(Math.floor(total / 60), total % 60);
  }

  /** Compact duration for the timebox tag, e.g. "45M", "1H", "1H 30M". */
  spanLabel(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h === 0 ? `${m}M` : m === 0 ? `${h}H` : `${h}H ${m}M`;
  }

  /** Where a timebox sits relative to now, for the given grid day (recurring tasks render on many days). */
  taskPhase(task: PlannerTask, day: Date): 'past' | 'live' | '' {
    const [hour, minute] = task.startTime.split(':').map(Number);
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
    const end = start + task.durationMinutes * 60_000;
    const now = this.now().getTime();
    return end <= now ? 'past' : start <= now ? 'live' : '';
  }

  durationLabel(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return `${rest} min`;
    return rest === 0 ? `${hours}h block` : `${hours}h ${rest}m block`;
  }

  selectMonth(monthIndex: number): void {
    this.setAnchor(new Date(this.anchorDate().getFullYear(), monthIndex, 1));
    this.view.set('month');
  }

  isToday(date: Date): boolean {
    return this.formatDateKey(date) === this.todayKey();
  }

  isSelected(date: Date): boolean {
    return this.formatDateKey(date) === this.formatDateKey(this.anchorDate());
  }

  weekDayLabel(date: Date): string {
    return this.weekDayLabels[(date.getDay() + 6) % 7];
  }

  hourLabel(hour: number): string {
    return `${String(hour).padStart(2, '0')}:00`;
  }

  private setAnchor(date: Date): void {
    const day = this.startOfDay(date);
    this.anchorDate.set(day);
    this.miniMonth.set(this.startOfMonth(day));
  }

  private scrollGridToMorning(): void {
    const element = this.gridScroll()?.nativeElement;
    if (!element) return;
    const firstHour = Math.min(
      8,
      ...this.gridDays().flatMap(day => this.timedForDate(day)).map(task => Number(task.startTime.slice(0, 2)))
    );
    // keep the first hour label fully visible (it is centred on its line)
    element.scrollTop = Math.max(0, (firstHour - this.timelineStartHour) * this.rowHeight - 12);
  }

  private buildMonthGrid(anchor: Date): CalendarDay[] {
    const firstDay = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const gridStart = this.startOfWeek(firstDay);
    const lastDay = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const weeks = Math.ceil((this.diffDays(gridStart, lastDay) + 1) / 7);
    return Array.from({ length: Math.max(5, weeks) * 7 }, (_, index) => {
      const date = this.addDays(gridStart, index);
      return {
        date,
        key: this.formatDateKey(date),
        inCurrentMonth: date.getMonth() === anchor.getMonth()
      };
    });
  }

  private busyIntervals(windowStart: number, windowEnd: number): Array<[number, number]> {
    const intervals = this.tasks()
      .filter(task => !task.allDay)
      .map(task => {
        const start = this.taskStart(task).getTime();
        return [Math.max(start, windowStart), Math.min(start + task.durationMinutes * 60_000, windowEnd)] as [number, number];
      })
      .filter(([start, end]) => end > start)
      .sort((first, second) => first[0] - second[0]);

    const merged: Array<[number, number]> = [];
    for (const interval of intervals) {
      const last = merged[merged.length - 1];
      if (last && interval[0] <= last[1]) {
        last[1] = Math.max(last[1], interval[1]);
      } else {
        merged.push([...interval]);
      }
    }
    return merged;
  }

  private findFreeSlot(minutes: number): Date {
    const now = new Date();
    const step = 15 * 60_000;
    let candidate = Math.ceil(now.getTime() / step) * step;
    const limit = candidate + 2 * 24 * 60 * 60_000;

    while (candidate < limit) {
      const date = new Date(candidate);
      const dayStart = this.startOfDay(date);
      const workStart = this.atHour(dayStart, WORKDAY_START_HOUR).getTime();
      const workEnd = this.atHour(dayStart, WORKDAY_END_HOUR).getTime();

      if (candidate < workStart) {
        candidate = workStart;
        continue;
      }
      if (candidate + minutes * 60_000 > workEnd) {
        candidate = this.atHour(this.addDays(dayStart, 1), WORKDAY_START_HOUR).getTime();
        continue;
      }
      if (this.busyIntervals(candidate, candidate + minutes * 60_000).length === 0) {
        return new Date(candidate);
      }
      candidate += step;
    }
    return this.atHour(this.addDays(this.startOfDay(now), 1), 9);
  }

  private relativeLabel(start: Date, end: Date, now: Date): string {
    if (start <= now) {
      const left = Math.round((end.getTime() - now.getTime()) / 60_000);
      return `now · ${left} min left`;
    }
    const minutes = Math.round((start.getTime() - now.getTime()) / 60_000);
    if (minutes < 60) return `in ${minutes} min`;
    const days = this.diffDays(this.startOfDay(now), this.startOfDay(start));
    if (days === 0) {
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest === 0 ? `in ${hours}h` : `in ${hours}h ${rest}m`;
    }
    if (days === 1) return 'tomorrow';
    if (days < 7) return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(start);
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(start);
  }

  private taskStart(task: PlannerTask): Date {
    const date = this.parseDateKey(task.date);
    const [hour, minute] = task.startTime.split(':').map(Number);
    date.setHours(hour, minute, 0, 0);
    return date;
  }

  private addMinutesIso(localDateTime: string, minutes: number): string {
    const d = new Date(localDateTime);
    d.setMinutes(d.getMinutes() + minutes);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}T${this.formatTime(d.getHours(), d.getMinutes())}:00`;
  }

  private formatTime(hours: number, minutes: number): string {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  private atHour(day: Date, hour: number): Date {
    const result = new Date(day);
    result.setHours(hour, 0, 0, 0);
    return result;
  }

  private diffDays(from: Date, to: Date): number {
    return Math.round((this.startOfDay(to).getTime() - this.startOfDay(from).getTime()) / 86_400_000);
  }

  private startOfDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  private startOfMonth(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  private startOfWeek(date: Date): Date {
    const result = this.startOfDay(date);
    const day = result.getDay() || 7;
    result.setDate(result.getDate() - day + 1);
    return result;
  }

  private addDays(date: Date, days: number): Date {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  private formatDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private parseDateKey(key: string): Date {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
}
