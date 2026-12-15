import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  ArisethCardComponent,
  ArisethContext,
  ArisethStatComponent,
  HelloBadges,
  ModuleGateway,
  pick,
} from './ariseth';

/** Exposed as './DashboardCard' (slot `dashboard-card`, home dashboard). */
@Component({
  standalone: true,
  selector: 'hello-dashboard-card',
  imports: [ArisethCardComponent, ArisethStatComponent],
  template: `
    <ariseth-card>
      <div class="head">
        <span class="name">{{ title() }}</span>
      </div>
      <ariseth-stat [label]="label()" [value]="greetings()"></ariseth-stat>
    </ariseth-card>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .head {
        margin-bottom: 8px;
      }
      .name {
        color: var(--sub);
        font-size: 0.8rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardCardComponent implements OnInit {
  private readonly gateway = inject(ModuleGateway);
  private readonly ctx = inject(ArisethContext, { optional: true });

  private readonly locale = computed(() => this.ctx?.locale?.() ?? 'pl');
  readonly title = computed(() => pick(this.locale(), 'Moduł Cześć', 'Hello module'));
  readonly label = computed(() => pick(this.locale(), 'Powitania', 'Greetings'));
  readonly greetings = signal(0);

  ngOnInit(): void {
    // Same backend value as the sidebar badge 'greetings'.
    this.gateway.get<HelloBadges>('/badges').subscribe({
      next: (b) => this.greetings.set(b.greetings ?? 0),
      error: () => this.greetings.set(0),
    });
  }
}

export default DashboardCardComponent;
