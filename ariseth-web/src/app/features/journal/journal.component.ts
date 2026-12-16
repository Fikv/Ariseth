import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  LucideChevronLeft,
  LucideChevronRight,
  LucideEye,
  LucidePencil,
  LucideTriangleAlert,
  LucideX
} from '@lucide/angular';
import { Subscription, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { ModuleSlotComponent } from '../../core/modules/module-slot.component';
import { ArisethHostService } from '../../core/modules/ariseth-host.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { FinanceService, Transaction, formatAmount, isoDate } from '../finance/finance.service';
import { asConflict } from '../notes/note-edit/note-edit.model';
import { NoteReaderComponent } from '../notes/note-reader/note-reader.component';
import type { NoteDetail } from '../notes/note.service';
import { TaskDto, TaskService } from '../tasks/task.service';
import {
  JournalEntry,
  JournalListItem,
  JournalService,
  JournalStats,
  JournalWrite,
  isNoWritePermission,
  isVaultNotConnected,
  journalPath,
  normalizeEntry
} from './journal.service';

const AUTOSAVE_MS = 1000;
const RECENT_DAYS = 180;
const LEVELS = [1, 2, 3, 4, 5] as const;

type SaveState = 'loading' | 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict' | 'vault' | 'noWrite' | 'loadError';

interface Draft {
  mood: number | null;
  energy: number | null;
  tags: string[];
  gratitude: [string, string, string];
  body: string;
}

interface CalDay {
  date: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  future: boolean;
  mood: number | null;
  hasEntry: boolean;
}

const EMPTY_DRAFT: Draft = { mood: null, energy: null, tags: [], gratitude: ['', '', ''], body: '' };

function parseIso(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function isIsoDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(parseIso(v).getTime());
}

function cleanTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, '-');
}

function draftFrom(e: JournalEntry): Draft {
  const g = e.gratitude;
  return {
    mood: e.mood,
    energy: e.energy,
    tags: [...e.tags],
    gratitude: [g[0] ?? '', g[1] ?? '', g[2] ?? ''],
    body: e.body
  };
}

