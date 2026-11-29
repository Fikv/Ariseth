import { Injectable, signal } from '@angular/core';

/**
 * Open/close state of the Quick Dial overlay (<app-quick-dial>, mounted once in AppShell).
 * Inject anywhere (e.g. the sidebar) and call open() / toggle().
 */
@Injectable({ providedIn: 'root' })
export class QuickDialService {
  private readonly openState = signal(false);
  readonly isOpen = this.openState.asReadonly();

  open(): void {
    this.openState.set(true);
  }

  close(): void {
    this.openState.set(false);
  }

  toggle(): void {
    this.openState.update(v => !v);
  }
}
