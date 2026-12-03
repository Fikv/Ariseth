import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  ElementRef,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  LucideArrowDown,
  LucideArrowUp,
  LucideCheck,
  LucideChevronLeft,
  LucideChevronRight,
  LucideClock,
  LucideDynamicIcon,
  LucideFlame,
  LucidePaperclip,
  LucidePencil,
  LucidePlus,
  LucideSquareCheck,
  LucideTarget,
  LucideTrash2,
  LucideX,
  type LucideIconInput
} from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ShellStateService } from '../../shared/app-shell/shell-state.service';
import { TaskDto, TaskService, TaskWrite, type TaskStatus } from './task.service';
import { CategoryChipComponent } from '../../shared/task-categories/category-chip.component';
import { CategorySelectComponent } from '../../shared/task-categories/category-select.component';
import { CategoryFilterComponent } from '../../shared/task-categories/category-filter.component';
import { TaskCategoriesService } from '../../shared/task-categories/task-categories.service';
import { CategoryFilter } from '../../shared/task-categories/task-category.model';
import { effectiveCategoryId, groupByCategory, matchesCategory } from '../../shared/task-categories/task-categories.logic';
import { NoteLinksComponent } from '../../shared/note-links/note-links.component';

type Status = TaskStatus;

interface BoardTask {
  id: number;
  title: string;
  description: string;
  tag: string;
  status: Status;
  progress: number;
  due: string;
  dueDate: string | null;
  categoryId: number | null;
  noteCount: number;
}

const GROUP_KEY = 'ariseth-tasks-group';

interface Kpi {
  icon: LucideIconInput;
  label: string;
  value: string;
  unit?: string;
  delta: string;
  up: boolean;
  note: string;
  trend: number[];
}

const STATUSES: Status[] = ['todo', 'progress', 'done'];

