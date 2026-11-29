import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { LucideBell, LucideSearch } from '@lucide/angular';

/**
 * Standard page header for pages inside the AppShell.
 *
 *   <app-page-header crumb="Tasks" title="Tasks & projects" (searchChange)="q.set($event)">
 *     <button class="btn btn--primary btn--lg">…</button>   ← projected CTA(s)
 *   </app-page-header>
 *   <div class="page-body">…</div>
 */
@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [LucideSearch, LucideBell],
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PageHeaderComponent {
  /** Last breadcrumb segment: "Ariseth / {crumb}". */
  @Input({ required: true }) crumb = '';
  /** Big page title. */
  @Input({ required: true }) title = '';
  @Input() searchPlaceholder = 'Search';
  /** Show the accent dot on the bell. */
  @Input() hasNotifications = true;

  /** Emits on every keystroke in the search box. */
  @Output() readonly searchChange = new EventEmitter<string>();
  @Output() readonly notificationsClick = new EventEmitter<void>();

  onSearch(event: Event): void {
    this.searchChange.emit((event.target as HTMLInputElement).value);
  }
}
