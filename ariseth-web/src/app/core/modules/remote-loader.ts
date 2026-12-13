import { InjectionToken } from '@angular/core';

/**
 * Loads one exposed entry of a module's federation remote and returns its ES module namespace.
 *
 * Seam between the module host and the federation runtime, so pages and slots can be tested with a fake.
 * Production binding (once `@angular-architects/native-federation` is installed and `initFederation({})`
 * runs in main.ts), provided in app.config.ts:
 *
 *   import { loadRemoteModule } from '@angular-architects/native-federation';
 *   { provide: REMOTE_LOADER, useValue: { load: (remoteEntry, exposed) => loadRemoteModule({ remoteEntry, exposedModule: exposed }) } }
 */
export interface RemoteLoader {
  load(remoteEntry: string, exposed: string): Promise<Record<string, unknown>>;
}

/**
 * Default until the federation runtime is wired: every load fails, so module pages and slots show the
 * inline error panel and the rest of the app is unaffected.
 */
export class UnavailableRemoteLoader implements RemoteLoader {
  load(remoteEntry: string, exposed: string): Promise<Record<string, unknown>> {
    return Promise.reject(new Error(`Module federation runtime is not available (${exposed} from ${remoteEntry})`));
  }
}

export const REMOTE_LOADER = new InjectionToken<RemoteLoader>('REMOTE_LOADER', {
  providedIn: 'root',
  factory: () => new UnavailableRemoteLoader()
});
