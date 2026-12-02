import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import {
  LucideCloud,
  LucideFileText,
  LucideFolderOpen,
  LucideMaximize2,
  LucideMinimize2,
  LucideRefreshCw,
  LucideTrash2
} from '@lucide/angular';
import { Observable, catchError, debounceTime, distinctUntilChanged, finalize, map, of, shareReplay, switchMap, tap } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { NoteReaderComponent, WikiLinkClick } from './note-reader/note-reader.component';
import { NoteTreeComponent } from './note-tree/note-tree.component';
import { folderOf } from './note-tree/note-tree.model';
import { NoteTreeStore } from './note-tree/note-tree.store';
import { NoteDetail, NoteService, NoteSummary } from './note.service';

const SEARCH_DEBOUNCE_MS = 250;
const NOTICE_MS = 4000;

/** Cache key for a wikilink target: case-insensitive, Unicode-normalised. */
function targetKey(target: string): string {
  return target.normalize('NFC').trim().toLowerCase();
}

@Component({
  selector: 'app-notes',
  standalone: true,
  imports: [
    PageHeaderComponent,
    RouterLink,
    LucideRefreshCw,
    LucideCloud,
    LucideFolderOpen,
    LucideFileText,
    LucideTrash2,
    LucideMaximize2,
    LucideMinimize2,
    TPipe,
    NoteTreeComponent,
    NoteReaderComponent
  ],
  providers: [NoteTreeStore],
  templateUrl: './notes.component.html',
  styleUrl: './notes.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotesComponent {
  private readonly api = inject(NoteService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  readonly tree = inject(NoteTreeStore);
  private readonly doc = inject(DOCUMENT);

  private readonly readerPane = viewChild<ElementRef<HTMLElement>>('readerPane');
  private readonly readerScroll = viewChild<ElementRef<HTMLElement>>('readerScroll');
  /** Reader shown full screen (Fullscreen API, or a fixed overlay where it is unavailable). */
  readonly fullscreen = signal(false);

  readonly selected = signal<NoteDetail | null>(null);
  /** Heading to scroll to in the selected note (wikilink `#heading`). */
  readonly heading = signal<string | null>(null);
  readonly query = signal('');
  readonly statusLoaded = signal(false);
  readonly syncing = signal(false);
  readonly connecting = signal(false);
  readonly clearing = signal(false);
  readonly error = signal<string | null>(null);
  /** Short, auto-dismissed message (e.g. "note not found"). */
  readonly notice = signal<string | null>(null);
  readonly connected = signal(false);
  readonly configured = signal(false);
  readonly noteCount = signal(0);

  /** Search results; `null` when no search is active. */
  readonly results = signal<NoteSummary[] | null>(null);
  readonly searchLoading = signal(false);
  readonly searching = computed(() => this.query().trim().length > 0);

  readonly loading = computed(() => !this.statusLoaded() || this.tree.rootState() === 'loading');
  readonly treeEmpty = computed(() => this.tree.rootState() === 'ready' && this.tree.rows().length === 0);

  private selectSeq = 0;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Resolved wikilink targets (`null` = not found). */
  private readonly resolved = new Map<string, NoteSummary | null>();
  /** In-flight resolve requests, shared by concurrent clicks on the same target. */
  private readonly resolving = new Map<string, Observable<NoteSummary | null>>();

  constructor() {
    if (!this.isBrowser) return;
    this.loadStatus();
    this.tree.loadRoot();
    this.setupSearch();
    this.setupFullscreen();
    this.destroyRef.onDestroy(() => {
      if (this.noticeTimer) clearTimeout(this.noticeTimer);
    });
  }

  /** Toggles the reader between the page and full screen. */
  toggleFullscreen(): void {
    const pane = this.readerPane()?.nativeElement;
    if (!pane) return;
    if (this.doc.fullscreenElement) {
      void this.doc.exitFullscreen();
      return;
    }
    if (this.fullscreen()) {
      // overlay fallback (no Fullscreen API, e.g. iPhone Safari)
      this.fullscreen.set(false);
      return;
    }
    if (pane.requestFullscreen) {
      pane.requestFullscreen().catch(() => this.fullscreen.set(true));
    } else {
      this.fullscreen.set(true);
    }
  }

  private setupFullscreen(): void {
    const onChange = () => this.fullscreen.set(this.doc.fullscreenElement === this.readerPane()?.nativeElement);
    // Esc closes the overlay fallback; the real Fullscreen API handles Esc itself
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.fullscreen() && !this.doc.fullscreenElement) this.fullscreen.set(false);
    };
    this.doc.addEventListener('fullscreenchange', onChange);
    this.doc.addEventListener('keydown', onKey);
    this.destroyRef.onDestroy(() => {
      this.doc.removeEventListener('fullscreenchange', onChange);
      this.doc.removeEventListener('keydown', onKey);
      if (this.doc.fullscreenElement) void this.doc.exitFullscreen();
    });
  }

  /** Opens a note. `reveal` expands its folder chain in the tree (search / wikilink opens). */
  select(note: NoteSummary, reveal = false, heading: string | null = null): void {
    const seq = ++this.selectSeq;
    if (reveal) this.tree.reveal(note.path);
    this.api
      .get(note.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: detail => {
          // Ignore responses that arrive after a newer selection.
          if (seq !== this.selectSeq) return;
          this.heading.set(heading);
          // New object even for the same note so the reader re-renders and scrolls to the heading.
          this.selected.set({ ...detail });
          // the reader scrolls on its own now: start a newly opened note at the top
          if (!heading) this.readerScroll()?.nativeElement.scrollTo({ top: 0 });
        },
        error: () => {
          if (seq === this.selectSeq) this.error.set(this.i18n.t('notes.loadNoteError'));
        }
      });
  }

  /** Wikilink click: resolve the target through the API (cached), then open and reveal it. */
  openLink(link: WikiLinkClick): void {
    this.resolveTarget(link.target)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(note => {
        if (note) this.select(note, true, link.heading || null);
        else this.showNotice(this.i18n.t('notes.notFound', { target: link.target }));
      });
  }

  folderLabel(note: NoteSummary): string {
    return folderOf(note.path, this.tree.root()) || '/';
  }

  connect(): void {
    if (!this.configured()) {
      this.error.set(null);
      void this.router.navigate(['/settings'], { fragment: 'integrations' });
      return;
    }
    this.connecting.set(true);
    this.error.set(null);
    this.api
      .authorizeUrl()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ url }) => {
          window.location.href = url;
        },
        error: err => {
          this.connecting.set(false);
          this.error.set(err?.error?.message ?? 'Could not start Dropbox connect');
        }
      });
  }

  sync(): void {
    this.syncing.set(true);
    this.error.set(null);
    this.api
      .sync()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.syncing.set(false);
          this.forgetResolved();
          this.loadStatus();
          this.tree.loadRoot();
          this.refreshSelected();
        },
        error: err => {
          this.syncing.set(false);
          this.error.set(err?.error?.message ?? 'Sync failed — connect Dropbox in Settings');
        }
      });
  }

  /** Asks for confirmation (with a fresh note count), deletes all notes and resets the page. */
  clearNotes(): void {
    if (this.clearing()) return;
    this.clearing.set(true);
    this.error.set(null);
    this.api
      .dropboxStatus()
      .pipe(
        map(s => s.noteCount),
        catchError(() => of(this.noteCount())),
        switchMap(count => {
          this.noteCount.set(count);
          const ok = window.confirm(this.i18n.t('notes.clearConfirm', { count }));
          return ok ? this.api.clear().pipe(map(r => r.deleted)) : of(null);
        }),
        finalize(() => this.clearing.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: deleted => {
          if (deleted === null) return;
          this.selectSeq++;
          this.selected.set(null);
          this.heading.set(null);
          this.noteCount.set(0);
          this.forgetResolved();
          if (this.searching()) this.results.set([]);
          this.tree.reset();
          this.showNotice(this.i18n.t('notes.cleared', { count: deleted }));
        },
        error: err => this.error.set(err?.error?.message ?? this.i18n.t('notes.clearError'))
      });
  }

  private setupSearch(): void {
    toObservable(this.query)
      .pipe(
        map(q => q.trim()),
        debounceTime(SEARCH_DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap(q => {
          if (!q) {
            this.searchLoading.set(false);
            return of(null);
          }
          this.searchLoading.set(true);
          return this.api.search(q, 100).pipe(
            catchError(() => {
              this.error.set(this.i18n.t('notes.searchError'));
              return of([] as NoteSummary[]);
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(list => {
        this.searchLoading.set(false);
        this.results.set(list);
      });
  }

  private resolveTarget(target: string): Observable<NoteSummary | null> {
    const key = targetKey(target);
    if (this.resolved.has(key)) return of(this.resolved.get(key) ?? null);
    let req = this.resolving.get(key);
    if (!req) {
      req = this.api.resolve(target).pipe(
        // 404 (and other errors) mean "not found"; only cache real 404s.
        catchError(err => {
          if (err?.status === 404) this.resolved.set(key, null);
          return of(null);
        }),
        tap(note => {
          if (note) this.resolved.set(key, note);
        }),
        finalize(() => this.resolving.delete(key)),
        shareReplay({ bufferSize: 1, refCount: false })
      );
      this.resolving.set(key, req);
    }
    return req;
  }

  private forgetResolved(): void {
    this.resolved.clear();
    this.resolving.clear();
  }

  /** After a sync, reload the open note (it may have changed or been removed). */
  private refreshSelected(): void {
    const sel = this.selected();
    if (!sel) return;
    const seq = ++this.selectSeq;
    this.api
      .get(sel.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: detail => {
          if (seq === this.selectSeq) this.selected.set(detail);
        },
        error: () => {
          if (seq === this.selectSeq) this.selected.set(null);
        }
      });
  }

  private loadStatus(): void {
    this.api
      .dropboxStatus()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: s => {
          this.connected.set(s.connected);
          this.configured.set(s.configured);
          this.noteCount.set(s.noteCount);
          this.statusLoaded.set(true);
        },
        error: () => {
          this.connected.set(false);
          this.configured.set(false);
          this.statusLoaded.set(true);
        }
      });
  }

  private showNotice(text: string): void {
    this.notice.set(text);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_MS);
  }
}
