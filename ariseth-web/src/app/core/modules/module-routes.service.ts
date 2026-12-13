import { Injectable, Injector, Type, effect, inject, untracked } from '@angular/core';
import { Route, Router, Routes } from '@angular/router';
import { isObservable, firstValueFrom } from 'rxjs';
import { provideArisethModule } from '@ariseth/sdk';
import { ModuleRegistryService } from './module-registry.service';
import { REMOTE_LOADER } from './remote-loader';
import { ActiveModule } from './module.types';
import { MODULE_ROUTE_HOST, ModuleRouteHostComponent, ModuleRouteHostData } from './module-route-host.component';
import { MODULE_PAGE_STATUS, ModulePageStatusComponent, ModulePageStatusData } from './module-page-status.component';
import { errorDetail } from './module-error-panel.component';
import { exposedComponent, isComponentType } from './module-mount';

/** Marker on the authenticated shell route whose children receive the module routes. */
export const MODULE_HOST_ROUTE = 'arisethModuleHost';

/** Static fallback for `/m/:id/**` (unknown / inactive id, or registry still loading). */
export const MODULE_FALLBACK_ROUTE: Route = {
  path: 'm/:id',
  children: [{ path: '**', component: ModulePageStatusComponent, title: 'Ariseth' }]
};

/**
 * Keeps one route `m/<id>` per active module with a `page` slot in the authenticated shell.
 * The route carries the module's @ariseth/sdk providers and lazy-loads the remote's exposed page
 * (its Routes, so the remote handles its own sub-routes). A failed load becomes an error route with retry.
 *
 * Routes are spliced into the router's live shell route instead of `resetConfig`, which would copy every
 * route object and make the router recreate the shell (sidebar included) on the next navigation.
 */
@Injectable({ providedIn: 'root' })
export class ModuleRoutesService {
  private readonly router = inject(Router);
  private readonly registry = inject(ModuleRegistryService);
  private readonly loader = inject(REMOTE_LOADER);
  private readonly injector = inject(Injector);
  private installed = new Map<string, Route>();
  private started = false;

  /** Starts following the registry. Called by the authenticated shell. */
  start(): void {
    if (this.started) return;
    this.started = true;
    effect(
      () => {
        const modules = this.registry.modules();
        const loaded = this.registry.loaded();
        untracked(() => this.sync(modules, loaded));
      },
      { injector: this.injector, allowSignalWrites: true }
    );
  }

  /** Rebuilds one module's route (a fresh Route object so loadChildren runs again) and re-navigates. */
  reload(moduleId: string): void {
    const module = this.registry.get(moduleId);
    if (!module) return;
    const children = this.shellChildren();
    const old = this.installed.get(moduleId);
    if (!children || !old) return;
    const fresh = this.buildRoute(module);
    const index = children.indexOf(old);
    if (index >= 0) children.splice(index, 1, fresh);
    this.installed.set(moduleId, fresh);
    this.renavigateIfModuleUrl();
  }

  sync(modules: ActiveModule[], loaded = true): void {
    const children = this.shellChildren();
    if (!children) return;
    for (const route of this.installed.values()) {
      const index = children.indexOf(route);
      if (index >= 0) children.splice(index, 1);
    }
    this.installed = new Map();
    const fresh = modules.filter(m => m.slots.some(s => s.type === 'page')).map(m => [m.id, this.buildRoute(m)] as const);
    for (const [id, route] of fresh) this.installed.set(id, route);
    children.unshift(...fresh.map(([, route]) => route));
    if (loaded) this.renavigateIfModuleUrl();
  }

  private renavigateIfModuleUrl(): void {
    const url = this.router.url;
    if (url === '/m' || url.startsWith('/m/')) {
      void this.router.navigateByUrl(url, { onSameUrlNavigation: 'reload', replaceUrl: true });
    }
  }

  private shellChildren(): Route[] | null {
    const shell = this.router.config.find(r => r.data?.[MODULE_HOST_ROUTE] === true);
    return shell?.children ?? null;
  }

  private buildRoute(module: ActiveModule): Route {
    const page = module.slots.find(s => s.type === 'page')!;
    const moduleName = () => this.registry.label(this.registry.get(module.id)?.name ?? module.name) || module.id;
    return {
      path: `m/${module.id}`,
      title: `${module.name.en || module.id} · Ariseth`,
      providers: provideArisethModule(module.id),
      loadChildren: () =>
        this.loader
          .load(module.remoteEntry, page.exposed)
          .then(ns => wrapRemoteRoutes(pageRoutes(ns), moduleName))
          .catch((err: unknown): Routes => [
            {
              path: '**',
              component: ModulePageStatusComponent,
              data: {
                [MODULE_PAGE_STATUS]: {
                  moduleId: module.id,
                  detail: errorDetail(err),
                  retry: () => this.reload(module.id)
                } satisfies ModulePageStatusData
              }
            }
          ])
    };
  }
}

/** Routes from an exposed `page` entry: `default` or `routes` array, else a component mounted for every sub-path. */
export function pageRoutes(ns: Record<string, unknown>): Routes {
  const def = ns['default'];
  const named = ns['routes'];
  if (Array.isArray(def)) return def as Routes;
  if (Array.isArray(named)) return named as Routes;
  const component = exposedComponent(ns);
  if (component) return [{ path: '**', component }];
  throw new Error('exposed page exports neither Routes nor a component');
}

/** Replaces every component of the remote's routes with ModuleRouteHostComponent (error isolation). */
export function wrapRemoteRoutes(routes: Routes, moduleName: () => string): Routes {
  return routes.map(route => {
    const copy: Route = { ...route };
    let host: ModuleRouteHostData | null = null;
    if (route.component) {
      host = { moduleName, component: route.component };
      copy.component = ModuleRouteHostComponent;
    } else if (route.loadComponent) {
      const load = route.loadComponent;
      host = { moduleName, loadComponent: () => resolveLoaded(load()) };
      delete copy.loadComponent;
      copy.component = ModuleRouteHostComponent;
    }
    if (host) copy.data = { ...(route.data ?? {}), [MODULE_ROUTE_HOST]: host };
    if (route.children) copy.children = wrapRemoteRoutes(route.children, moduleName);
    return copy;
  });
}

async function resolveLoaded(result: unknown): Promise<Type<unknown>> {
  const value: unknown = isObservable(result) ? await firstValueFrom(result) : await result;
  if (isComponentType(value)) return value;
  if (value && typeof value === 'object') {
    const def = (value as { default?: unknown }).default;
    if (isComponentType(def)) return def;
  }
  throw new Error('loadComponent did not resolve to a component');
}