@Component({
  selector: 'app-tasks',
  standalone: true,
  imports: [
    PageHeaderComponent,
    FormsModule,
    LucidePlus,
    LucideX,
    LucideCheck,
    LucideTrash2,
    LucideClock,
    LucideChevronLeft,
    LucideChevronRight,
    LucideArrowUp,
    LucideArrowDown,
    LucideDynamicIcon,
    LucidePaperclip,
    LucidePencil,
    NgTemplateOutlet,
    CategoryChipComponent,
    CategorySelectComponent,
    CategoryFilterComponent,
    NoteLinksComponent,
    TPipe
  ],
  templateUrl: './tasks.component.html',
  styleUrl: './tasks.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TasksComponent {
  private readonly shell = inject(ShellStateService);
  private readonly api = inject(TaskService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly categories = inject(TaskCategoriesService);

  readonly columns: { key: Status; labelKey: string }[] = [
    { key: 'todo', labelKey: 'tasks.col.todo' },
    { key: 'progress', labelKey: 'tasks.col.progress' },
    { key: 'done', labelKey: 'tasks.col.done' }
  ];
  readonly tags = ['Feature', 'Backend', 'Design', 'Refactor', 'Setup', 'Bug'];

  readonly tasks = signal<BoardTask[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly categoryFilter = signal<CategoryFilter>('all');
  readonly grouped = signal(false);
  readonly highlightId = signal<number | null>(null);
  private pendingDeepLink: number | null = null;

  readonly filtered = computed(() => {
    const filter = this.categoryFilter();
    const cats = this.categories.categories();
    return this.tasks().filter(t => matchesCategory(t.categoryId, filter, cats));
  });

  readonly categoryCounts = computed(() => {
    const cats = this.categories.categories();
    const counts: Record<string, number> = { all: this.tasks().length, none: 0 };
    for (const t of this.tasks()) {
      const id = effectiveCategoryId(t.categoryId, cats);
      const key = id === null ? 'none' : String(id);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  });

  readonly groups = computed(() =>
    groupByCategory(this.filtered(), t => t.categoryId, this.categories.categories())
  );

  readonly byStatus = computed(() => {
    const all = this.filtered();
    return {
      todo: all.filter(t => t.status === 'todo'),
      progress: all.filter(t => t.status === 'progress'),
      done: all.filter(t => t.status === 'done')
    } as Record<Status, BoardTask[]>;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const all = this.tasks();
    const done = all.filter(t => t.status === 'done').length;
    const inProgress = all.filter(t => t.status === 'progress').length;
    const today = new Date().toISOString().slice(0, 10);
    const overdue = all.filter(t => t.status !== 'done' && t.dueDate !== null && t.dueDate < today).length;
    return [
      { icon: LucideSquareCheck, label: 'Completed', value: String(done), unit: '/' + all.length, delta: '', up: true, note: '', trend: [3, 4, 3, 5, 6, 5, 8] },
      { icon: LucideClock, label: 'In progress', value: String(inProgress), delta: '', up: true, note: '', trend: [4, 6, 5, 7, 6, 8, 9] },
      { icon: LucideFlame, label: 'Overdue', value: String(overdue), delta: '', up: false, note: '', trend: [8, 6, 7, 4, 5, 3, 3] },
      { icon: LucideTarget, label: 'Open', value: String(all.length - done), unit: '', delta: '', up: true, note: '', trend: [4, 5, 4, 6, 5, 7, 8] }
    ];
  });

  readonly formOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  formTitle = '';
  formDescription = '';
  formTag = 'Feature';
  formDue = '';
  formCategory: number | null = null;

  readonly dragId = signal<number | null>(null);
  readonly dragOver = signal<Status | null>(null);

  constructor() {
    effect(() => {
      this.shell.taskBadge.set(this.tasks().filter(t => t.status !== 'done').length);
    });
    if (this.isBrowser) {
      this.grouped.set(window.localStorage.getItem(GROUP_KEY) === '1');
      this.categories.ensureLoaded();
      this.reload();
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = Number(params.get('task'));
      if (Number.isInteger(id) && id > 0) {
        this.pendingDeepLink = id;
        this.applyDeepLink();
      }
    });
  }

  toggleGrouped(): void {
    const next = !this.grouped();
    this.grouped.set(next);
    if (this.isBrowser) window.localStorage.setItem(GROUP_KEY, next ? '1' : '0');
  }

  /** /tasks?task=<id>: highlight the task, open it for editing and scroll to it. */
  private applyDeepLink(): void {
    const id = this.pendingDeepLink;
    if (id === null || !this.isBrowser) return;
    const task = this.tasks().find(t => t.id === id);
    if (!task) return;
    this.pendingDeepLink = null;
    this.categoryFilter.set('all');
    this.highlightId.set(id);
    this.openEdit(task);
    setTimeout(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector(`[data-task-id="${id}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
    setTimeout(() => this.highlightId.set(null), 4000);
  }

  reload(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: list => {
          this.tasks.set(list.map(t => this.toBoard(t)));
          this.loading.set(false);
          this.applyDeepLink();
        },
        error: () => {
          this.error.set('Failed to load tasks');
          this.loading.set(false);
        }
      });
  }

  openForm(): void {
    const filter = this.categoryFilter();
    this.editingId.set(null);
    this.formTitle = '';
    this.formDescription = '';
    this.formTag = 'Feature';
    this.formDue = '';
    this.formCategory = typeof filter === 'number' ? filter : null;
    this.formOpen.set(true);
  }

  openEdit(task: BoardTask): void {
    this.editingId.set(task.id);
    this.formTitle = task.title;
    this.formDescription = task.description;
    this.formTag = task.tag;
    this.formDue = task.dueDate ?? '';
    this.formCategory = this.categories.get(task.categoryId) ? task.categoryId : null;
    this.formOpen.set(true);
    if (this.isBrowser) {
      setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector('.newform')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    }
  }

  closeForm(): void {
    this.formOpen.set(false);
    this.editingId.set(null);
    if (this.route.snapshot.queryParamMap.has('task')) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { task: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  submitForm(): void {
    const title = this.formTitle.trim();
    if (!title) return;
    const editingId = this.editingId();
    const body: TaskWrite = {
      title,
      description: this.formDescription.trim() || (editingId ? '' : null),
      tag: this.formTag,
      // PUT is partial: 0 clears the category, null keeps it
      categoryId: this.formCategory ?? (editingId ? 0 : null)
    };
    if (this.formDue || !editingId) body.dueDate = this.formDue || null;
    if (!editingId) body.status = 'todo';
    const req$ = editingId ? this.api.update(editingId, body) : this.api.create(body);
    req$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: saved => {
        const mapped = this.toBoard(saved);
        this.tasks.update(l => (editingId ? l.map(t => (t.id === editingId ? mapped : t)) : [...l, mapped]));
        this.closeForm();
      },
      error: () => this.error.set(editingId ? 'Failed to update task' : 'Failed to create task')
    });
  }

  onNotesChange(count: number): void {
    const id = this.editingId();
    if (id === null) return;
    this.tasks.update(l => l.map(t => (t.id === id && t.noteCount !== count ? { ...t, noteCount: count } : t)));
  }

  categoryOf(task: BoardTask) {
    return this.categories.get(task.categoryId);
  }

  move(task: BoardTask, dir: -1 | 1): void {
    const idx = STATUSES.indexOf(task.status) + dir;
    if (idx < 0 || idx >= STATUSES.length) return;
    this.setStatus(task.id, STATUSES[idx]);
  }

  setStatus(id: number, status: Status): void {
    const prev = this.tasks();
    this.tasks.update(l =>
      l.map(t =>
        t.id === id
          ? {
              ...t,
              status,
              progress: status === 'done' ? 100 : status === 'todo' ? 0 : t.progress === 0 || t.progress === 100 ? 50 : t.progress
            }
          : t
      )
    );
    this.api
      .update(id, { status })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: updated => this.tasks.update(l => l.map(t => (t.id === id ? this.toBoard(updated) : t))),
        error: () => {
          this.tasks.set(prev);
          this.error.set('Failed to update task');
        }
      });
  }

  remove(id: number): void {
    const prev = this.tasks();
    this.tasks.update(l => l.filter(t => t.id !== id));
    this.api
      .remove(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.tasks.set(prev);
          this.error.set('Failed to delete task');
        }
      });
  }

  onDragStart(ev: DragEvent, task: BoardTask): void {
    this.dragId.set(task.id);
    ev.dataTransfer?.setData('text/plain', String(task.id));
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
  }

  onDragOver(ev: DragEvent, col: Status): void {
    ev.preventDefault();
    this.dragOver.set(col);
  }

  onDrop(ev: DragEvent, col: Status): void {
    ev.preventDefault();
    const id = this.dragId();
    if (id !== null) this.setStatus(id, col);
    this.onDragEnd();
  }

  onDragEnd(): void {
    this.dragId.set(null);
    this.dragOver.set(null);
  }

  spark(values: number[], w = 92, h = 28): string {
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    const step = w / (values.length - 1);
    const pts = values.map((v, i) => [i * step, h - 2 - ((v - min) / span) * (h - 4)]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const cx = (pts[i - 1][0] + pts[i][0]) / 2;
      d += ` C${cx},${pts[i - 1][1]} ${cx},${pts[i][1]} ${pts[i][0]},${pts[i][1]}`;
    }
    return d;
  }

  private toBoard(dto: TaskDto): BoardTask {
    return {
      id: dto.id,
      title: dto.title,
      description: dto.description ?? '',
      tag: dto.tag ?? 'Task',
      status: dto.status,
      progress: dto.progress ?? 0,
      due: this.formatDue(dto.dueDate),
      dueDate: dto.dueDate,
      categoryId: dto.categoryId ?? dto.category?.id ?? null,
      noteCount: dto.noteCount ?? 0
    };
  }

  private formatDue(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return iso;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (d.getTime() === today.getTime()) return 'Today';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
}
