import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import {
  LucideCloud,
  LucideFileText,
  LucideFolderOpen,
  LucideRefreshCw
} from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { NoteDetail, NoteService, NoteSummary } from './note.service';

@Component({
  selector: 'app-notes',
  standalone: true,
  imports: [PageHeaderComponent, RouterLink, LucideFileText, LucideRefreshCw, LucideCloud, LucideFolderOpen, TPipe],
  templateUrl: './notes.component.html',
  styleUrl: './notes.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotesComponent {
  private readonly api = inject(NoteService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly notes = signal<NoteSummary[]>([]);
  readonly selected = signal<NoteDetail | null>(null);
  readonly query = signal('');
  readonly loading = signal(true);
  readonly syncing = signal(false);
  readonly connecting = signal(false);
  readonly error = signal<string | null>(null);
  readonly connected = signal(false);
  readonly configured = signal(false);
  readonly noteCount = signal(0);

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.notes();
    if (!q) return list;
    return list.filter(n => n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q));
  });

  constructor() {
    if (this.isBrowser) {
      this.reload();
    }
  }

  select(note: NoteSummary): void {
    this.api
      .get(note.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: detail => this.selected.set(detail),
        error: () => this.error.set('Could not load note')
      });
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
          this.reload();
        },
        error: err => {
          this.syncing.set(false);
          this.error.set(err?.error?.message ?? 'Sync failed — connect Dropbox in Settings');
        }
      });
  }

  private reload(): void {
    this.loading.set(true);
    this.api
      .dropboxStatus()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: s => {
          this.connected.set(s.connected);
          this.configured.set(s.configured);
          this.noteCount.set(s.noteCount);
        },
        error: () => {
          this.connected.set(false);
          this.configured.set(false);
        }
      });

    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: list => {
          this.notes.set(list);
          this.loading.set(false);
          const sel = this.selected();
          if (sel) {
            const still = list.find(n => n.id === sel.id);
            if (still) this.select(still);
            else this.selected.set(null);
          } else if (list.length) {
            this.select(list[0]);
          }
        },
        error: () => {
          this.notes.set([]);
          this.loading.set(false);
          this.error.set('Could not load notes');
        }
      });
  }
}
