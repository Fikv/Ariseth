import {
  ChangeDetectionStrategy,
  Component,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  LucideActivity,
  LucideArrowDown,
  LucideArrowUp,
  LucideCheck,
  LucideDynamicIcon,
  LucideEllipsis,
  LucideFlame,
  LucidePlus,
  type LucideIconInput
} from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';

interface Habit {
  id: string;
  title: string;
  icon: LucideIconInput;
  streak: number;
}

interface Kpi {
  icon: LucideIconInput;
  label: string;
  value: string;
  unit: string;
  delta: string;
  up: boolean;
  note: string;
  trend: number[];
}

const STORAGE_KEY = 'ariseth-habits';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Local-only habits until a Habits API exists. Starts empty (no demo seed). */
@Component({
  selector: 'app-habits',
  standalone: true,
  imports: [
    PageHeaderComponent,
    FormsModule,
    LucidePlus,
    LucideCheck,
    LucideEllipsis,
    LucideArrowUp,
    LucideArrowDown,
    LucideDynamicIcon,
    TPipe
  ],
  templateUrl: './habits.component.html',
  styleUrl: './habits.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HabitsComponent {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly habits = signal<Habit[]>([]);
  readonly draftOpen = signal(false);
  draftTitle = '';

  readonly kpis = computed<Kpi[]>(() => {
    const list = this.habits();
    const checked = this.checkedCount();
    return [
      { icon: LucideActivity, label: 'Active habits', value: String(list.length), unit: '', delta: '', up: true, note: '', trend: [0, 0, 0, 0, 0, 0, list.length] },
      { icon: LucideFlame, label: 'Longest streak', value: String(list.reduce((m, h) => Math.max(m, h.streak), 0)), unit: 'd', delta: '', up: true, note: '', trend: [0, 0, 0, 0, 0, 0, 0] },
      { icon: LucideCheck, label: 'Today', value: String(checked), unit: '/' + list.length, delta: '', up: true, note: '', trend: [0, 0, 0, 0, 0, 0, checked] },
      { icon: LucideActivity, label: 'Completion', value: String(list.length ? Math.round((checked / list.length) * 100) : 0), unit: '%', delta: '', up: true, note: '', trend: [0, 0, 0, 0, 0, 0, 0] }
    ];
  });

  readonly ranges = ['Month', 'Quarter', 'Year'];
  readonly range = signal('Year');
  readonly months = MONTHS;
  readonly consistency = computed(() => Array.from({ length: 12 }, () => 0));
  readonly currentMonth = new Date().getMonth();
  readonly hovered = signal<number | null>(null);
  readonly activeMonth = computed(() => this.hovered() ?? this.currentMonth);
  readonly yTicks = [100, 75, 50];

  barHeight(v: number): number {
    return Math.max(4, ((v - 40) / 60) * 100);
  }

  readonly goalTotal = computed(() => Math.max(7, this.habits().length * 7));
  readonly categories = computed(() => [{ name: 'All', value: this.habits().length ? Math.round((this.checkedCount() / this.habits().length) * 100) : 0 }]);
  readonly ringR = 62;
  readonly ringC = 2 * Math.PI * this.ringR;

  readonly checked = signal<Record<string, boolean>>(this.load());
  readonly checkedCount = computed(() => this.habits().filter(h => this.checked()[h.id]).length);
  readonly goalDone = computed(() => this.checkedCount());
  readonly goalOffset = computed(() => this.ringC * (1 - this.goalDone() / this.goalTotal()));

  readonly heat: number[][] = Array.from({ length: 26 }, () => Array.from({ length: 7 }, () => 0));
  readonly heatDays = ['MON', '', 'WED', '', 'FRI', '', ''];
  readonly heatMonths = ['JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  readonly levels = [0, 1, 2, 3, 4];

  constructor() {
    effect(() => {
      const value = this.checked();
      if (this.isBrowser) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ date: this.today(), checked: value, habits: this.habits() }));
        } catch {
          /* storage unavailable */
        }
      }
    });
    if (this.isBrowser) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { habits?: Habit[] };
          if (Array.isArray(parsed.habits)) {
            this.habits.set(parsed.habits.map(h => ({ ...h, icon: LucideActivity })));
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  openDraft(): void {
    this.draftTitle = '';
    this.draftOpen.set(true);
  }

  addHabit(): void {
    const title = this.draftTitle.trim();
    if (!title) return;
    const id = `${Date.now()}`;
    this.habits.update(list => [...list, { id, title, icon: LucideActivity, streak: 0 }]);
    this.draftOpen.set(false);
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private load(): Record<string, boolean> {
    if (!this.isBrowser) return {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { date: string; checked: Record<string, boolean> };
        if (parsed.date === this.today()) return parsed.checked ?? {};
        return {};
      }
    } catch {
      /* ignore */
    }
    return {};
  }

  toggle(id: string): void {
    this.checked.update(c => ({ ...c, [id]: !c[id] }));
  }

  spark(values: number[], w = 92, h = 28): string {
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    const step = w / Math.max(1, values.length - 1);
    const pts = values.map((v, i) => [i * step, h - 2 - ((v - min) / span) * (h - 4)]);
    let d = `M${pts[0]?.[0] ?? 0},${pts[0]?.[1] ?? h / 2}`;
    for (let i = 1; i < pts.length; i++) {
      const cx = (pts[i - 1][0] + pts[i][0]) / 2;
      d += ` C${cx},${pts[i - 1][1]} ${cx},${pts[i][1]} ${pts[i][0]},${pts[i][1]}`;
    }
    return d;
  }
}
