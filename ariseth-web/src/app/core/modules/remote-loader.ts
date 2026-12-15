import { InjectionToken } from '@angular/core';
import { loadRemoteModule } from '@angular-architects/native-federation';

/**
 * Loads one exposed entry of a module's federation remote and returns its ES module namespace.
 *
 * Seam between the module host and the federation runtime, so pages and slots can be tested with a fake.
 * The default binding uses Native Federation's loadRemoteModule. It needs initFederation() to have run
 * first (src/main.ts). Only the browser calls it, because ModuleRegistryService loads no modules
 * during the server render.
 */
export interface RemoteLoader {
  load(remoteEntry: string, exposed: string): Promise<Record<string, unknown>>;
}

/** Production loader: Native Federation's runtime, with the remoteEntry URL from GET /api/modules. */
export class FederationRemoteLoader implements RemoteLoader {
  load(remoteEntry: string, exposed: string): Promise<Record<string, unknown>> {
    return loadRemoteModule<Record<string, unknown>>({ remoteEntry, exposedModule: exposed });
  }
}

export const REMOTE_LOADER = new InjectionToken<RemoteLoader>('REMOTE_LOADER', {
  providedIn: 'root',
  factory: () => new FederationRemoteLoader()
});
