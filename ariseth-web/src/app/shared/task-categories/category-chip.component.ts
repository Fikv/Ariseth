import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LucideDynamicIcon } from '@lucide/angular';
import { categoryIcon } from './category-icons';

export interface CategoryLike {
  name: string;
  color: string;
  icon: string;
}

/** Coloured category pill: <app-category-chip [category]="c" />. Renders nothing for null. */
@Component({
  selector: 'app-category-chip',
  standalone: true,
  imports: [LucideDynamicIcon],
  template: `
    @if (category(); as c) {
      <span class="chip" [class.chip--compact]="compact()" [style.--cat]="c.color" [attr.title]="c.name">
        <svg [lucideIcon]="icon()" [size]="compact() ? 12 : 13" strokeWidth="2" aria-hidden="true"></svg>
        @if (!compact()) { <span class="chip__name">{{ c.name }}</span> }
      </span>
    }
  `,
  styles: `
    :host { display: inline-flex; min-width: 0; }
    .chip {
      display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 9px 0 7px; min-width: 0;
      border-radius: 999px; font-size: 11.5px; font-weight: 500; white-space: nowrap;
      color: var(--cat); background: color-mix(in srgb, var(--cat) 16%, transparent);
      border: 1px solid color-mix(in srgb, var(--cat) 35%, transparent);
    }
    .chip--compact { width: 22px; padding: 0; justify-content: center; }
    .chip__name { overflow: hidden; text-overflow: ellipsis; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CategoryChipComponent {
  readonly category = input<CategoryLike | null | undefined>(null);
  readonly compact = input(false);
  readonly icon = computed(() => categoryIcon(this.category()?.icon));
}
