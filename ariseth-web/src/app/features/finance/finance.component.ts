import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  LucideCheck,
  LucideChevronLeft,
  LucideChevronRight,
  LucidePencil,
  LucidePlus,
  LucideTrash2,
  LucideX
} from '@lucide/angular';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import {
  ExpenseCategory,
  FinanceService,
  FinanceSummary,
  Transaction,
  TransactionType,
  TransactionWrite,
  formatAmount,
  formatWhole,
  isoDate,
  monthKey
} from './finance.service';

type TxTab = 'all' | TransactionType;
/** number = category id, 'none' = uncategorised, null = no filter */
type CatFilter = number | 'none' | null;

interface CategoryRow {
  key: number | 'none';
  id: number | null;
  name: string;
  color: string;
  spent: number;
  budget: number | null;
  pct: number;
  over: boolean;
  cat: ExpenseCategory | null;
}

interface DayBar {
  date: string;
  day: number;
  spent: number;
  pct: number;
  state: 'past' | 'today' | 'future';
  label: boolean;
}

interface TxGroup {
  date: string;
  label: string;
  total: number;
  items: Transaction[];
}

interface FormModel {
  id: number | null;
  type: TransactionType;
  amount: string;
  categoryId: number | null;
  description: string;
  note: string;
  date: string;
}

const PALETTE = ['#E8A33D', '#6C8CFF', '#4FB39A', '#B07CF0', '#E06C8A', '#59B0E0', '#8A8A90', '#D9C24A', '#E07B4F', '#7BC46A'];
const UNCAT_COLOR = '#8A8A90';

