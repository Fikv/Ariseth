import { ChangeDetectionStrategy, Component, Input, booleanAttribute, inject } from '@angular/core';
import { LucideCheck, LucidePlus } from '@lucide/angular';
import { AccentService } from '../../core/theme/accent.service';

/**
 * Row of accent swatches (presets from AccentService) + custom colour input.
 * Usage: <app-accent-picker /> (Settings) or <app-accent-picker compact /> (sidebar).
 */
@Component({
  selector: 'app-accent-picker',
  standalone: true,
  imports: [LucideCheck, LucidePlus],
  templateUrl: './accent-picker.component.html',
  styleUrl: './accent-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-compact]': 'compact' }
})
export class AccentPickerComponent {
  @Input({ transform: booleanAttribute }) compact = false;

  readonly accentService = inject(AccentService);

  select(hex: string): void {
    this.accentService.setAccent(hex);
  }

  onCustom(event: Event): void {
    this.accentService.setAccent((event.target as HTMLInputElement).value);
  }
}
