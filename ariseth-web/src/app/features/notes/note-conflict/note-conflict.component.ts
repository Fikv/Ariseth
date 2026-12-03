import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, input, output, viewChild } from '@angular/core';
import { LucideTriangleAlert } from '@lucide/angular';
import { TPipe } from '../../../core/i18n/t.pipe';
import type { NoteConflict } from '../note.service';

export type ConflictChoice = 'overwrite' | 'takeRemote' | 'saveCopy' | 'cancel';

/** Save conflict: the note changed in Dropbox. Shows both texts and lets the user pick how to resolve. */
@Component({
  selector: 'app-note-conflict',
  standalone: true,
  imports: [TPipe, LucideTriangleAlert],
  templateUrl: './note-conflict.component.html',
  styleUrl: './note-conflict.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteConflictComponent {
  readonly conflict = input.required<NoteConflict>();
  readonly local = input.required<string>();
  readonly copyName = input.required<string>();
  readonly busy = input(false);

  readonly choose = output<ConflictChoice>();

  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog()?.nativeElement.focus());
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !this.busy()) {
      event.stopPropagation();
      this.choose.emit('cancel');
    }
  }
}
