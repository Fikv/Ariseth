import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

/** Minimal shell toasts (used by module SDK toasts). Each toast disappears after a few seconds. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  private readonly state = signal<Toast[]>([]);
  readonly toasts = this.state.asReadonly();

  show(message: string, kind: ToastKind = 'info', durationMs = 4000): void {
    const id = ++this.seq;
    this.state.update(list => [...list.slice(-3), { id, message, kind }]);
    if (typeof setTimeout === 'function' && durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }

  dismiss(id: number): void {
    this.state.update(list => list.filter(t => t.id !== id));
  }
}
