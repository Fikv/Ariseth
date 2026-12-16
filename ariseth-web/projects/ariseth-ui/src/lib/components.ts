import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * Flat opaque card with an even 1px outline, using the host's tokens
 * (fallbacks come from @ariseth/ui/styles/tokens.css for standalone dev).
 */
@Component({
  selector: 'ariseth-card',
  standalone: true,
  template: `<div class="ar-card" [class.ar-card--pad]="padded"><ng-content></ng-content></div>`,
  styles: [
    `
      :host { display: block; }
      .ar-card {
        background: var(--card, #17171a);
        color: var(--text, #f5f5f7);
        border: 1px solid var(--line, #26262b);
        border-radius: var(--radius-card, 20px);
      }
      .ar-card--pad { padding: 20px; }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArisethCardComponent {
  @Input() padded = true;
}

export type ArisethButtonVariant = 'primary' | 'secondary' | 'ghost';

@Component({
  selector: 'ariseth-button',
  standalone: true,
  template: `
    <button
      class="ar-btn"
      [class.ar-btn--primary]="variant === 'primary'"
      [class.ar-btn--secondary]="variant === 'secondary'"
      [class.ar-btn--ghost]="variant === 'ghost'"
      [class.ar-btn--sm]="size === 'sm'"
      [attr.type]="type"
      [disabled]="disabled"
    ><ng-content></ng-content></button>
  `,
  styles: [
    `
      :host { display: inline-block; }
      :host([hidden]) { display: none; }
      .ar-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 40px;
        padding: 0 18px;
        border: 1px solid transparent;
        border-radius: 12px;
        background: transparent;
        color: var(--text, #f5f5f7);
        font: inherit;
        font-size: 14px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
      }
      .ar-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .ar-btn--primary { background: var(--accent, #ffffff); color: var(--accent-ink, #000000); }
      .ar-btn--primary:hover:not(:disabled) { background: var(--accent-strong, #c4c4c4); }
      .ar-btn--secondary {
        background: var(--btn-secondary-bg, #1f1f23);
        border-color: var(--line-2, #323238);
      }
      .ar-btn--secondary:hover:not(:disabled) { background: var(--control-hover-bg, #26262b); }
      .ar-btn--ghost { color: var(--sub, #a1a1a8); }
      .ar-btn--ghost:hover:not(:disabled) { color: var(--text, #f5f5f7); background: var(--raised, #1d1d21); }
      .ar-btn--sm { height: 32px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArisethButtonComponent {
  @Input() type: 'button' | 'submit' | 'reset' = 'button';
  @Input() variant: ArisethButtonVariant = 'secondary';
  @Input() size: 'md' | 'sm' = 'md';
  @Input() disabled = false;
}

/** Label + value pair (mono label above a large value). */
@Component({
  selector: 'ariseth-stat',
  standalone: true,
  template: `
    <span class="ar-stat__label">{{ label }}</span>
    <span class="ar-stat__value">{{ value ?? '—' }}</span>
    @if (hint) {
      <span class="ar-stat__hint">{{ hint }}</span>
    }
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: 4px; }
      .ar-stat__label {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 10.5px;
        font-weight: 500;
        letter-spacing: 1.2px;
        text-transform: uppercase;
        color: var(--muted, #6b6b73);
      }
      .ar-stat__value {
        font-size: 24px;
        font-weight: 500;
        letter-spacing: -0.4px;
        line-height: 1.2;
        color: var(--text, #f5f5f7);
      }
      .ar-stat__hint { font-size: 12px; color: var(--sub, #a1a1a8); }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArisethStatComponent {
  @Input() label = '';
  @Input() value: string | number | null | undefined = null;
  @Input() hint: string | null = null;
}

/** Category mark: a small solid colour swatch with an optional label (no stripes, no tints). */
@Component({
  selector: 'ariseth-category-mark',
  standalone: true,
  template: `
    <i class="ar-mark__swatch" [style.background]="color" aria-hidden="true"></i>
    @if (label) {
      <span class="ar-mark__label">{{ label }}</span>
    }
  `,
  styles: [
    `
      :host { display: inline-flex; align-items: center; gap: 8px; }
      .ar-mark__swatch {
        width: 10px;
        height: 10px;
        border-radius: 3px;
        border: 1px solid var(--line-2, #323238);
        flex: none;
      }
      .ar-mark__label { font-size: 13px; color: var(--sub, #a1a1a8); }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ArisethCategoryMarkComponent {
  @Input() color = 'var(--muted, #6b6b73)';
  @Input() label: string | null = null;
}
