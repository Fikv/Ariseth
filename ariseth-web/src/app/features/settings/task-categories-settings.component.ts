import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import {
  LucideArrowDown,
  LucideArrowUp,
  LucidePalette,
  LucidePlus,
  LucideTrash2
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { categoryGlyph, glyphToStore } from '../../shared/task-categories/category-glyph';
import { CategoryMarkComponent } from '../../shared/task-categories/category-mark.component';
import { CATEGORY_PALETTE, TaskCategory } from '../../shared/task-categories/task-category.model';
import { TaskCategoriesService } from '../../shared/task-categories/task-categories.service';

/** Settings card "Kategorie zadań": add, rename, colour, glyph, reorder, delete. */
@Component({
  selector: 'app-task-categories-settings',
  standalone: true,
  imports: [CategoryMarkComponent, LucideArrowDown, LucideArrowUp, LucidePalette, LucidePlus, LucideTrash2, TPipe],
  template: `
    <section class="card card--pad tc" id="categories" aria-labelledby="tc-title">
      <div>
        <h2 id="tc-title" class="title-md">{{ 'settings.cat.title' | t }}</h2>
        <p class="text-muted">{{ 'settings.cat.sub' | t }}</p>
      </div>

      <ul class="tc__list">
        @for (c of svc.categories(); track c.id; let first = $first; let last = $last) {
          <li class="tc__row inset" [style.--cat]="c.color">
            <div class="tc__main">
              <button type="button" class="tc__sw" [attr.aria-label]="'settings.cat.style' | t" [attr.aria-expanded]="openId() === c.id"
                (click)="toggleStyle(c.id)">
                <app-category-mark [category]="c" [size]="28" />
              </button>
              @if (renamingId() === c.id) {
                <input #nameInput class="input tc__name-input" [value]="c.name" maxlength="40" [attr.aria-label]="'settings.cat.name' | t"
                  (keydown.enter)="rename(c, nameInput.value)" (keydown.escape)="renamingId.set(null)" (blur)="rename(c, nameInput.value)" />
              } @else {
                <button type="button" class="tc__name" [attr.title]="'settings.cat.rename' | t" (click)="renamingId.set(c.id)">{{ c.name }}</button>
              }
              <span class="tc__count mono">{{ 'settings.cat.count' | t: { n: c.taskCount } }}</span>
              <span class="tc__actions">
                <button type="button" class="tc__btn" [disabled]="first" [attr.aria-label]="'settings.cat.up' | t" (click)="move(c, -1)"><svg lucideArrowUp size="14" strokeWidth="2"></svg></button>
                <button type="button" class="tc__btn" [disabled]="last" [attr.aria-label]="'settings.cat.down' | t" (click)="move(c, 1)"><svg lucideArrowDown size="14" strokeWidth="2"></svg></button>
                <button type="button" class="tc__btn" [attr.aria-label]="'settings.cat.style' | t" (click)="toggleStyle(c.id)"><svg lucidePalette size="14" strokeWidth="1.8"></svg></button>
                <button type="button" class="tc__btn tc__btn--danger" [attr.aria-label]="'common.delete' | t" (click)="confirmId.set(c.id)"><svg lucideTrash2 size="14" strokeWidth="1.8"></svg></button>
              </span>
            </div>

            @if (confirmId() === c.id) {
              <div class="tc__confirm" role="alertdialog">
                <span>{{ 'settings.cat.confirm' | t: { name: c.name, n: c.taskCount } }}</span>
                <button type="button" class="btn btn--ghost btn--sm" (click)="confirmId.set(null)">{{ 'common.cancel' | t }}</button>
                <button type="button" class="btn btn--primary btn--sm" (click)="remove(c)">{{ 'common.delete' | t }}</button>
              </div>
            }

            @if (openId() === c.id) {
              <div class="tc__style">
                <div class="tc__palette" role="radiogroup" [attr.aria-label]="'settings.cat.color' | t">
                  @for (col of palette; track col) {
                    <button type="button" class="tc__color" role="radio" [style.background]="col" [attr.aria-checked]="sameColor(c.color, col)"
                      [class.is-on]="sameColor(c.color, col)" [attr.aria-label]="col" (click)="save(c, { color: col })"></button>
                  }
                  <label class="tc__custom" [attr.title]="'settings.cat.custom' | t">
                    <input type="color" [value]="c.color" (change)="save(c, { color: colorValue($event) })" [attr.aria-label]="'settings.cat.custom' | t" />
                  </label>
                </div>
                <label class="tc__glyph">
                  <span class="setting__label">{{ 'settings.cat.icon' | t }}</span>
                  <input #glyphInput class="input tc__glyph-input mono" maxlength="2" [value]="glyphValue(c)" [placeholder]="glyphOf({ name: c.name, icon: '' })"
                    [attr.aria-label]="'settings.cat.icon' | t"
                    (keydown.enter)="saveGlyph(c, glyphInput.value)" (blur)="saveGlyph(c, glyphInput.value)" />
                  <small class="text-muted">{{ 'settings.cat.iconHint' | t }}</small>
                </label>
              </div>
            }
          </li>
        } @empty {
          <li class="text-muted">{{ 'settings.cat.empty' | t }}</li>
        }
      </ul>

      <form class="tc__add" (submit)="add(newName.value); newName.value = ''; $event.preventDefault()">
        <input #newName class="input" maxlength="40" [placeholder]="'settings.cat.newPlaceholder' | t" [attr.aria-label]="'settings.cat.name' | t" />
        <button type="submit" class="btn btn--secondary"><svg lucidePlus size="16" strokeWidth="2"></svg><span>{{ 'settings.cat.add' | t }}</span></button>
      </form>
      @if (error()) { <p class="tc__err" role="alert">{{ error() }}</p> }
    </section>
  `,
  styles: `
    :host { display: block; }
    .tc { display: flex; flex-direction: column; gap: 16px; }
    .tc p { margin: 4px 0 0; }
    .tc__list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .tc__row { display: flex; flex-direction: column; gap: 10px; padding: 8px 10px; border-radius: 12px; }
    .tc__main { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .tc__sw {
      flex: none; display: grid; place-items: center; padding: 0; border: 0; border-radius: 3px; cursor: pointer; background: none;
    }
    .tc__sw:focus-visible { outline: 1px solid var(--accent); outline-offset: 2px; }
    .tc__name {
      flex: 1; min-width: 0; padding: 4px 0; border: 0; background: none; color: var(--text); font: inherit; font-size: 14px;
      text-align: left; cursor: text; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .tc__name-input { flex: 1; min-width: 0; height: 34px; font: inherit; font-size: 14px; }
    .tc__count { flex: none; font-size: 11px; color: var(--muted); }
    .tc__actions { display: flex; gap: 2px; }
    .tc__btn {
      width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 8px;
      background: transparent; color: var(--sub); cursor: pointer;
    }
    .tc__btn:hover:not(:disabled) { background: var(--hover); color: var(--text); }
    .tc__btn:disabled { opacity: .3; cursor: default; }
    .tc__btn--danger:hover:not(:disabled) { color: #ef4444; }
    .tc__confirm { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--sub); }
    .tc__confirm span { flex: 1; min-width: 180px; }
    .tc__style { display: flex; flex-direction: column; gap: 10px; padding: 4px 0 4px 42px; }
    .tc__palette { display: flex; flex-wrap: wrap; gap: 6px; }
    .tc__color { width: 24px; height: 24px; border: 2px solid transparent; border-radius: 50%; cursor: pointer; }
    .tc__color.is-on { border-color: var(--text); }
    .tc__custom { position: relative; width: 24px; height: 24px; border-radius: 50%; overflow: hidden; border: 1px dashed var(--line-2); cursor: pointer; }
    .tc__custom input { position: absolute; inset: -6px; width: 36px; height: 36px; border: 0; padding: 0; cursor: pointer; opacity: .9; }
    .tc__glyph { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .tc__glyph-input { width: 56px; text-align: center; text-transform: uppercase; font-size: 14px; }
    .tc__add { display: flex; gap: 10px; }
    .tc__add .input { flex: 1; min-width: 0; font: inherit; font-size: 14px; }
    .tc__add .btn { gap: 6px; flex: none; }
    .tc__err { margin: 0; font-size: 13px; color: #ef4444; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskCategoriesSettingsComponent {
  readonly svc = inject(TaskCategoriesService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  readonly palette = CATEGORY_PALETTE;
  readonly openId = signal<number | null>(null);
  readonly renamingId = signal<number | null>(null);
  readonly confirmId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  constructor() {
    // fresh task counts every time settings open
    this.svc.refresh();
  }

  glyphOf(c: { name: string; icon: string }): string {
    return categoryGlyph(c);
  }

  /** current custom glyph (1–2 chars) or empty when it's derived from the name / a legacy icon name */
  glyphValue(c: TaskCategory): string {
    const v = (c.icon ?? '').trim();
    return v.length <= 2 ? categoryGlyph(c).slice(0, v.length) : '';
  }

  saveGlyph(c: TaskCategory, raw: string): void {
    const next = glyphToStore(raw);
    const current = (c.icon ?? '').length <= 2 ? (c.icon ?? '') : '';
    if (next !== current) this.save(c, { icon: next });
  }

  sameColor(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
  }

  colorValue(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  toggleStyle(id: number): void {
    this.openId.update(cur => (cur === id ? null : id));
  }

  add(raw: string): void {
    const name = raw.trim();
    if (!name) return;
    const used = new Set(this.svc.categories().map(c => c.color.toLowerCase()));
    const color = this.palette.find(c => !used.has(c.toLowerCase())) ?? this.palette[0];
    this.svc.create({ name, color, icon: '' }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: created => {
        this.error.set(null);
        this.openId.set(created.id);
      },
      error: err => this.fail(err)
    });
  }

  rename(c: TaskCategory, raw: string): void {
    if (this.renamingId() !== c.id) return;
    this.renamingId.set(null);
    const name = raw.trim();
    if (!name || name === c.name) return;
    this.save(c, { name });
  }

  save(c: TaskCategory, patch: Partial<Pick<TaskCategory, 'name' | 'color' | 'icon'>>): void {
    const body = { name: c.name, color: c.color, icon: c.icon, sortOrder: c.sortOrder, ...patch };
    this.svc.patchLocal(c.id, patch);
    this.svc.update(c.id, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.error.set(null),
      error: err => {
        this.svc.patchLocal(c.id, { name: c.name, color: c.color, icon: c.icon });
        this.fail(err);
      }
    });
  }

  /** Swap with neighbour; sortOrder is normalised to the list index first (seeded rows may share values). */
  move(c: TaskCategory, dir: -1 | 1): void {
    const list = [...this.svc.categories()];
    const index = list.findIndex(x => x.id === c.id);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    const changed = list
      .map((cat, i) => ({ cat, sortOrder: i }))
      .filter(({ cat, sortOrder }) => cat.sortOrder !== sortOrder);
    const previous = new Map(changed.map(({ cat }) => [cat.id, cat.sortOrder]));
    for (const { cat, sortOrder } of changed) this.svc.patchLocal(cat.id, { sortOrder });
    if (!changed.length) return;
    forkJoin(
      changed.map(({ cat, sortOrder }) =>
        this.svc.update(cat.id, { name: cat.name, color: cat.color, icon: cat.icon, sortOrder })
      )
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.error.set(null),
      error: err => {
        for (const [id, sortOrder] of previous) this.svc.patchLocal(id, { sortOrder });
        this.fail(err);
      }
    });
  }

  remove(c: TaskCategory): void {
    this.confirmId.set(null);
    this.svc.remove(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.error.set(null),
      error: err => this.fail(err)
    });
  }

  private fail(err: unknown): void {
    const key = err instanceof HttpErrorResponse && err.status === 409 ? 'settings.cat.duplicate' : 'settings.cat.error';
    this.error.set(this.i18n.t(key));
  }
}
