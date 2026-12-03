import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { LucideEye, LucidePencil } from '@lucide/angular';
import { debounceTime } from 'rxjs';
import { TPipe } from '../../../core/i18n/t.pipe';
import { insertIndent } from '../note-edit/note-edit.model';
import { NoteReaderComponent } from '../note-reader/note-reader.component';
import type { NoteDetail } from '../note.service';

const PREVIEW_DEBOUNCE_MS = 250;

/**
 * Plain-textarea Markdown editor with a live preview rendered by the reader component.
 * Wide screens show both panes side by side; narrow screens toggle between them.
 * The parent owns the draft (`value` / `valueChange`) and the save / cancel actions.
 */
@Component({
  selector: 'app-note-editor',
  standalone: true,
  imports: [NoteReaderComponent, TPipe, LucidePencil, LucideEye],
  templateUrl: './note-editor.component.html',
  styleUrl: './note-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteEditorComponent {
  readonly note = input.required<NoteDetail>();
  readonly value = input.required<string>();
  readonly root = input('');
  readonly disabled = input(false);

  readonly valueChange = output<string>();
  /** Ctrl/Cmd+S inside the editor. */
  readonly save = output<void>();

  /** Narrow-screen pane; ignored on wide screens where both are visible. */
  readonly view = signal<'edit' | 'preview'>('edit');

  private readonly area = viewChild<ElementRef<HTMLTextAreaElement>>('area');
  private readonly debounced = toSignal(toObservable(this.value).pipe(debounceTime(PREVIEW_DEBOUNCE_MS)));

  /** The note with the draft body, re-rendered shortly after typing stops. */
  readonly previewNote = computed<NoteDetail>(() => ({ ...this.note(), body: this.debounced() ?? this.value() }));

  focus(): void {
    this.area()?.nativeElement.focus();
  }

  onInput(event: Event): void {
    this.valueChange.emit((event.target as HTMLTextAreaElement).value);
  }

  onKeydown(event: KeyboardEvent): void {
    const el = event.target as HTMLTextAreaElement;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      this.save.emit();
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      // setRangeText keeps the browser's undo stack where supported
      if (typeof el.setRangeText === 'function') {
        el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
      } else {
        const edit = insertIndent(el.value, el.selectionStart, el.selectionEnd);
        el.value = edit.value;
        el.setSelectionRange(edit.selectionStart, edit.selectionEnd);
      }
      this.valueChange.emit(el.value);
    }
  }
}