@Component({
  selector: 'app-finance',
  standalone: true,
  imports: [
    PageHeaderComponent,
    FormsModule,
    TPipe,
    LucidePlus,
    LucideChevronLeft,
    LucideChevronRight,
    LucidePencil,
    LucideTrash2,
    LucideX,
    LucideCheck
  ],
  templateUrl: './finance.component.html',
  styleUrl: './finance.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FinanceComponent {
  private readonly api = inject(FinanceService);
  private readonly destroyRef = inject(DestroyRef);
  readonly i18n = inject(I18nService);

  readonly fmt = formatAmount;
  readonly isNone = (r: CategoryRow) => r.key === 'none';
  readonly whole = formatWhole;

  // ---- state ------------------------------------------------------------
  readonly today = signal(new Date());
  readonly month = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  readonly summary = signal<FinanceSummary | null>(null);
  readonly prevSummary = signal<FinanceSummary | null>(null);
  readonly transactions = signal<Transaction[]>([]);
  readonly categories = signal<ExpenseCategory[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);

  readonly tab = signal<TxTab>('all');
  readonly catFilter = signal<CatFilter>(null);
  readonly search = signal('');
  readonly pendingDelete = signal<number | null>(null);

  readonly manage = signal(false);
  readonly budgetEdit = signal<number | null>(null);
  readonly budgetDraft = signal('');
  readonly catPendingDelete = signal<number | null>(null);
  readonly newCatName = signal('');
  readonly newCatColor = signal(PALETTE[0]);

  readonly quick = signal<FormModel>(this.blankForm('expense'));
  readonly quickError = signal(false);
  readonly quickBusy = signal(false);
  readonly quickFlash = signal(false);

  readonly dialog = signal<FormModel | null>(null);
  readonly dialogError = signal<'amount' | 'save' | null>(null);
  readonly dialogBusy = signal(false);

  // ---- month ------------------------------------------------------------
  readonly monthKey = computed(() => monthKey(this.month()));
  readonly isCurrentMonth = computed(() => this.monthKey() === monthKey(this.today()));
  readonly isPastMonth = computed(() => this.monthKey() < monthKey(this.today()));
  readonly daysInMonth = computed(() => {
    const m = this.month();
    return new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  });
  readonly monthLabel = computed(() => this.monthName(this.month(), true));

  // ---- KPIs -------------------------------------------------------------
  readonly spent = computed(() => this.summary()?.spent ?? 0);
  readonly income = computed(() => this.summary()?.income ?? 0);
  readonly balance = computed(() => this.summary()?.balance ?? this.income() - this.spent());
  readonly budget = computed(() => this.summary()?.budgetTotal ?? 0);
  readonly budgetPct = computed(() => {
    const b = this.budget();
    return b > 0 ? Math.min(100, (this.spent() / b) * 100) : 0;
  });
  readonly overBudget = computed(() => this.budget() > 0 && this.spent() > this.budget());
  readonly incomeCount = computed(() => this.transactions().filter(t => t.type === 'income').length);

  /** Spent vs previous month; for the current month compares against the same day-of-month. */
  readonly delta = computed(() => {
    const prev = this.prevSummary();
    if (!prev) return null;
    let base = prev.spent;
    let toDate = false;
    if (this.isCurrentMonth()) {
      const day = this.today().getDate();
      base = prev.daily.filter(d => Number(d.date.slice(8, 10)) <= day).reduce((s, d) => s + d.spent, 0);
      toDate = true;
    }
    if (base <= 0) return null;
    const pct = Math.round(((this.spent() - base) / base) * 100);
    const m = this.month();
    return {
      pct,
      text: (pct > 0 ? '+' : pct < 0 ? '−' : '±') + Math.abs(pct) + '%',
      month: this.monthName(new Date(m.getFullYear(), m.getMonth() - 1, 1), false),
      toDate
    };
  });

  /** "Left per day": current month = remaining budget / days left (incl. today); future = budget / days. */
  readonly perDay = computed<{ value: number | null; days: number; kind: 'current' | 'future' | 'closed' | 'nobudget' }>(() => {
    const b = this.budget();
    if (this.isPastMonth()) return { value: null, days: 0, kind: 'closed' };
    if (b <= 0) return { value: null, days: 0, kind: 'nobudget' };
    if (!this.isCurrentMonth()) {
      const d = this.daysInMonth();
      return { value: b / d, days: d, kind: 'future' };
    }
    const days = this.daysInMonth() - this.today().getDate() + 1;
    return { value: Math.max(0, (b - this.spent()) / days), days, kind: 'current' };
  });

  // ---- daily chart ------------------------------------------------------
  readonly pace = computed(() => (this.budget() > 0 ? this.budget() / this.daysInMonth() : 0));
  readonly chart = computed(() => {
    const s = this.summary();
    const days = this.daysInMonth();
    const m = this.month();
    const byDate = new Map((s?.daily ?? []).map(d => [d.date, d.spent]));
    const todayKey = isoDate(this.today());
    const raw = Array.from({ length: days }, (_, i) => {
      const date = isoDate(new Date(m.getFullYear(), m.getMonth(), i + 1));
      return { date, day: i + 1, spent: byDate.get(date) ?? 0 };
    });
    const peak = Math.max(this.pace(), ...raw.map(r => r.spent), 1);
    const step = this.niceStep(peak / 3);
    const top = Math.max(step * Math.ceil(peak / step), step);
    const ticks = [];
    for (let v = step; v <= top + 0.001; v += step) ticks.push({ v, pct: (v / top) * 100, label: formatWhole(v) });
    const bars: DayBar[] = raw.map(r => ({
      ...r,
      pct: (r.spent / top) * 100,
      state: r.date < todayKey ? 'past' : r.date === todayKey ? 'today' : 'future',
      label: r.day === 1 || r.day % 5 === 0 || r.day === days
    }));
    return { bars, ticks, pacePct: this.pace() > 0 ? (this.pace() / top) * 100 : null };
  });

  // ---- categories -------------------------------------------------------
  readonly categoryRows = computed<CategoryRow[]>(() => {
    const spentById = new Map<number | 'none', number>();
    for (const c of this.summary()?.byCategory ?? []) spentById.set(c.categoryId ?? 'none', c.spent);
    const rows: CategoryRow[] = [...this.categories()]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .map(c => this.row(c.id, c.name, c.color, spentById.get(c.id) ?? 0, c.monthlyBudget, c));
    const uncategorised = spentById.get('none') ?? 0;
    if (uncategorised > 0) {
      rows.push(this.row('none', this.i18n.t('fin.tx.noCategory'), UNCAT_COLOR, uncategorised, null, null));
    }
    return rows;
  });

  // ---- transactions -----------------------------------------------------
  readonly filtered = computed(() => {
    const tab = this.tab();
    const cat = this.catFilter();
    const q = this.search().trim().toLowerCase();
    return this.transactions().filter(t => {
      if (tab !== 'all' && t.type !== tab) return false;
      if (cat === 'none' && t.categoryId != null) return false;
      if (typeof cat === 'number' && t.categoryId !== cat) return false;
      if (q && !`${t.description ?? ''} ${t.note ?? ''} ${t.category?.name ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  readonly groups = computed<TxGroup[]>(() => {
    this.i18n.lang();
    const out: TxGroup[] = [];
    for (const t of this.filtered()) {
      let g = out[out.length - 1];
      if (!g || g.date !== t.date) {
        g = { date: t.date, label: this.dayLabel(t.date), total: 0, items: [] };
        out.push(g);
      }
      g.items.push(t);
      g.total += t.type === 'income' ? t.amount : -t.amount;
    }
    return out;
  });

  readonly filterName = computed(() => {
    const f = this.catFilter();
    if (f === null) return null;
    return this.categoryRows().find(r => r.key === f)?.name ?? null;
  });

  constructor() {
    this.load();
  }

  // ---- loading ----------------------------------------------------------
  load(): void {
    const m = this.month();
    const from = isoDate(m);
    const to = isoDate(new Date(m.getFullYear(), m.getMonth() + 1, 0));
    const prevKey = monthKey(new Date(m.getFullYear(), m.getMonth() - 1, 1));
    const key = this.monthKey();
    this.loading.set(true);
    this.today.set(new Date());
    forkJoin({
      summary: this.api.summary(key),
      prev: this.api.summary(prevKey).pipe(catchError(() => of(null))),
      tx: this.api.transactions(from, to),
      cats: this.api.categories()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: r => {
          if (key !== this.monthKey()) return; // stale response after quick month switching
          this.summary.set(r.summary);
          this.prevSummary.set(r.prev);
          this.transactions.set(r.tx);
          this.categories.set(r.cats);
          this.error.set(false);
          this.loading.set(false);
        },
        error: () => {
          if (key !== this.monthKey()) return;
          this.error.set(true);
          this.loading.set(false);
        }
      });
  }

  shiftMonth(delta: number): void {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
    this.pendingDelete.set(null);
    this.load();
  }

  goToCurrentMonth(): void {
    const t = new Date();
    this.month.set(new Date(t.getFullYear(), t.getMonth(), 1));
    this.load();
  }

  // ---- filters ----------------------------------------------------------
  setTab(t: TxTab): void {
    this.tab.set(t);
  }

  toggleCategoryFilter(key: number | 'none'): void {
    if (this.manage()) return;
    this.catFilter.update(f => (f === key ? null : key));
  }

  onCategorySelect(value: string): void {
    this.catFilter.set(value === '' ? null : value === 'none' ? 'none' : Number(value));
  }

  catFilterValue(): string {
    const f = this.catFilter();
    return f === null ? '' : String(f);
  }

  // ---- transaction CRUD -------------------------------------------------
  openAdd(type: TransactionType = 'expense'): void {
    this.dialogError.set(null);
    this.dialog.set(this.blankForm(type));
  }

  openEdit(t: Transaction): void {
    this.dialogError.set(null);
    this.pendingDelete.set(null);
    this.dialog.set({
      id: t.id,
      type: t.type,
      amount: formatAmount(t.amount).replace(/\s/g, ''),
      categoryId: t.categoryId,
      description: t.description ?? '',
      note: t.note ?? '',
      date: t.date
    });
  }

  closeDialog(): void {
    this.dialog.set(null);
  }

  patchDialog(patch: Partial<FormModel>): void {
    this.dialog.update(d => (d ? { ...d, ...patch } : d));
  }

  saveDialog(): void {
    const d = this.dialog();
    if (!d || this.dialogBusy()) return;
    const body = this.toWrite(d);
    if (!body) {
      this.dialogError.set('amount');
      return;
    }
    this.dialogBusy.set(true);
    const req = d.id == null ? this.api.createTransaction(body) : this.api.updateTransaction(d.id, body);
    req.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.dialogBusy.set(false);
        this.dialog.set(null);
        this.followDate(body.date);
      },
      error: () => {
        this.dialogBusy.set(false);
        this.dialogError.set('save');
      }
    });
  }

  askDelete(id: number): void {
    this.pendingDelete.set(id);
  }

  confirmDelete(id: number): void {
    this.pendingDelete.set(null);
    this.transactions.update(list => list.filter(t => t.id !== id));
    this.api
      .deleteTransaction(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.load(), error: () => this.load() });
  }

  deleteFromDialog(): void {
    const d = this.dialog();
    if (d?.id == null) return;
    this.dialog.set(null);
    this.confirmDelete(d.id);
  }

  // ---- quick entry ------------------------------------------------------
  patchQuick(patch: Partial<FormModel>): void {
    this.quick.update(q => ({ ...q, ...patch }));
    if ('amount' in patch) this.quickError.set(false);
  }

  submitQuick(): void {
    if (this.quickBusy()) return;
    const q = this.quick();
    const body = this.toWrite(q);
    if (!body) {
      this.quickError.set(true);
      return;
    }
    this.quickBusy.set(true);
    this.api
      .createTransaction(body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.quickBusy.set(false);
          // keep type, category and date for fast consecutive entries
          this.quick.set({ ...q, amount: '', description: '' });
          this.quickFlash.set(true);
          setTimeout(() => this.quickFlash.set(false), 1600);
          this.followDate(body.date);
        },
        error: () => {
          this.quickBusy.set(false);
          this.quickError.set(true);
        }
      });
  }

  // ---- categories CRUD --------------------------------------------------
  startBudgetEdit(r: CategoryRow, event: Event): void {
    event.stopPropagation();
    if (!r.cat) return;
    this.budgetEdit.set(r.cat.id);
    this.budgetDraft.set(r.cat.monthlyBudget != null ? String(r.cat.monthlyBudget) : '');
  }

  commitBudget(cat: ExpenseCategory): void {
    if (this.budgetEdit() !== cat.id) return;
    this.budgetEdit.set(null);
    const raw = this.budgetDraft().trim();
    const parsed = raw === '' ? null : this.parseAmount(raw);
    if (raw !== '' && parsed === null) return;
    const budget = parsed === null || parsed === 0 ? null : parsed;
    if (budget === cat.monthlyBudget) return;
    this.saveCategory({ ...cat, monthlyBudget: budget });
  }

  cancelBudget(): void {
    this.budgetEdit.set(null);
  }

  renameCategory(cat: ExpenseCategory, name: string): void {
    const n = name.trim();
    if (!n || n === cat.name) return;
    this.saveCategory({ ...cat, name: n });
  }

  recolorCategory(cat: ExpenseCategory, color: string): void {
    if (!color || color.toLowerCase() === cat.color.toLowerCase()) return;
    this.saveCategory({ ...cat, color });
  }

  addCategory(): void {
    const name = this.newCatName().trim() || this.i18n.t('fin.cat.newName');
    const sortOrder = Math.max(0, ...this.categories().map(c => c.sortOrder + 1));
    this.api
      .createCategory({ name, color: this.newCatColor(), icon: null, monthlyBudget: null, sortOrder })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.newCatName.set('');
        this.newCatColor.set(this.nextColor());
        this.load();
      });
  }

  deleteCategory(id: number): void {
    this.catPendingDelete.set(null);
    if (this.catFilter() === id) this.catFilter.set(null);
    this.categories.update(list => list.filter(c => c.id !== id));
    this.api
      .deleteCategory(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.load(), error: () => this.load() });
  }

  toggleManage(): void {
    this.manage.update(v => !v);
    this.catPendingDelete.set(null);
    if (this.manage()) {
      this.catFilter.set(null);
      this.newCatColor.set(this.nextColor());
    }
  }

  private saveCategory(cat: ExpenseCategory): void {
    this.categories.update(list => list.map(c => (c.id === cat.id ? cat : c)));
    this.api
      .updateCategory(cat.id, {
        name: cat.name,
        color: cat.color,
        icon: cat.icon,
        monthlyBudget: cat.monthlyBudget,
        sortOrder: cat.sortOrder
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.load(), error: () => this.load() });
  }

  // ---- keyboard ---------------------------------------------------------
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.dialog()) this.dialog.set(null);
    this.pendingDelete.set(null);
    this.budgetEdit.set(null);
  }

  // ---- helpers ----------------------------------------------------------
  signed(t: Transaction): string {
    return (t.type === 'income' ? '+' : '−') + formatAmount(t.amount);
  }

  signedTotal(v: number): string {
    return (v > 0 ? '+' : v < 0 ? '−' : '') + formatAmount(Math.abs(v));
  }

  categoryById(id: number | null): ExpenseCategory | null {
    return id == null ? null : this.categories().find(c => c.id === id) ?? null;
  }

  dayTitle(b: DayBar): string {
    return `${this.dayLabel(b.date)} · ${formatAmount(b.spent)} zł`;
  }

  private row(
    key: number | 'none',
    name: string,
    color: string,
    spent: number,
    budget: number | null,
    cat: ExpenseCategory | null
  ): CategoryRow {
    const pct = budget && budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
    return { key, id: cat?.id ?? null, name, color, spent, budget, pct, over: !!budget && spent > budget, cat };
  }

  private blankForm(type: TransactionType): FormModel {
    const m = this.month?.();
    const now = new Date();
    // default date: today when viewing the current month, else the 1st of the viewed month
    const date = !m || monthKey(m) === monthKey(now) ? isoDate(now) : isoDate(m);
    return { id: null, type, amount: '', categoryId: null, description: '', note: '', date };
  }

  private toWrite(f: FormModel): TransactionWrite | null {
    const amount = this.parseAmount(f.amount);
    if (amount === null || amount <= 0 || !f.date) return null;
    return {
      type: f.type,
      amount,
      date: f.date,
      description: f.description.trim() || null,
      note: f.note.trim() || null,
      categoryId: f.categoryId
    };
  }

  private parseAmount(raw: string): number | null {
    const v = Number(String(raw).replace(/\s| /g, '').replace(',', '.'));
    if (!isFinite(v)) return null;
    return Math.round(v * 100) / 100;
  }

  /** After saving: jump to the month of the saved entry, then reload. */
  private followDate(date: string): void {
    const [y, mo] = date.split('-').map(Number);
    if (y && mo && `${y}-${String(mo).padStart(2, '0')}` !== this.monthKey()) {
      this.month.set(new Date(y, mo - 1, 1));
    }
    this.load();
  }

  private nextColor(): string {
    const used = new Set(this.categories().map(c => c.color.toLowerCase()));
    return PALETTE.find(c => !used.has(c.toLowerCase())) ?? PALETTE[this.categories().length % PALETTE.length];
  }

  private niceStep(v: number): number {
    const exp = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1))));
    const f = v / exp;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
  }

  private monthName(d: Date, withYear: boolean): string {
    const s = new Intl.DateTimeFormat(this.i18n.locale(), withYear ? { month: 'long', year: 'numeric' } : { month: 'long' }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  private dayLabel(date: string): string {
    const [y, m, d] = date.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const today = this.today();
    const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const short = new Intl.DateTimeFormat(this.i18n.locale(), { day: 'numeric', month: 'short' }).format(dt).replace(/\.$/, '');
    if (date === isoDate(today)) return `${this.i18n.t('fin.tx.today')} · ${short}`;
    if (date === isoDate(yest)) return `${this.i18n.t('fin.tx.yesterday')} · ${short}`;
    const wd = new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'short' }).format(dt).replace(/\.$/, '');
    return `${wd} · ${short}`;
  }
}
