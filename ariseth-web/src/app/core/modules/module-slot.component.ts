import {
  ChangeDetectionStrategy,
  Component,
  ComponentRef,
  EnvironmentInjector,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  SimpleChanges,
  Type,
  ViewChild,
  ViewContainerRef,
  computed,
  createEnvironmentInjector,
  inject,
  signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { provideArisethModule } from '@ariseth/sdk';
import { ModuleErrorPanelComponent, errorDetail } from './module-error-panel.component';
import { exposedComponent, mountModuleComponent, setKnownInputs } from './module-mount';
import { ModuleRegistryService } from './module-registry.service';
import { REMOTE_LOADER } from './remote-loader';
import { ActiveModule, ModuleSlotType } from './module.types';

/** One module's contribution to a slot: loads the exposed component and isolates its failures. */
@Component({
  selector: 'app-module-slot-item',
  standalone: true,
  imports: [ModuleErrorPanelComponent],
  template: `
    <ng-container #outlet></ng-container>
    @if (error() !== null) {
      <app-module-error-panel [moduleName]="name()" [detail]="error()" (retry)="load()"></app-module-error-panel>
    }
  `,
  styles: [':host { display: block; min-width: 0; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ModuleSlotItemComponent implements OnInit, OnChanges, OnDestroy {
  @ViewChild('outlet', { read: ViewContainerRef, static: true }) outlet!: ViewContainerRef;

  @Input({ required: true }) module!: ActiveModule;
  @Input({ required: true }) exposed!: string;
  @Input() date: string | null = null;

  private readonly loader = inject(REMOTE_LOADER);
  private readonly registry = inject(ModuleRegistryService);
  private readonly parentInjector = inject(EnvironmentInjector);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly moduleSig = signal<ActiveModule | null>(null);
  readonly error = signal<string | null>(null);
  readonly name = computed(() => {
    const m = this.moduleSig();
    return m ? this.registry.label(m.name) || m.id : '';
  });

  private ref: ComponentRef<unknown> | null = null;
  private type: Type<unknown> | null = null;
  private env: EnvironmentInjector | null = null;
  private attempt = 0;
  private destroyed = false;

  ngOnInit(): void {
    this.moduleSig.set(this.module);
    if (this.browser) void this.load();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['module']) this.moduleSig.set(this.module);
    if (changes['date'] && this.ref && this.type) setKnownInputs(this.ref, this.type, this.inputs());
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.teardown();
  }

  async load(): Promise<void> {
    const attempt = ++this.attempt;
    this.error.set(null);
    this.teardown();
    try {
      const ns = await this.loader.load(this.module.remoteEntry, this.exposed);
      if (this.destroyed || attempt !== this.attempt) return;
      const type = exposedComponent(ns);
      if (!type) throw new Error(`${this.exposed} does not export a component`);
      this.env = createEnvironmentInjector(provideArisethModule(this.module.id), this.parentInjector);
      this.ref = mountModuleComponent(this.outlet, type, this.inputs(), this.env);
      this.type = type;
    } catch (err) {
      if (this.destroyed || attempt !== this.attempt) return;
      this.teardown();
      this.error.set(errorDetail(err));
    }
  }

  private inputs(): Record<string, unknown> {
    return this.date !== null ? { date: this.date } : {};
  }

  private teardown(): void {
    this.ref = null;
    this.type = null;
    this.outlet?.clear();
    this.env?.destroy();
    this.env = null;
  }
}

/**
 * Outlet for module widgets of one slot type. Renders nothing (no box: `display: contents`, no children)
 * when no active module contributes to it, so screens look exactly as before with zero modules.
 */
@Component({
  selector: 'app-module-slot',
  standalone: true,
  imports: [ModuleSlotItemComponent],
  template: `
    @if (refs().length) {
      <div class="module-slot" [class.module-slot--cards]="slotType() === 'dashboard-card'" [attr.data-slot]="slotType()">
        @for (ref of refs(); track ref.module.id + ref.slot.exposed) {
          <app-module-slot-item [module]="ref.module" [exposed]="ref.slot.exposed" [date]="date"></app-module-slot-item>
        }
      </div>
    }
  `,
  styles: [
    `
      :host { display: contents; }
      .module-slot {
        display: flex;
        flex-direction: column;
        gap: var(--app-panel-gap, 16px);
        min-width: 0;
      }
      .module-slot--cards {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        gap: 24px;
      }
    `
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ModuleSlotComponent {
  private readonly registry = inject(ModuleRegistryService);
  readonly slotType = signal<ModuleSlotType>('dashboard-card');

  @Input({ required: true }) set type(value: ModuleSlotType) {
    this.slotType.set(value);
  }

  /** Selected day (`YYYY-MM-DD`) passed to `day-context` widgets as their `date` input. */
  @Input() date: string | null = null;

  readonly refs = computed(() => this.registry.slots(this.slotType()));
}
