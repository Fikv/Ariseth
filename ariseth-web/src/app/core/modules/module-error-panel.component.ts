import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { LucideCircleAlert, LucideRefreshCw } from '@lucide/angular';
import { TPipe } from '../i18n/t.pipe';

/** Inline panel shown in place of a module page or slot whose UI failed to load or initialise. */
@Component({
  selector: 'app-module-error-panel',
  standalone: true,
  imports: [TPipe, LucideCircleAlert, LucideRefreshCw],
  template: `
    <div class="mod-error" role="alert">
      <svg class="mod-error__icon" lucideCircleAlert size="18" strokeWidth="1.8" aria-hidden="true"></svg>
      <div class="mod-error__text">
        <p class="mod-error__title">{{ 'modules.error.title' | t: { name: moduleName } }}</p>
        <p class="mod-error__body">{{ 'modules.error.body' | t }}</p>
        @if (detail) {
          <p class="mod-error__detail mono">{{ detail }}</p>
        }
      </div>
      <button type="button" class="btn btn--secondary btn--sm mod-error__retry" (click)="retry.emit()">
        <svg lucideRefreshCw size="14" strokeWidth="1.8" aria-hidden="true"></svg>
        <span>{{ 'modules.error.retry' | t }}</span>
      </button>
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .mod-error {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 18px;
        background: var(--card);
        color: var(--text);
        border: 1px solid var(--line-2);
        border-radius: var(--radius-md);
      }
      .mod-error__icon { flex: none; margin-top: 1px; color: var(--sub); }
      .mod-error__text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .mod-error__title { font-weight: 500; }
      .mod-error__body { color: var(--sub); font-size: 13px; }
      .mod-error__detail { color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
      .mod-error__retry { flex: none; }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ModuleErrorPanelComponent {
  @Input({ required: true }) moduleName = '';
  @Input() detail: string | null = null;
  @Output() readonly retry = new EventEmitter<void>();
}

export function errorDetail(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'unknown error';
}
