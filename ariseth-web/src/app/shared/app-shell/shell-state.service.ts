import { Injectable, signal } from '@angular/core';

/** Small shared state for the app shell chrome (sidebar badges, etc.). */
@Injectable({ providedIn: 'root' })
export class ShellStateService {
  /** Count shown as accent badge on the sidebar "Tasks" item; null hides it. */
  readonly taskBadge = signal<number | null>(null);
}
