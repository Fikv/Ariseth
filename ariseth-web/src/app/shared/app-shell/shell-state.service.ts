import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ShellStateService {
  readonly taskBadge = signal<number | null>(null);
}
