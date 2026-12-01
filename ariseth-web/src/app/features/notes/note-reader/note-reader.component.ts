import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { ThemeService } from '../../../core/theme/theme.service';
import { ObsidianMarkdownService } from '../markdown/obsidian-markdown.service';
import type { NoteDetail } from '../note.service';
import { relativeToRoot } from '../note-tree/note-tree.model';

/** A clicked wikilink to another note; resolved by the page through the API. */
export interface WikiLinkClick {
  /** Link target without `|alias` / `#heading`; may contain `/`. */
  target: string;
  /** Slugified heading id to scroll to after opening, or empty. */
  heading: string;
}

/**
 * Reading view for one note: Obsidian Markdown rendered to sanitised HTML, Mermaid diagrams,
 * clickable wikilinks. Styles are unencapsulated (scoped by the `app-note-reader` selector)
 * because the note body is injected HTML.
 */
@Component({
  selector: 'app-note-reader',
  standalone: true,
  templateUrl: './note-reader.component.html',
  styleUrl: './note-reader.component.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NoteReaderComponent {
  private readonly markdown = inject(ObsidianMarkdownService);
  private readonly theme = inject(ThemeService);

  readonly note = input.required<NoteDetail>();
  /** Dropbox root path, hidden from the header path. */
  readonly root = input('');
  /** Heading id to scroll to once this note is rendered (set when opened via a wikilink). */
  readonly heading = input<string | null>(null);

  /** Emitted when a wikilink to another note is clicked. */
  readonly openLink = output<WikiLinkClick>();

  readonly tags = signal<string[]>([]);
  readonly rendering = signal(true);

  readonly displayPath = computed(() => relativeToRoot(this.note().path, this.root()));

  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private seq = 0;

  constructor() {
    effect(() => {
      const note = this.note();
      const dark = this.theme.isDark();
      void this.update(note, dark);
    }, { allowSignalWrites: true });
  }

  onClick(event: MouseEvent): void {
    const el = this.body().nativeElement;
    const link = (event.target as Element | null)?.closest('a');
    if (!link || !el.contains(link)) return;

    if (link.classList.contains('wikilink')) {
      event.preventDefault();
      if (link.classList.contains('is-unresolved')) return;
      const target = link.dataset['target'] ?? '';
      const heading = link.dataset['heading'] ?? '';
      if (!target) {
        if (heading) this.scrollTo(heading);
        return;
      }
      this.openLink.emit({ target, heading });
      return;
    }

    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#') && href.length > 1) {
      // Footnotes and in-page anchors: scroll instead of navigating the router.
      event.preventDefault();
      this.scrollTo(decodeURIComponent(href.slice(1)));
    }
  }

  private async update(note: NoteDetail, dark: boolean): Promise<void> {
    const seq = ++this.seq;
    this.rendering.set(true);
    try {
      // Always resolves asynchronously, so the view (and #body) exists by now.
      // No note list: wikilinks are rendered with `data-target` and resolved on click.
      const result = await this.markdown.render(note.body ?? '');
      if (seq !== this.seq) return;
      const el = this.body().nativeElement;
      el.classList.remove('md--raw');
      el.innerHTML = result.html;
      this.tags.set(result.tags.length ? result.tags : splitTags(note.tags));
      this.rendering.set(false);

      const heading = untracked(this.heading);
      if (heading) this.scrollTo(heading);
      await this.markdown.renderDiagrams(el, dark);
    } catch (err) {
      if (seq !== this.seq) return;
      const el = this.body().nativeElement;
      // Fall back to the raw text rather than an empty pane.
      el.textContent = note.body ?? '';
      el.classList.add('md--raw');
      this.rendering.set(false);
      console.error('Note render failed', err);
    }
  }

  private scrollTo(id: string): void {
    const target = this.body().nativeElement.querySelector(`[id="${CSS.escape(id)}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function splitTags(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\s]+/)
    .map(t => t.replace(/^#/, '').trim())
    .filter(Boolean);
}
