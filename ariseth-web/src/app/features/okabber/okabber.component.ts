import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild
} from '@angular/core';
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
  LucidePlus,
  LucideRepeat,
  LucideTrash2,
  LucideX
} from '@lucide/angular';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TPipe } from '../../core/i18n/t.pipe';
import { TaskDto, TaskService } from '../tasks/task.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ToggleSwitchComponent } from '../../shared/toggle-switch/toggle-switch.component';

type PlannerView = 'day' | 'week' | 'month' | 'year';

interface PlannerTask {
  id: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  isRecurring: boolean;
  recurrenceEndDate?: string | null;
}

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

  if (hours * 60 + minutes <= 0) {
    errors['durationRequired'] = true;
  }

  if (isRecurring && !recurrenceEndDate) {
    errors['recurrenceEndDateRequired'] = true;
  } else if (isRecurring && taskDate && recurrenceEndDate && recurrenceEndDate < taskDate) {
    errors['recurrenceEndDateBeforeTask'] = true;
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/** Working window used for the "free time today" figure. */
const WORKDAY_START_HOUR = 8;
const WORKDAY_END_HOUR = 20;

@Component({
  selector: 'app-okabber',
  standalone: true,
  imports: [
    PageHeaderComponent,
    ToggleSwitchComponent,
    ReactiveFormsModule,
    LucideCalendarClock,
    LucideChevronLeft,
    LucideChevronRight,
    LucideClock,
    LucidePlus,
    LucideRepeat,
    LucideTrash2,
    LucideX,
    TPipe
  ],
  templateUrl: './okabber.component.html',
  styleUrl: './okabber.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OkabberComponent implements OnInit {
  private readonly api = inject(TaskService);
  private readonly destroyRef = inject(DestroyRef);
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
  /** Current time, refreshed every 30 s in the browser (static during SSR). */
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
    recurrenceEndDate: new FormControl('', { nonNullable: true })
  }, { validators: taskTimingValidator });

  readonly todayKey = computed(() => this.formatDateKey(this.now()));

  /** Tasks filtered by the header search box. */
  readonly visibleTasks = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const tasks = this.tasks();
    return query ? tasks.filter(task => task.title.toLowerCase().includes(query)) : tasks;
  });

  readonly tasksByDate = computed(() => {
    const map = new Map<string, PlannerTask[]>();
    for (const task of this.visibleTasks()) {
      const list = map.get(task.date) ?? [];
      list.push(task);
      map.set(task.date, list);
    }
    for (const list of map.values()) {
      list.sort((first, second) => first.startTime.localeCompare(second.startTime));
    }
    return map;
  });

  readonly weekDays = computed(() => {
    const start = this.startOfWeek(this.anchorDate());
    return Array.from({ length: 7 }, (_, index) => this.addDays(start, index));
  });

  /** Columns of the hour grid: 1 for the day view, 7 for the week view. */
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

  /** Upcoming (or ongoing) tasks, soonest first. */
  readonly upcoming = computed<UpcomingTask[]>(() => {
    const now = this.now();
    return this.tasks()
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

  /** The ongoing / next event is rendered in accent colour. */
  readonly highlightedTaskId = computed(() => this.upcoming()[0]?.task.id ?? null);

  readonly remainingToday = computed(() => {
    const today = this.todayKey();
    return this.upcoming().filter(item => item.task.date === today).length;
  });

  /** Free minutes left today inside the working window, minus scheduled tasks. */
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

  /** Position of the current-time line inside the hour grid (px). */
  readonly nowTop = computed(() => {
    const now = this.now();
    return ((now.getHours() - this.timelineStartHour) + now.getMinutes() / 60) * this.rowHeight;
  });

  constructor() {
    afterNextRender(() => {
      const timer = setInterval(() => this.now.set(new Date()), 30_000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
      this.scrollGridToMorning();
    });
  }

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: list => this.tasks.set(list.map(t => this.toPlanner(t)).filter((t): t is PlannerTask => t !== null)),
        error: () => this.tasks.set([])
      });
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

  /** Mini calendar click: jump the main calendar to that day. */
  selectDay(date: Date): void {
    this.setAnchor(date);
    if (this.view() === 'year') {
      this.view.set('week');
    }
  }

  openNewTask(date = this.anchorDate(), startTime = '09:00'): void {
    this.editingTaskId.set(null);
    this.taskForm.reset({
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

  /** Click on an empty slot of the hour grid → new task at that (half-)hour. */
  openNewTaskAt(day: Date, event: MouseEvent): void {
    const target = event.currentTarget as HTMLElement;
    const offset = event.clientY - target.getBoundingClientRect().top;
    const halfHours = Math.max(0, Math.min(47, Math.floor(offset / (this.rowHeight / 2))));
    this.openNewTask(day, this.formatTime(Math.floor(halfHours / 2), (halfHours % 2) * 30));
  }

  /** "Schedule focus": prefill a 1h focus block in the first free slot from now. */
  scheduleFocus(): void {
    const slot = this.findFreeSlot(60);
    this.openNewTask(slot, this.formatTime(slot.getHours(), slot.getMinutes()));
    this.taskForm.controls.title.setValue('Focus block');
  }

  editTask(task: PlannerTask, event?: Event): void {
    event?.stopPropagation();
    this.editingTaskId.set(task.id);
    this.taskForm.reset({
      title: task.title,
      date: task.date,
      startTime: task.startTime,
      durationHours: Math.floor(task.durationMinutes / 60),
      durationMinutePart: task.durationMinutes % 60,
      isRecurring: task.isRecurring ?? false,
      recurrenceEndDate: task.recurrenceEndDate ?? ''
    });
    this.isEditorOpen.set(true);
  }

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
    const startsAt = `${formValue.date}T${formValue.startTime}:00`;
    const endsAt = this.addMinutesIso(startsAt, durationMinutes);
    const body = {
      title: formValue.title,
      dueDate: formValue.date,
      startsAt,
      endsAt,
      tag: 'Event',
      status: 'todo' as const
    };

    const req$ = editingId
      ? this.api.update(Number(editingId), body)
      : this.api.create(body);

    req$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: dto => {
        const mapped = this.toPlanner(dto);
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

  tasksForDate(date: Date | string): PlannerTask[] {
    const key = typeof date === 'string' ? date : this.formatDateKey(date);
    return this.tasksByDate().get(key) ?? [];
  }

  hasTasks(key: string): boolean {
    return this.tasksByDate().has(key);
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
      7,
      ...this.gridDays().flatMap(day => this.tasksForDate(day)).map(task => Number(task.startTime.slice(0, 2)))
    );
    element.scrollTop = Math.max(0, firstHour - this.timelineStartHour) * this.rowHeight;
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

  /** Merged [start, end] ms intervals of tasks overlapping the given window. */
  private busyIntervals(windowStart: number, windowEnd: number): Array<[number, number]> {
    const intervals = this.tasks()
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

  private toPlanner(dto: TaskDto): PlannerTask | null {
    const date = dto.dueDate;
    if (!date) return null;
    let startTime = '09:00';
    let durationMinutes = 60;
    if (dto.startsAt) {
      const start = new Date(dto.startsAt);
      if (!isNaN(start.getTime())) {
        startTime = this.formatTime(start.getHours(), start.getMinutes());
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
      isRecurring: false,
      recurrenceEndDate: null
    };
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
