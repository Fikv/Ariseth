import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import { LucideFileText, LucidePaperclip, LucideX } from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { I18nService } from '../../core/i18n/i18n.service';
import { LinkedNote, NoteHit, NoteLinkTarget, NoteLinksService } from './note-links.service';
import { noteLinkQuery } from './note-links.logic';

/** Lists notes linked to a task (taskId) or a day (date = yyyy-mm-dd) and lets the user attach/detach. */
@Component({
  selector: 'app-note-links',
  standalone: true,
  imports: [RouterLink, LucideFileText, LucidePaperclip, LucideX, TPipe],
  template: `
    <div class="nl">
      @if (loading() && notes().length === 0) {
        <p class="nl__muted">{{ 'noteLinks.loading' | t }}</p>
      }
      @for (n of notes(); track n.path) {
        <div class="nl__row" [class.is-missing]="n.missing">
          @if (n.missing) {
            <span class="nl__link" [attr.title]="n.path">
              <svg lucideFileText size="14" strokeWidth="1.8"></svg>
              <span class="nl__title">{{ n.title || n.path }}</span>
              <small class="nl__badge">{{ 'noteLinks.missing' | t }}</small>
            </span>
          } @else {
            <a class="nl__link" routerLink="/notes" [queryParams]="query(n)" [attr.title]="n.path">
              <svg lucideFileText size="14" strokeWidth="1.8"></svg>
              <span class="nl__title">{{ n.title || n.path }}</span>
              @if (n.auto) { <small class="nl__badge nl__badge--auto">{{ 'noteLinks.auto' | t }}</small> }
            </a>
          }
          @if (!n.auto) {
            <button type="button" class="nl__x" [attr.aria-label]="'noteLinks.remove' | t" [attr.title]="'noteLinks.remove' | t"
              (click)="detach(n)"><svg lucideX size="13" strokeWidth="2"></svg></button>
          }
        </div>
      } @empty {
        @if (!loading()) { <p class="nl__muted">{{ 'noteLinks.empty' | t }}</p> }
      }

      @if (picking()) {
        <div class="nl__pick">
          <input class="input nl__q" type="search" autocomplete="off" [placeholder]="'noteLinks.search' | t"
            [value]="query$Value()" (input)="onQuery($event)" (keydown.escape)="closePicker()" />
          @if (hits().length) {
            <div class="nl__hits">
              @for (h of hits(); track h.id) {
                <button type="button" class="nl__hit" [disabled]="isLinked(h)" (click)="attach(h)">
                  <strong>{{ h.title }}</strong><small>{{ h.path }}</small>
                </button>
              }
            </div>
          } @else if (query$Value().trim().length > 0 && !searching()) {
            <p class="nl__muted">{{ 'noteLinks.noHits' | t }}</p>
          }
        </div>
      } @else {
        <button type="button" class="btn btn--ghost btn--sm nl__add" (click)="openPicker()">
          <svg lucidePaperclip size="14" strokeWidth="1.9"></svg><span>{{ 'noteLinks.attach' | t }}</span>
        </button>
      }
      @if (error()) { <p class="nl__err" role="alert">{{ error() }}</p> }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .nl { display: flex; flex-direction: column; gap: 4px; }
    .nl__row { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .nl__link {
      flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 9px;
      color: var(--text); text-decoration: none; font-size: 13.5px;
    }
    a.nl__link:hover { background: var(--hover); }
    a.nl__link svg { color: var(--accent); flex: none; }
    .nl__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .is-missing .nl__link { color: var(--muted); opacity: .7; }
    .is-missing .nl__title { text-decoration: line-through; }
    .nl__badge {
      flex: none; margin-left: auto; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line-2);
      font-family: var(--font-mono); font-size: 9.5px; letter-spacing: .6px; text-transform: uppercase; color: var(--muted);
    }
    .nl__badge--auto { border-color: transparent; background: var(--accent-soft); color: var(--accent); }
    .nl__x {
      flex: none; width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 8px;
      background: transparent; color: var(--muted); cursor: pointer;
    }
    .nl__x:hover { background: var(--hover); color: var(--text); }
    .nl__muted { margin: 2px 0; font-size: 12.5px; color: var(--muted); }
    .nl__err { margin: 2px 0; font-size: 12.5px; color: #ef4444; }
    .nl__add { align-self: flex-start; gap: 6px; }
    .nl__pick { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
    .nl__q { height: 38px; font: inherit; font-size: 13.5px; }
    .nl__hits { display: flex; flex-direction: column; max-height: 220px; overflow-y: auto; gap: 2px; }
    .nl__hit {
      display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 9px; border: 0; border-radius: 9px;
      background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer; min-width: 0;
    }
    .nl__hit:hover:not(:disabled) { background: var(--hover); }
    .nl__hit:disabled { opacity: .45; cursor: default; }
    .nl__hit strong { font-size: 13.5px; font-weight: 500; }
    .nl__hit small { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--muted); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteLinksComponent {
  private readonly api = inject(NoteLinksService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly taskId = input<number | string | null | undefined>(null);
  readonly date = input<string | null | undefined>(null);
  /** Emits the number of linked notes after every load/change. */
  readonly countChange = output<number>();

  readonly notes = signal<LinkedNote[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly picking = signal(false);
  readonly hits = signal<NoteHit[]>([]);
  readonly searching = signal(false);
  readonly query$Value = signal('');

  private readonly target = computed<NoteLinkTarget | null>(() => {
    const id = this.taskId();
    if (id != null && id !== '') return { kind: 'task', taskId: Number(id) };
    const date = this.date();
    return date ? { kind: 'day', date } : null;
  });

  private readonly search$ = new Subject<string>();

  constructor() {
    effect(() => {
      const target = this.target();
      untracked(() => this.load(target));
    });

    this.search$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap(q => {
          if (!q.trim()) return of([] as NoteHit[]);
          this.searching.set(true);
          return this.api.search(q.trim(), 20).pipe(catchError(() => of([] as NoteHit[])));
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(list => {
        this.hits.set(list);
        this.searching.set(false);
      });
  }

  query(n: LinkedNote): Record<string, string> {
    return noteLinkQuery(n);
  }

  isLinked(h: NoteHit): boolean {
    return this.notes().some(n => n.id === h.id || n.path === h.path);
  }

  openPicker(): void {
    this.picking.set(true);
    this.query$Value.set('');
    this.hits.set([]);
  }

  closePicker(): void {
    this.picking.set(false);
  }

  onQuery(ev: Event): void {
    const q = (ev.target as HTMLInputElement).value;
    this.query$Value.set(q);
    this.search$.next(q);
  }

  attach(h: NoteHit): void {
    const target = this.target();
    if (!target) return;
    this.api.attach(target, h.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => {
        this.apply(list);
        this.closePicker();
      },
      error: () => this.error.set(this.i18n.t('noteLinks.attachFail'))
    });
  }

  detach(n: LinkedNote): void {
    const target = this.target();
    if (!target || n.auto) return;
    const prev = this.notes();
    this.notes.set(prev.filter(x => x.path !== n.path));
    this.api.detach(target, n.path).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => this.apply(list),
      error: () => {
        this.notes.set(prev);
        this.error.set(this.i18n.t('noteLinks.removeFail'));
      }
    });
  }

  private load(target: NoteLinkTarget | null): void {
    this.notes.set([]);
    this.error.set(null);
    this.picking.set(false);
    if (!target || !this.isBrowser) return;
    this.loading.set(true);
    this.api.list(target).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => {
        this.loading.set(false);
        // ignore stale responses after the target changed
        if (this.target() === target) this.apply(list);
      },
      error: () => this.loading.set(false)
    });
  }

  private apply(list: LinkedNote[]): void {
    this.error.set(null);
    this.notes.set(list ?? []);
    this.countChange.emit(this.notes().length);
  }
}
