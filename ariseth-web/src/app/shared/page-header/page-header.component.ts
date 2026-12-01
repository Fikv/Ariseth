import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { LucideBell, LucideSearch } from '@lucide/angular';

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [LucideSearch, LucideBell],
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PageHeaderComponent {
  @Input({ required: true }) crumb = '';
  @Input({ required: true }) title = '';
  @Input() searchPlaceholder = 'Search';
  @Input() hasNotifications = true;

  @Output() readonly searchChange = new EventEmitter<string>();
  @Output() readonly notificationsClick = new EventEmitter<void>();

  onSearch(event: Event): void {
    this.searchChange.emit((event.target as HTMLInputElement).value);
  }
}
