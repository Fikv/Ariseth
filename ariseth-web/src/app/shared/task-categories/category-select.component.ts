import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  computed,
  forwardRef,
  inject,
  signal
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { LucideCheck, LucideChevronDown, LucideDynamicIcon } from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { categoryIcon } from './category-icons';
import { TaskCategoriesService } from './task-categories.service';

/** Category picker (value: category id or null). Works with ngModel and reactive forms. */
@Component({
  selector: 'app-category-select',
  standalone: true,
  imports: [LucideDynamicIcon, LucideCheck, LucideChevronDown, TPipe],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CategorySelectComponent), multi: true }],
  template: `
    <button type="button" class="input sel" [disabled]="disabled()" [attr.aria-expanded]="open()"
      aria-haspopup="listbox" (click)="toggle()" (keydown.escape)="open.set(false)">
      @if (current(); as c) {
        <span class="sel__sw" [style.--cat]="c.color"><svg [lucideIcon]="icon(c.icon)" size="13" strokeWidth="2"></svg></span>
        <span class="sel__txt">{{ c.name }}</span>
      } @else {
        <span class="sel__sw sel__sw--none"></span>
        <span class="sel__txt sel__txt--muted">{{ 'cat.none' | t }}</span>
      }
      <svg lucideChevronDown size="15" strokeWidth="1.8" class="sel__chev"></svg>
    </button>
    @if (open()) {
      <div class="menu card" role="listbox" (keydown.escape)="open.set(false)">
        <button type="button" role="option" class="menu__opt" [attr.aria-selected]="value() === null" (click)="pick(null)">
          <span class="sel__sw sel__sw--none"></span><span class="sel__txt">{{ 'cat.none' | t }}</span>
          @if (value() === null) { <svg lucideCheck size="14" strokeWidth="2.2"></svg> }
        </button>
        @for (c of categories(); track c.id) {
          <button type="button" role="option" class="menu__opt" [attr.aria-selected]="value() === c.id" (click)="pick(c.id)">
            <span class="sel__sw" [style.--cat]="c.color"><svg [lucideIcon]="icon(c.icon)" size="13" strokeWidth="2"></svg></span>
            <span class="sel__txt">{{ c.name }}</span>
            @if (value() === c.id) { <svg lucideCheck size="14" strokeWidth="2.2"></svg> }
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host { position: relative; display: block; min-width: 0; }
    .sel { display: flex; align-items: center; gap: 9px; text-align: left; cursor: pointer; font: inherit; font-size: 14px; }
    .sel:disabled { opacity: .5; cursor: default; }
    .sel__sw {
      flex: none; width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center;
      color: var(--cat); background: color-mix(in srgb, var(--cat) 18%, transparent);
    }
    .sel__sw--none { border: 1px dashed var(--line-2); background: transparent; }
    .sel__txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sel__txt--muted { color: var(--muted); }
    .sel__chev { flex: none; color: var(--muted); }
    .menu {
      position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 6px); max-height: 280px; overflow-y: auto;
      display: flex; flex-direction: column; gap: 2px; padding: 6px;
    }
    .menu__opt {
      display: flex; align-items: center; gap: 9px; height: 36px; padding: 0 10px; border: 0; border-radius: 9px;
      background: transparent; color: var(--text); font: inherit; font-size: 14px; text-align: left; cursor: pointer;
    }
    .menu__opt:hover, .menu__opt:focus-visible { background: var(--hover); outline: none; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CategorySelectComponent implements ControlValueAccessor {
  private readonly svc = inject(TaskCategoriesService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categories = this.svc.categories;
  readonly value = signal<number | null>(null);
  readonly open = signal(false);
  readonly disabled = signal(false);
  readonly current = computed(() => this.svc.get(this.value()));

  private onChange: (v: number | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    this.svc.ensureLoaded();
  }

  icon(name: string) {
    return categoryIcon(name);
  }

  toggle(): void {
    this.open.update(o => !o);
    this.onTouched();
  }

  pick(id: number | null): void {
    this.value.set(id);
    this.onChange(id);
    this.open.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(ev: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(ev.target as Node)) this.open.set(false);
  }

  writeValue(v: number | null | undefined): void {
    this.value.set(v ?? null);
    this.cdr.markForCheck();
  }

  registerOnChange(fn: (v: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }
}
