import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NoteService, NoteSummary } from '../note.service';
import { TreeLevel, TreeRow, ancestorFolders, flattenLevels, sortLevel } from './note-tree.model';

export type RootState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Lazily loaded vault tree. The root level is fetched once; each folder's children are fetched
 * the first time it is expanded and cached. Provide it on the Notes page component.
 */
@Injectable()
export class NoteTreeStore {
  private readonly api = inject(NoteService);
  private readonly destroyRef = inject(DestroyRef);

  /** Dropbox root path returned by the root level, e.g. `/DropsyncFiles`. */
  readonly root = signal('');
  readonly rootState = signal<RootState>('idle');
  /** Loaded levels keyed by full folder path; `''` is the root. */
  readonly levels = signal<ReadonlyMap<string, TreeLevel>>(new Map());
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Folder paths whose children are being fetched. */
  readonly loading = signal<ReadonlySet<string>>(new Set());

  readonly rows = computed<TreeRow[]>(() => flattenLevels(this.levels(), this.expanded(), this.loading()));
  /** Notes in the root (recursive count) = root folders' counts + root notes. */
  readonly total = computed(() => {
    const root = this.levels().get('');
    if (!root) return 0;
    return root.notes.length + root.folders.reduce((sum, f) => sum + f.noteCount, 0);
  });

  /** Bumped on reset so responses from before the reset are dropped. */
  private epoch = 0;
  /** Note path to reveal once the root level (and with it the Dropbox root) is known. */
  private pendingReveal: string | null = null;

  /** (Re)loads the root level, keeping the expand state and re-fetching expanded folders. */
  loadRoot(): void {
    const epoch = this.epoch;
    const keepOpen = [...this.expanded()];
    this.rootState.set('loading');
    this.api
      .tree()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: level => {
          if (epoch !== this.epoch) return;
          this.root.set(level.root ?? '');
          // Drop stale sub-levels; expanded folders are re-fetched below.
          this.levels.set(new Map([['', sortLevel(level)]]));
          this.rootState.set('ready');
          keepOpen.forEach(path => this.load(path));
          const pending = this.pendingReveal;
          this.pendingReveal = null;
          if (pending) this.reveal(pending);
        },
        error: () => {
          if (epoch !== this.epoch) return;
          this.rootState.set('error');
        }
      });
  }

  /** Forgets everything (after notes were cleared) and reloads the root. */
  reset(): void {
    this.epoch++;
    this.pendingReveal = null;
    this.root.set('');
    this.levels.set(new Map());
    this.expanded.set(new Set());
    this.loading.set(new Set());
    this.loadRoot();
  }

  toggle(path: string): void {
    const next = new Set(this.expanded());
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
      this.load(path);
    }
    this.expanded.set(next);
  }

  /** Expands every folder from the root down to the note, loading each missing level. */
  reveal(notePath: string): void {
    // The folder chain is computed from the Dropbox root, so wait for the root level (deep links).
    if (this.rootState() !== 'ready') {
      this.pendingReveal = notePath;
      return;
    }
    const chain = ancestorFolders(notePath, this.root());
    if (!chain.length) return;
    const current = this.expanded();
    if (!chain.every(p => current.has(p))) {
      const next = new Set(current);
      chain.forEach(p => next.add(p));
      this.expanded.set(next);
    }
    // Levels are fetched by full path, so the whole chain can load in parallel.
    chain.forEach(p => this.load(p));
  }

  /** Tree key of the folder holding a note: its full folder path, or `''` for the root level. */
  folderKey(notePath: string): string {
    return ancestorFolders(notePath, this.root()).pop() ?? '';
  }

  /** Re-fetches one folder level (e.g. after a note was created there); `''` reloads the root. */
  refreshFolder(key: string): void {
    if (!key) {
      this.loadRoot();
      return;
    }
    if (this.loading().has(key)) return;
    const next = new Map(this.levels());
    next.delete(key);
    this.levels.set(next);
    if (this.expanded().has(key)) this.load(key);
  }

  /** Replaces (or adds) a note in its loaded folder level, e.g. after a save changed its title. */
  upsertNote(note: NoteSummary): void {
    const key = this.folderKey(note.path);
    const level = this.levels().get(key);
    if (!level) return;
    const summary: NoteSummary = {
      id: note.id,
      path: note.path,
      title: note.title,
      tags: note.tags,
      dropboxModified: note.dropboxModified,
      updatedTimestamp: note.updatedTimestamp
    };
    const exists = level.notes.some(n => n.id === note.id);
    const notes = exists ? level.notes.map(n => (n.id === note.id ? summary : n)) : [...level.notes, summary];
    this.setLevel(key, sortLevel({ folders: level.folders, notes }));
  }

  /** Fetches a folder's children once; concurrent calls for the same folder are deduped. */
  private load(path: string): void {
    if (this.levels().has(path) || this.loading().has(path)) return;
    const epoch = this.epoch;
    this.setLoading(path, true);
    this.api
      .tree(path)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: level => {
          if (epoch !== this.epoch) return;
          this.setLevel(path, sortLevel(level));
          this.setLoading(path, false);
        },
        error: () => {
          if (epoch !== this.epoch) return;
          this.setLoading(path, false);
          // Collapse so the user can retry with another click.
          const next = new Set(this.expanded());
          next.delete(path);
          this.expanded.set(next);
        }
      });
  }

  private setLevel(path: string, level: TreeLevel): void {
    const next = new Map(this.levels());
    next.set(path, level);
    this.levels.set(next);
  }

  private setLoading(path: string, on: boolean): void {
    const next = new Set(this.loading());
    if (on) next.add(path);
    else next.delete(path);
    this.loading.set(next);
  }
}
