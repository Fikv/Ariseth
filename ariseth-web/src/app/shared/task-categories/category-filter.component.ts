import { ChangeDetectionStrategy, Component, inject, input, model } from '@angular/core';
import { TPipe } from '../../core/i18n/t.pipe';
import { CategoryMarkComponent } from './category-mark.component';
import { CategoryFilter } from './task-category.model';
import { TaskCategoriesService } from './task-categories.service';

/**
 * Filter chips: all / each category / uncategorised.
 * counts: optional map keyed by 'all', 'none' or category id.
 */
@Component({
  selector: 'app-category-filter',
  standalone: true,
  imports: [CategoryMarkComponent, TPipe],
  template: `
    <div class="bar" [class.bar--stack]="stacked()" role="radiogroup" [attr.aria-label]="'cat.filter' | t">
      <button type="button" class="f" role="radio" [attr.aria-checked]="value() === 'all'" [class.is-on]="value() === 'all'" (click)="value.set('all')">
        <span>{{ 'cat.all' | t }}</span>@if (counts(); as n) { <small>{{ n['all'] ?? 0 }}</small> }
      </button>
      @for (c of svc.categories(); track c.id) {
        <button type="button" class="f" role="radio" [attr.aria-checked]="value() === c.id"
          [class.is-on]="value() === c.id" (click)="value.set(c.id)">
          <app-category-mark [category]="c" [size]="16" />
          <span>{{ c.name }}</span>@if (counts(); as n) { <small>{{ n[c.id] ?? 0 }}</small> }
        </button>
      }
      <button type="button" class="f" role="radio" [attr.aria-checked]="value() === 'none'" [class.is-on]="value() === 'none'" (click)="value.set('none')">
        <span>{{ 'cat.none' | t }}</span>@if (counts(); as n) { <small>{{ n['none'] ?? 0 }}</small> }
      </button>
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .bar { display: flex; flex-wrap: wrap; gap: 6px; }
    .bar--stack { flex-direction: column; align-items: stretch; }
    .f {
      display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 11px; border-radius: 8px;
      border: 1px solid var(--line-2); background: transparent; color: var(--sub); font: inherit; font-size: 12.5px;
      cursor: pointer; white-space: nowrap; transition: background-color 150ms ease, border-color 150ms ease;
    }
    .bar--stack .f { border-radius: 10px; }
    .f:hover { background: var(--hover); color: var(--text); }
    .f:has(app-category-mark) { padding-left: 6px; }
    .f small { margin-left: auto; padding-left: 4px; font-family: var(--font-mono); font-size: 10.5px; color: var(--muted); }
    .f.is-on { color: var(--text); border-color: var(--sub); background: var(--raised); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CategoryFilterComponent {
  readonly svc = inject(TaskCategoriesService);
  readonly value = model<CategoryFilter>('all');
  readonly counts = input<Record<string, number | undefined> | null>(null);
  readonly stacked = input(false);

  constructor() {
    this.svc.ensureLoaded();
  }

}
