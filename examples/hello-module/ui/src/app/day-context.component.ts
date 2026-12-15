import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import { ArisethCardComponent, ArisethContext, ArisethStatComponent, pick } from './ariseth';

/**
 * Exposed as './DayContext' (slot `day-context`, journal and planner day views).
 * The host passes the selected day as the `date` input (YYYY-MM-DD); the SDK context's
 * selectedDate is the fallback.
 */
@Component({
  standalone: true,
  selector: 'hello-day-context',
  imports: [ArisethCardComponent, ArisethStatComponent],
  template: `
    <ariseth-card>
      <ariseth-stat [label]="label()" [value]="day()"></ariseth-stat>
    </ariseth-card>
  `,
  styles: [':host { display: block; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayContextComponent {
  private readonly ctx = inject(ArisethContext, { optional: true });
  private readonly input = signal<string | null>(null);

  @Input() set date(value: string | null | undefined) {
    this.input.set(value ?? null);
  }

  readonly day = computed(() => this.input() ?? this.ctx?.selectedDate?.() ?? '');
  readonly label = computed(() => pick(this.ctx?.locale?.(), 'Cześć z dnia', 'Hello from day'));
}

export default DayContextComponent;
