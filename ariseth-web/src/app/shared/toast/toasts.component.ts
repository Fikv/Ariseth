import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-toasts',
  standalone: true,
  template: `
    @if (toasts.toasts().length) {
      <div class="toasts" role="status" aria-live="polite">
        @for (t of toasts.toasts(); track t.id) {
          <button type="button" class="toast" [class.toast--error]="t.kind === 'error'" (click)="toasts.dismiss(t.id)">
            <i class="toast__mark" [class.toast__mark--success]="t.kind === 'success'" [class.toast__mark--error]="t.kind === 'error'" aria-hidden="true"></i>
            <span>{{ t.message }}</span>
          </button>
        }
      </div>
    }
  `,
  styles: [
    `
      .toasts {
        position: fixed;
        right: 24px;
        bottom: 24px;
        z-index: 60;
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-width: min(360px, calc(100vw - 48px));
      }
      .toast {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 14px;
        background: var(--card);
        color: var(--text);
        border: 1px solid var(--line-2);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-raised);
        font-size: 13px;
        text-align: left;
        cursor: pointer;
      }
      .toast__mark {
        width: 8px;
        height: 8px;
        flex: none;
        border-radius: 2px;
        background: var(--muted);
      }
      .toast__mark--success { background: var(--accent); }
      .toast__mark--error { background: var(--text); }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ToastsComponent {
  readonly toasts = inject(ToastService);
}