@Component({
  selector: 'app-journal',
  standalone: true,
  imports: [
    ModuleSlotComponent,
    PageHeaderComponent,
    NoteReaderComponent,
    RouterLink,
    TPipe,
    LucideChevronLeft,
    LucideChevronRight,
    LucidePencil,
    LucideEye,
    LucideX,
    LucideTriangleAlert
  ],
  templateUrl: './journal.component.html',
  styleUrl: './journal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class JournalComponent {
  private readonly api = inject(JournalService);
  private readonly tasksApi = inject(TaskService);
  private readonly financeApi = inject(FinanceService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly i18n = inject(I18nService);

  readonly levels = LEVELS;
  readonly fmt = formatAmount;
  readonly gratitudeSlots = [0, 1, 2] as const;

  // ---- selection / calendar --------------------------------------------
  readonly today = signal(isoDate(new Date()));
  readonly selected = signal(this.today());
  readonly month = signal(this.firstOfMonth(new Date()));

  // ---- data -------------------------------------------------------------
  readonly monthItems = signal<JournalListItem[]>([]);
  readonly recentItems = signal<JournalListItem[]>([]);
  readonly stats = signal<JournalStats | null>(null);
  readonly allTasks = signal<TaskDto[]>([]);
  readonly dayTx = signal<Transaction[]>([]);
  readonly search = signal('');

  // ---- editor -----------------------------------------------------------
  readonly draft = signal<Draft>(EMPTY_DRAFT);
  readonly state = signal<SaveState>('loading');
  readonly savedAt = signal<Date | null>(null);
  readonly hasNote = signal(false);
  readonly view = signal<'write' | 'preview'>('write');
  readonly tagInput = signal('');
  private baseRev: string | null = null;
  private conflictRev: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private again = false;
  private loadSub: Subscription | null = null;
  private started = false;

  // ---- derived ----------------------------------------------------------
  readonly isFuture = computed(() => this.selected() > this.today());
  readonly locked = computed(() => this.isFuture() || this.state() === 'loading' || this.state() === 'vault' || this.state() === 'noWrite' || this.state() === 'loadError');

  readonly dateHeading = computed(() => {
    this.i18n.lang();
    const s = new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(parseIso(this.selected()));
    return s.charAt(0).toUpperCase() + s.slice(1);
  });
  readonly yearLabel = computed(() => this.selected().slice(0, 4));
  readonly path = computed(() => journalPath(this.selected()));

  readonly monthLabel = computed(() => {
    this.i18n.lang();
    const s = new Intl.DateTimeFormat(this.i18n.locale(), { month: 'long', year: 'numeric' }).format(this.month());
    return s.charAt(0).toUpperCase() + s.slice(1);
  });

  readonly weekKeys = Array.from({ length: 7 }, (_, i) => `common.dayShort.${i}`);

  /** Mood per date from every list we have (month list wins). */
  private readonly moodByDate = computed(() => {
    const m = new Map<string, JournalListItem>();
    for (const it of this.recentItems()) m.set(it.date, it);
    for (const it of this.monthItems()) m.set(it.date, it);
    return m;
  });

  readonly calendar = computed<CalDay[]>(() => {
    const first = this.month();
    const today = this.today();
    const map = this.moodByDate();
    const lead = (first.getDay() + 6) % 7; // Monday-first
    const start = addDays(first, -lead);
    const daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells = Math.ceil((lead + daysIn) / 7) * 7;
    return Array.from({ length: cells }, (_, i) => {
      const d = addDays(start, i);
      const key = isoDate(d);
      const it = map.get(key);
      return {
        date: key,
        day: d.getDate(),
        inMonth: d.getMonth() === first.getMonth(),
        isToday: key === today,
        future: key > today,
        mood: it?.mood ?? null,
        hasEntry: !!it
      };
    });
  });

  readonly canNextMonth = computed(() => this.month() < this.firstOfMonth(parseIso(this.today())));

  readonly moodSeries = computed(() => {
    const s = this.stats()?.moodSeries ?? [];
    const today = this.today();
    return s.map(p => ({ ...p, isToday: p.date === today, day: Number(p.date.slice(8)) }));
  });
  readonly hasMoodData = computed(() => this.moodSeries().some(p => p.mood != null));
  readonly moodAvg = computed(() => {
    const v = this.moodSeries().filter(p => p.mood != null).map(p => p.mood as number);
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null;
  });

  readonly filteredRecent = computed(() => {
    const q = this.search().trim().toLowerCase().replace(/^#/, '');
    const list = this.recentItems();
    if (!q) return list.slice(0, 40);
    return list.filter(it => (it.excerpt ?? '').toLowerCase().includes(q) || (it.tags ?? []).some(t => t.toLowerCase().includes(q)));
  });

  readonly wordCount = computed(() => {
    const t = this.draft().body.trim();
    return t ? t.split(/\s+/).length : 0;
  });

  readonly previewNote = computed<NoteDetail>(() => ({
    id: 0,
    path: this.path(),
    title: '',
    tags: null,
    dropboxModified: null,
    updatedTimestamp: '',
    createdTimestamp: '',
    dropboxRev: null,
    body: this.draft().body
  }));

  readonly dayTasks = computed(() => {
    const d = this.selected();
    return this.allTasks()
      .filter(t => t.dueDate === d)
      .map(t => ({ id: t.id, title: t.title, done: t.status === 'done', time: this.hhmm(t.startsAt) }))
      .sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  });
  readonly daySpent = computed(() => this.dayTx().filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0));

  readonly statusText = computed(() => {
    this.i18n.lang();
    switch (this.state()) {
      case 'loading': return this.i18n.t('jr.state.loading');
      case 'saving': return this.i18n.t('jr.state.saving');
      case 'dirty': return this.i18n.t('jr.state.dirty');
      case 'error': return this.i18n.t('jr.state.error');
      case 'saved':
      case 'idle': {
        const at = this.savedAt();
        if (at) return this.i18n.t('jr.state.saved', { time: this.hhmm(at.toISOString()) ?? '' });
        return this.hasNote() ? '' : this.i18n.t('jr.state.new');
      }
      default: return '';
    }
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      const d = q.get('date');
      const target = isIsoDate(d) && d <= this.today() ? d : this.today();
      if (!this.started || target !== this.selected()) this.select(target, false, true);
    });
    this.loadMonth();
    this.loadRecent();
    this.loadStats();
    this.tasksApi
      .list()
      .pipe(catchError(() => of([] as TaskDto[])), takeUntilDestroyed(this.destroyRef))
      .subscribe(list => this.allTasks.set(list));
    this.destroyRef.onDestroy(() => this.flush());

    // Shell-wide selected date for module widgets (@ariseth/sdk ArisethContext.selectedDate).
    const arisethHost = inject(ArisethHostService);
    effect(() => {
      const day = this.selected();
      untracked(() => arisethHost.setSelectedDate(day));
    }, { allowSignalWrites: true });
    this.destroyRef.onDestroy(() => arisethHost.setSelectedDate(null));
  }

  // ---- navigation -------------------------------------------------------
  select(date: string, updateUrl = true, force = false): void {
    if (date > this.today()) return;
    if (force || date !== this.selected()) {
      this.started = true;
      this.flush();
      this.selected.set(date);
      const d = parseIso(date);
      if (this.firstOfMonth(d).getTime() !== this.month().getTime()) {
        this.month.set(this.firstOfMonth(d));
        this.loadMonth();
      }
      this.loadEntry(date);
      this.loadDayTx(date);
    }
    if (updateUrl) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { date: date === this.today() ? null : date },
        replaceUrl: true
      });
    }
  }

  goToday(): void {
    this.today.set(isoDate(new Date()));
    this.select(this.today());
  }

  shiftMonth(delta: number): void {
    const m = this.month();
    const next = new Date(m.getFullYear(), m.getMonth() + delta, 1);
    if (delta > 0 && !this.canNextMonth()) return;
    this.month.set(next);
    this.loadMonth();
  }

  // ---- draft edits ------------------------------------------------------
  setMood(v: number): void {
    this.patch({ mood: this.draft().mood === v ? null : v });
  }

  setEnergy(v: number): void {
    this.patch({ energy: this.draft().energy === v ? null : v });
  }

  setGratitude(i: number, value: string): void {
    const g = [...this.draft().gratitude] as Draft['gratitude'];
    g[i] = value;
    this.patch({ gratitude: g });
  }

  setBody(event: Event): void {
    this.patch({ body: (event.target as HTMLTextAreaElement).value });
  }

  onTagKey(event: KeyboardEvent): void {
    const el = event.target as HTMLInputElement;
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.addTag(el.value);
    } else if (event.key === 'Backspace' && !el.value && this.draft().tags.length) {
      this.removeTag(this.draft().tags[this.draft().tags.length - 1]);
    }
  }

  addTag(raw: string): void {
    const tags = raw.split(',').map(cleanTag).filter(Boolean);
    this.tagInput.set('');
    if (!tags.length) return;
    const cur = this.draft().tags;
    const next = [...cur];
    for (const t of tags) if (!next.some(x => x.toLowerCase() === t.toLowerCase())) next.push(t);
    if (next.length !== cur.length) this.patch({ tags: next });
  }

  removeTag(tag: string): void {
    this.patch({ tags: this.draft().tags.filter(t => t !== tag) });
  }

  private patch(p: Partial<Draft>): void {
    if (this.locked() || this.state() === 'conflict') return;
    this.draft.update(d => ({ ...d, ...p }));
    this.state.set('dirty');
    this.schedule();
  }

  // ---- saving -----------------------------------------------------------
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      this.saveNow();
    }
  }

  saveNow(): void {
    if (this.state() === 'dirty' || this.state() === 'error') {
      this.clearTimer();
      this.save();
    }
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(() => this.save(), AUTOSAVE_MS);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Saves pending changes for the current date right away (before switching dates / leaving). */
  private flush(): void {
    this.clearTimer();
    if (this.state() === 'dirty' || this.state() === 'error') this.save(true);
  }

  private payload(rev: string | null): JournalWrite {
    const d = this.draft();
    return {
      mood: d.mood,
      energy: d.energy,
      tags: d.tags,
      gratitude: d.gratitude.map(g => g.trim()).filter(Boolean),
      body: d.body,
      baseRev: rev
    };
  }

  /**
   * One save at a time per page. Edits made while a save is in flight trigger another save
   * once it returns (with the new rev). `detached` = fire-and-forget for a date we're leaving.
   */
  private save(detached = false, rev: string | null = this.baseRev): void {
    if (this.inFlight && !detached) {
      this.again = true;
      return;
    }
    const date = this.selected();
    const body = this.payload(rev);
    if (detached) {
      this.api.save(date, body).subscribe({ next: e => this.upsertItem(e), error: () => {} });
      return;
    }
    this.inFlight = true;
    this.again = false;
    this.state.set('saving');
    this.api.save(date, body).subscribe({
      next: raw => {
        this.inFlight = false;
        const e = normalizeEntry(raw);
        this.upsertItem(e);
        if (this.selected() !== date) return;
        this.baseRev = e.rev;
        this.hasNote.set(e.noteId != null || e.rev != null);
        this.savedAt.set(new Date());
        if (this.again) {
          this.state.set('dirty');
          this.save();
        } else if (this.state() === 'saving') {
          this.state.set('saved');
        }
        this.loadStats();
      },
      error: err => {
        this.inFlight = false;
        if (this.selected() !== date) return;
        const c = asConflict(err);
        if (isVaultNotConnected(err)) this.state.set('vault');
        else if (isNoWritePermission(err)) this.state.set('noWrite');
        else if (c) {
          this.conflictRev = c.remoteRev || null;
          this.state.set('conflict');
        } else this.state.set('error');
      }
    });
  }

  conflictReload(): void {
    this.conflictRev = null;
    this.loadEntry(this.selected());
  }

  conflictOverwrite(): void {
    const rev = this.conflictRev;
    this.conflictRev = null;
    this.state.set('dirty');
    this.save(false, rev);
  }

  retryLoad(): void {
    this.loadEntry(this.selected());
  }

  // ---- loading ----------------------------------------------------------
  private loadEntry(date: string): void {
    this.loadSub?.unsubscribe();
    this.clearTimer();
    this.again = false;
    this.state.set('loading');
    this.savedAt.set(null);
    this.baseRev = null;
    this.draft.set(EMPTY_DRAFT);
    this.tagInput.set('');
    this.loadSub = this.api.get(date).subscribe({
      next: raw => {
        if (this.selected() !== date) return;
        const e = normalizeEntry(raw);
        this.baseRev = e.rev;
        this.hasNote.set(e.noteId != null || e.rev != null);
        this.draft.set(draftFrom(e));
        this.state.set('idle');
      },
      error: err => {
        if (this.selected() !== date) return;
        this.hasNote.set(false);
        this.state.set(isVaultNotConnected(err) ? 'vault' : 'loadError');
      }
    });
  }

  private loadMonth(): void {
    const m = this.month();
    const from = isoDate(m);
    const to = isoDate(new Date(m.getFullYear(), m.getMonth() + 1, 0));
    this.api
      .list(from, to)
      .pipe(catchError(() => of([] as JournalListItem[])), takeUntilDestroyed(this.destroyRef))
      .subscribe(list => {
        if (isoDate(this.month()) === from) this.monthItems.set(list ?? []);
      });
  }

  private loadRecent(): void {
    const to = this.today();
    const from = isoDate(addDays(parseIso(to), -RECENT_DAYS));
    this.api
      .list(from, to)
      .pipe(catchError(() => of([] as JournalListItem[])), takeUntilDestroyed(this.destroyRef))
      .subscribe(list => this.recentItems.set(list ?? []));
  }

  private loadStats(): void {
    this.api
      .stats()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe(s => s && this.stats.set(s));
  }

  private loadDayTx(date: string): void {
    this.dayTx.set([]);
    this.financeApi
      .transactions(date, date)
      .pipe(catchError(() => of([] as Transaction[])), takeUntilDestroyed(this.destroyRef))
      .subscribe(list => {
        if (this.selected() === date) this.dayTx.set(list);
      });
  }

  /** Reflects a saved entry in the calendar / recent list without refetching. */
  private upsertItem(e: JournalEntry): void {
    const text = e.body.replace(/[#>*_`~\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim();
    const item: JournalListItem = {
      date: e.date,
      noteId: e.noteId,
      mood: e.mood ?? null,
      energy: e.energy ?? null,
      tags: e.tags ?? [],
      excerpt: text.slice(0, 140),
      wordCount: text ? text.split(' ').length : 0
    };
    const up = (list: JournalListItem[]) => {
      const rest = list.filter(i => i.date !== e.date);
      return [...rest, item].sort((a, b) => b.date.localeCompare(a.date));
    };
    this.recentItems.update(up);
    if (e.date.slice(0, 7) === isoDate(this.month()).slice(0, 7)) this.monthItems.update(up);
  }

  // ---- helpers ----------------------------------------------------------
  shortDate(date: string): string {
    this.i18n.lang();
    return new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'short', day: 'numeric', month: 'short' }).format(parseIso(date));
  }

  moodLabel(m: number | null): string {
    return m ? `${this.i18n.t('jr.mood')}: ${m}/5 · ${this.i18n.t('jr.mood.' + m)}` : '';
  }

  txLabel(t: Transaction): string {
    return t.description || t.category?.name || '—';
  }

  private hhmm(iso: string | null): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  private firstOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }
}
