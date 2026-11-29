import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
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
import { TaskDto, TaskService, type TaskStatus } from './task.service';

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
}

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

  readonly columns: { key: Status; labelKey: string }[] = [
    { key: 'todo', labelKey: 'tasks.col.todo' },
    { key: 'progress', labelKey: 'tasks.col.progress' },
    { key: 'done', labelKey: 'tasks.col.done' }
  ];
  readonly tags = ['Feature', 'Backend', 'Design', 'Refactor', 'Setup', 'Bug'];

  readonly tasks = signal<BoardTask[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly byStatus = computed(() => {
    const all = this.tasks();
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
  formTitle = '';
  formDescription = '';
  formTag = 'Feature';
  formDue = '';

  readonly dragId = signal<number | null>(null);
  readonly dragOver = signal<Status | null>(null);

  constructor() {
    effect(() => {
      this.shell.taskBadge.set(this.tasks().filter(t => t.status !== 'done').length);
    });
    if (this.isBrowser) {
      this.reload();
    }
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
        },
        error: () => {
          this.error.set('Failed to load tasks');
          this.loading.set(false);
        }
      });
  }

  openForm(): void {
    this.formTitle = '';
    this.formDescription = '';
    this.formTag = 'Feature';
    this.formDue = '';
    this.formOpen.set(true);
  }

  closeForm(): void {
    this.formOpen.set(false);
  }

  addTask(): void {
    const title = this.formTitle.trim();
    if (!title) return;
    this.api
      .create({
        title,
        description: this.formDescription.trim() || null,
        tag: this.formTag,
        status: 'todo',
        dueDate: this.formDue || null
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: created => {
          this.tasks.update(l => [...l, this.toBoard(created)]);
          this.closeForm();
        },
        error: () => this.error.set('Failed to create task')
      });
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
      dueDate: dto.dueDate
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
