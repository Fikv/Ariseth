import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CategoryMarkComponent } from './category-mark.component';

export interface CategoryLike {
  name: string;
  color: string;
  icon: string;
}

/** Coloured category pill: <app-category-chip [category]="c" />. Renders nothing for null. */
@Component({
  selector: 'app-category-chip',
  standalone: true,
  imports: [CategoryMarkComponent],
  template: `
    @if (category(); as c) {
      <span class="chip" [class.chip--compact]="compact()" [attr.title]="c.name">
        <app-category-mark [category]="c" [size]="compact() ? 18 : 16" />
        @if (!compact()) { <span class="chip__name">{{ c.name }}</span> }
      </span>
    }
  `,
  styles: `
    :host { display: inline-flex; min-width: 0; }
    .chip {
      display: inline-flex; align-items: center; gap: 7px; height: 24px; padding: 0 9px 0 3px; min-width: 0;
      border-radius: 6px; font-size: 12px; font-weight: 500; white-space: nowrap;
      color: var(--text); background: var(--raised); border: 1px solid var(--line-2);
    }
    .chip--compact { padding: 0; border: 0; background: none; height: auto; }
    .chip__name { overflow: hidden; text-overflow: ellipsis; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CategoryChipComponent {
  readonly category = input<CategoryLike | null | undefined>(null);
  readonly compact = input(false);
}
