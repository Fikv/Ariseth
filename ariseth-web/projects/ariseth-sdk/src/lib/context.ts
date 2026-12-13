import { Injectable, Signal, inject } from '@angular/core';
import { ARISETH_HOST, ARISETH_MODULE_ID, ArisethLocale, ArisethToastKind, ArisethUser } from './host';

/** Read-only view of the host state for one module: user, locale, timezone and selected date. */
@Injectable()
export class ArisethContext {
  private readonly host = inject(ARISETH_HOST);

  readonly moduleId: string = inject(ARISETH_MODULE_ID);
  readonly locale: Signal<ArisethLocale> = this.host.locale;
  readonly timezone: Signal<string> = this.host.timezone;
  readonly user: Signal<ArisethUser | null> = this.host.user;
  readonly selectedDate: Signal<string> = this.host.selectedDate;
}

/** Navigation helpers. Module paths are relative to `/m/{id}`. */
@Injectable()
export class ArisethNavigation {
  private readonly host = inject(ARISETH_HOST);
  private readonly moduleId = inject(ARISETH_MODULE_ID);

  /** `toModule('/demo')` navigates to `/m/{id}/demo`; `toModule()` to `/m/{id}`. */
  toModule(subPath = ''): Promise<boolean> {
    const sub = subPath === '' || subPath === '/' ? '' : subPath.startsWith('/') ? subPath : '/' + subPath;
    return this.host.navigate(`/m/${this.moduleId}${sub}`);
  }

  /** Navigates to a host route such as `/tasks` or `/planner?date=2026-01-01`. */
  toHost(url: string): Promise<boolean> {
    return this.host.navigate(url);
  }
}

/** Shows toasts in the host shell. */
@Injectable()
export class ArisethToasts {
  private readonly host = inject(ARISETH_HOST);

  show(message: string, kind: ArisethToastKind = 'info'): void {
    this.host.toast(message, kind);
  }

  info(message: string): void {
    this.show(message, 'info');
  }

  success(message: string): void {
    this.show(message, 'success');
  }

  error(message: string): void {
    this.show(message, 'error');
  }
}
