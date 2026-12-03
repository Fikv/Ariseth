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
import type { CanDeactivateFn } from '@angular/router';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  LucideCloud,
  LucideFilePlus,
  LucideFileText,
  LucideFolderOpen,
  LucideMaximize2,
  LucideMinimize2,
  LucidePencil,
  LucideRefreshCw,
  LucideSave,
  LucideTrash2,
  LucideX
} from '@lucide/angular';
import { Observable, catchError, debounceTime, distinctUntilChanged, finalize, map, of, shareReplay, switchMap, tap } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ConflictChoice, NoteConflictComponent } from './note-conflict/note-conflict.component';
import {
  DeepLink,
  asConflict,
  bodyForSave,
  checkNoteName,
  copyName,
  isDirty,
  newNoteBody,
  normalizeEol,
  noteBaseName,
  noteFolder,
  parseDeepLink,
  samePath
} from './note-edit/note-edit.model';
import { NoteEditorComponent } from './note-editor/note-editor.component';
import { NoteLinksComponent } from './note-links/note-links.component';
import { NoteReaderComponent, WikiLinkClick } from './note-reader/note-reader.component';
import { NoteTreeComponent } from './note-tree/note-tree.component';
import { folderOf, relativeToRoot } from './note-tree/note-tree.model';
import { NoteTreeStore } from './note-tree/note-tree.store';
import { NoteConflict, NoteDetail, NoteService, NoteSummary } from './note.service';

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
    LucidePencil,
    LucideSave,
    LucideX,
    LucideFilePlus,
    TPipe,
    NoteTreeComponent,
    NoteReaderComponent,
    NoteEditorComponent,
    NoteConflictComponent,
    NoteLinksComponent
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
  private readonly route = inject(ActivatedRoute);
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
  /** Dropbox token can write files (`files.content.write`); otherwise editing is disabled. */
  readonly canWrite = signal(false);

  // --- editing -------------------------------------------------------------------------------
  private readonly editor = viewChild(NoteEditorComponent);
  readonly editing = signal(false);
  readonly draft = signal('');
  readonly saving = signal(false);
  readonly dirty = computed(() => this.editing() && isDirty(this.selected()?.body, this.draft()));
  /** Open save conflict (409); the dialog is shown while set. */
  readonly conflict = signal<NoteConflict | null>(null);
  readonly conflictBusy = signal(false);
  readonly conflictCopyName = computed(() => {
    const sel = this.selected();
    return sel ? copyName(sel.path) : '';
  });

  // --- new note ------------------------------------------------------------------------------
  readonly newOpen = signal(false);
  readonly newName = signal('');
  readonly newError = signal<string | null>(null);
  readonly creating = signal(false);
  /** Target folder for a new note: the open note's folder, or the root. */
  readonly newFolder = computed(() => {
    const sel = this.selected();
    return sel ? noteFolder(sel.path, this.tree.root()) : '';
  });
  readonly newFolderLabel = computed(() => relativeToRoot(this.newFolder(), this.tree.root()) || '/');

  /** Search results; `null` when no search is active. */
  readonly results = signal<NoteSummary[] | null>(null);
  readonly searchLoading = signal(false);
  readonly searching = computed(() => this.query().trim().length > 0);

  readonly loading = computed(() => !this.statusLoaded() || this.tree.rootState() === 'loading');
  readonly treeEmpty = computed(() => this.tree.rootState() === 'ready' && this.tree.rows().length === 0);

  private selectSeq = 0;
  /** Id of the note last requested (open or loading); deep links for it are ignored. */
  private requestedId: number | null = null;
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
    this.setupDeepLinks();
    this.setupBeforeUnload();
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
  select(note: Pick<NoteSummary, 'id'> & Partial<NoteSummary>, reveal = false, heading: string | null = null): void {
    // Clicking the note being edited keeps the editor as it is.
    if (this.editing() && this.selected()?.id === note.id) return;
    if (!this.confirmDiscard()) return;
    this.exitEdit();
    this.load(note, reveal, heading);
  }

  private load(note: Pick<NoteSummary, 'id'> & Partial<NoteSummary>, reveal: boolean, heading: string | null): void {
    const seq = ++this.selectSeq;
    this.requestedId = note.id;
    if (reveal && note.path) this.tree.reveal(note.path);
    this.syncUrl(note.id);
    this.api
      .get(note.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: detail => {
          // Ignore responses that arrive after a newer selection.
          if (seq !== this.selectSeq) return;
          if (reveal && !note.path) this.tree.reveal(detail.path);
          this.heading.set(heading);
          // New object even for the same note so the reader re-renders and scrolls to the heading.
          this.selected.set({ ...detail });
          // the reader scrolls on its own now: start a newly opened note at the top
          if (!heading) this.readerScroll()?.nativeElement.scrollTo({ top: 0 });
        },
        error: () => {
          if (seq !== this.selectSeq) return;
          this.requestedId = null;
          this.error.set(this.i18n.t('notes.loadNoteError'));
        }
      });
  }

  // --- editing -------------------------------------------------------------------------------

  /** Asks before throwing away unsaved edits; true when it is fine to continue. */
  confirmDiscard(): boolean {
    if (!this.dirty()) return true;
    return this.isBrowser && window.confirm(this.i18n.t('notes.discardConfirm'));
  }

  /** Route guard hook (see {@link notesCanDeactivate}). */
  canLeave(): boolean {
    return this.confirmDiscard();
  }

  startEdit(): void {
    const sel = this.selected();
    if (!sel || !this.canWrite() || this.editing()) return;
    this.draft.set(normalizeEol(sel.body));
    this.editing.set(true);
    setTimeout(() => this.editor()?.focus());
  }

  cancelEdit(): void {
    if (this.saving() || !this.confirmDiscard()) return;
    this.exitEdit();
  }

  save(): void {
    const sel = this.selected();
    if (!sel || !this.editing() || this.saving() || this.conflict()) return;
    if (!this.dirty()) return;
    this.saving.set(true);
    this.error.set(null);
    this.upload(sel, sel.dropboxRev, () => this.saving.set(false));
  }

  /** Conflict dialog choice. */
  resolveConflict(choice: ConflictChoice): void {
    const c = this.conflict();
    const sel = this.selected();
    if (!c || !sel || this.conflictBusy()) return;
    switch (choice) {
      case 'cancel':
        this.conflict.set(null);
        return;
      case 'takeRemote':
        this.conflict.set(null);
        this.selected.set({ ...sel, body: c.remoteBody, dropboxRev: c.remoteRev });
        this.exitEdit();
        return;
      case 'overwrite':
        this.conflictBusy.set(true);
        this.upload(sel, c.remoteRev, () => this.conflictBusy.set(false));
        return;
      case 'saveCopy':
        this.saveCopy(sel);
        return;
    }
  }

  /** PUT the draft with `baseRev`; on 409 (re)opens the conflict dialog. */
  private upload(sel: NoteDetail, baseRev: string | null, done: () => void): void {
    this.api
      .update(sel.id, bodyForSave(this.draft(), sel.body), baseRev)
      .pipe(
        finalize(done),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: detail => {
          this.conflict.set(null);
          this.applySaved(detail);
          this.exitEdit();
          this.showNotice(this.i18n.t('notes.saved'));
        },
        error: err => {
          const conflict = asConflict(err);
          if (conflict) {
            this.conflict.set(conflict);
            return;
          }
          this.conflict.set(null);
          if (err?.status === 403) this.canWrite.set(false);
          this.error.set(err?.error?.message ?? this.i18n.t('notes.saveError'));
        }
      });
  }

  /** Conflict: keep the remote note as is and save the draft as `<name> (Ariseth copy)` next to it. */
  private saveCopy(sel: NoteDetail): void {
    this.conflictBusy.set(true);
    const name = copyName(sel.path);
    this.api
      .create({ folder: noteFolder(sel.path, this.tree.root()), name, body: bodyForSave(this.draft(), sel.body) })
      .pipe(
        finalize(() => this.conflictBusy.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: copy => {
          this.conflict.set(null);
          this.exitEdit();
          this.showCreated(copy, false);
          this.showNotice(this.i18n.t('notes.copySaved', { name: noteBaseName(copy.path) }));
        },
        error: err => this.error.set(err?.error?.message ?? this.i18n.t('notes.createError'))
      });
  }

  private exitEdit(): void {
    this.editing.set(false);
    this.draft.set('');
    this.conflict.set(null);
  }

  /** Puts a saved note into the reader, the tree and the search results. */
  private applySaved(detail: NoteDetail): void {
    this.selectSeq++;
    this.requestedId = detail.id;
    this.selected.set({ ...detail });
    this.tree.upsertNote(detail);
    this.results.update(list => list?.map(n => (n.id === detail.id ? { ...n, title: detail.title, path: detail.path } : n)) ?? null);
  }

  /** Opens a newly created note, refreshes and reveals its folder. */
  private showCreated(detail: NoteDetail, edit: boolean): void {
    this.forgetResolved();
    this.noteCount.update(n => n + 1);
    this.applySaved(detail);
    this.heading.set(null);
    this.syncUrl(detail.id);
    this.tree.refreshFolder(this.tree.folderKey(detail.path));
    this.tree.reveal(detail.path);
    this.readerScroll()?.nativeElement.scrollTo({ top: 0 });
    if (edit) this.startEdit();
  }

  // --- new note ------------------------------------------------------------------------------

  openNewForm(): void {
    if (!this.canWrite()) return;
    this.newName.set('');
    this.newError.set(null);
    this.newOpen.set(true);
    setTimeout(() => this.doc.getElementById('new-note-name')?.focus());
  }

  closeNewForm(): void {
    if (this.creating()) return;
    this.newOpen.set(false);
  }

  createNote(): void {
    if (this.creating() || !this.canWrite()) return;
    const check = checkNoteName(this.newName());
    if (!check.ok) {
      this.newError.set(this.i18n.t(check.reason === 'empty' ? 'notes.nameEmpty' : 'notes.nameInvalid'));
      return;
    }
    if (!this.confirmDiscard()) return;
    this.creating.set(true);
    this.newError.set(null);
    this.api
      .create({ folder: this.newFolder(), name: check.name, body: newNoteBody(check.name) })
      .pipe(
        finalize(() => this.creating.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: detail => {
          this.newOpen.set(false);
          this.exitEdit();
          this.showCreated(detail, true);
        },
        error: err => {
          if (err?.status === 403) this.canWrite.set(false);
          this.newError.set(err?.error?.message ?? this.i18n.t('notes.createError'));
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
    if (this.editing()) return;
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
    if (this.clearing() || !this.confirmDiscard()) return;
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
          this.exitEdit();
          this.requestedId = null;
          this.syncUrl(null);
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

  /** `/notes?note=<id>` opens a note, `/notes?path=<path>` resolves a vault path first; both reveal it. */
  private setupDeepLinks(): void {
    this.route.queryParamMap
      .pipe(
        map(params => parseDeepLink(params)),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(link => this.openDeepLink(link));
  }

  private openDeepLink(link: DeepLink): void {
    if (!link) return;
    if (link.kind === 'note') {
      if (link.id !== this.requestedId) this.select({ id: link.id }, true);
      return;
    }
    this.findByPath(link.path)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(note => {
        if (note) this.select(note, true);
        else this.showNotice(this.i18n.t('notes.notFound', { target: link.path }));
      });
  }

  /** Resolve endpoint first (matches path suffixes), then an exact path match among search hits. */
  private findByPath(path: string): Observable<NoteSummary | null> {
    return this.resolveTarget(path).pipe(
      switchMap(hit => {
        if (hit && samePath(hit.path, path)) return of(hit);
        return this.api.search(noteBaseName(path), 100).pipe(
          map(list => list.find(n => samePath(n.path, path)) ?? hit),
          catchError(() => of(hit))
        );
      })
    );
  }

  /** Keeps `?note=<id>` in the address bar in step with the open note (shareable, survives reload). */
  private syncUrl(id: number | null): void {
    const current = this.route.snapshot.queryParamMap;
    if (current.get('note') === (id === null ? null : String(id)) && !current.has('path')) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { note: id, path: null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  /** Browser tab close / reload with unsaved edits: let the browser ask. */
  private setupBeforeUnload(): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!this.dirty()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    win.addEventListener('beforeunload', onBeforeUnload);
    this.destroyRef.onDestroy(() => win.removeEventListener('beforeunload', onBeforeUnload));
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
          this.canWrite.set(s.canWrite === true);
          this.statusLoaded.set(true);
        },
        error: () => {
          this.connected.set(false);
          this.configured.set(false);
          this.canWrite.set(false);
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

/**
 * Asks before leaving the Notes page with unsaved edits. Wire it on the route:
 * `{ path: 'notes', component: NotesComponent, canDeactivate: [notesCanDeactivate] }`.
 */
export const notesCanDeactivate: CanDeactivateFn<NotesComponent> = component => component.canLeave();
