import { InjectionToken, Signal } from '@angular/core';

export type ArisethLocale = 'pl' | 'en';
export type ArisethToastKind = 'info' | 'success' | 'error';

export interface ArisethUser {
  login: string;
  name: string;
  initial: string;
}

/**
 * Bridge implemented by the Ariseth host app (provided at the root injector).
 * Module code uses ArisethContext, ModuleGateway, ArisethNavigation and ArisethToasts instead.
 */
export interface ArisethHost {
  /** Backend origin, e.g. `http://localhost:8080`. Gateway URLs are `${apiOrigin}/api/modules/{id}/...`. */
  readonly apiOrigin: string;
  readonly locale: Signal<ArisethLocale>;
  /** IANA time zone of the browser, e.g. `Europe/Warsaw`. */
  readonly timezone: Signal<string>;
  readonly user: Signal<ArisethUser | null>;
  /** Selected day as local `YYYY-MM-DD`. Journal and planner write it; other pages leave today. */
  readonly selectedDate: Signal<string>;
  navigate(url: string): Promise<boolean>;
  toast(message: string, kind?: ArisethToastKind): void;
}

export const ARISETH_HOST = new InjectionToken<ArisethHost>('ARISETH_HOST');

/** Id of the module that owns the current injector (set by the host per page/slot). */
export const ARISETH_MODULE_ID = new InjectionToken<string>('ARISETH_MODULE_ID');
