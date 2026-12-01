import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { LucideChevronRight, LucideFileText, LucideFolder, LucideFolderOpen } from '@lucide/angular';
import type { NoteSummary } from '../note.service';
import { NoteTreeStore } from './note-tree.store';

/**
 * Lazily loaded vault tree: folders first, then notes; per-folder note counts from the API.
 * State lives in {@link NoteTreeStore}, provided by the Notes page.
 */
@Component({
  selector: 'app-note-tree',
  standalone: true,
  imports: [LucideChevronRight, LucideFileText, LucideFolder, LucideFolderOpen],
  templateUrl: './note-tree.component.html',
  styleUrl: './note-tree.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteTreeComponent {
  readonly store = inject(NoteTreeStore);

  readonly selectedId = input<number | null>(null);
  readonly pick = output<NoteSummary>();

  toggle(path: string): void {
    this.store.toggle(path);
  }
}
