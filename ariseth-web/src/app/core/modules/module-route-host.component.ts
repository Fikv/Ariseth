import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  Type,
  ViewChild,
  ViewContainerRef,
  inject,
  signal
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ModuleErrorPanelComponent, errorDetail } from './module-error-panel.component';
import { mountModuleComponent } from './module-mount';

export const MODULE_ROUTE_HOST = 'arisethModuleRoute';

export interface ModuleRouteHostData {
  moduleName: () => string;
  component?: Type<unknown>;
  loadComponent?: () => Promise<Type<unknown>>;
}

/**
 * Stands in for every component route of a module remote. It mounts the remote component itself so that a
 * component throwing while initialising shows the inline error panel instead of breaking navigation.
 * The route's environment injector (with the module's @ariseth/sdk providers) is inherited.
 */
@Component({
  selector: 'app-module-route-host',
  standalone: true,
  imports: [ModuleErrorPanelComponent],
  template: `
    <ng-container #outlet></ng-container>
    @if (error() !== null) {
      <app-module-error-panel [moduleName]="name()" [detail]="error()" (retry)="mount()"></app-module-error-panel>
    }
  `,
  styles: [':host { display: block; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ModuleRouteHostComponent implements OnInit, OnDestroy {
  @ViewChild('outlet', { read: ViewContainerRef, static: true }) outlet!: ViewContainerRef;

  private readonly route = inject(ActivatedRoute);
  readonly error = signal<string | null>(null);
  readonly name = signal('');
  private destroyed = false;

  ngOnInit(): void {
    void this.mount();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  async mount(): Promise<void> {
    const data = this.route.snapshot.data[MODULE_ROUTE_HOST] as ModuleRouteHostData | undefined;
    this.name.set(data?.moduleName() ?? '');
    this.error.set(null);
    try {
      if (!data) throw new Error('missing module route data');
      const type = data.component ?? (data.loadComponent ? await data.loadComponent() : null);
      if (!type) throw new Error('module route has no component');
      if (this.destroyed) return;
      mountModuleComponent(this.outlet, type);
    } catch (err) {
      if (!this.destroyed) this.error.set(errorDetail(err));
    }
  }
}
