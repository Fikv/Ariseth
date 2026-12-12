import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { categoryGlyph, glyphInk } from './category-glyph';

/** Solid colour square with a 1–2 letter glyph: <app-category-mark [category]="c" [size]="16" />. */
@Component({
  selector: 'app-category-mark',
  standalone: true,
  template: `<span class="m" [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="fontSize()"
    [style.background]="category()?.color" [style.color]="ink()" aria-hidden="true">{{ glyph() }}</span>`,
  styles: `
    :host { display: inline-flex; flex: none; }
    .m {
      display: grid; place-items: center; border-radius: 3px;
      font-family: var(--font-mono); font-weight: 600; letter-spacing: -0.3px; line-height: 1;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CategoryMarkComponent {
  readonly category = input<{ name: string; color: string; icon?: string | null } | null | undefined>(null);
  readonly size = input(16);
  readonly glyph = computed(() => categoryGlyph(this.category()));
  readonly ink = computed(() => glyphInk(this.category()?.color));
  readonly fontSize = computed(() => Math.round(this.size() * (this.glyph().length > 1 ? 0.56 : 0.62) * 10) / 10);
}
