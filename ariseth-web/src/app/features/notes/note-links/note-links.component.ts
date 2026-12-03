import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideCalendar, LucideChevronDown, LucideChevronRight, LucideLink2, LucideSquareCheck } from '@lucide/angular';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { TPipe } from '../../../core/i18n/t.pipe';
import { NoteLinks, NoteService } from '../note.service';

type LinksState = { state: 'loading' } | { state: 'error' } | { state: 'ready'; links: NoteLinks };

/** Collapsible "Linked to" block: tasks and planner days this note is attached to. */
@Component({
  selector: 'app-note-links',
  standalone: true,
  imports: [RouterLink, TPipe, LucideLink2, LucideChevronDown, LucideChevronRight, LucideSquareCheck, LucideCalendar],
  templateUrl: './note-links.component.html',
  styleUrl: './note-links.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteLinksComponent {
  private readonly api = inject(NoteService);

  readonly noteId = input.required<number>();
  readonly open = signal(true);

  readonly data = toSignal(
    toObservable(this.noteId).pipe(
      switchMap(id =>
        this.api.links(id).pipe(
          map((links): LinksState => ({ state: 'ready', links: { tasks: links?.tasks ?? [], days: links?.days ?? [] } })),
          catchError(() => of<LinksState>({ state: 'error' })),
          startWith<LinksState>({ state: 'loading' })
        )
      )
    ),
    { initialValue: { state: 'loading' } as LinksState }
  );

  readonly links = computed(() => {
    const d = this.data();
    return d.state === 'ready' ? d.links : null;
  });
  readonly count = computed(() => {
    const l = this.links();
    return l ? l.tasks.length + l.days.length : 0;
  });
}
