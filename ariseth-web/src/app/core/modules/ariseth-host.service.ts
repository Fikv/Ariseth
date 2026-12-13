import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ArisethHost, ArisethLocale, ArisethToastKind, ArisethUser } from '@ariseth/sdk';
import { I18nService } from '../i18n/i18n.service';
import { CurrentUserService } from '../../shared/user/current-user.service';
import { ToastService } from '../../shared/toast/toast.service';
import { API_ORIGIN } from './module-api';
import { browserTimezone } from './module-registry.service';

/** Local `YYYY-MM-DD` for a date (same format journal and planner use for their `?date=`). */
export function localDateKey(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * The host side of @ariseth/sdk (`ARISETH_HOST`). Holds the shell-wide selected date:
 * journal and planner write it while they are open; elsewhere it is today.
 */
@Injectable({ providedIn: 'root' })
export class ArisethHostService implements ArisethHost {
  // Journal and planner inject this service to publish their date, so everything except i18n is resolved
  // lazily: their dependency set (and their existing specs) stays unchanged.
  private readonly injector = inject(Injector);
  private readonly i18n = inject(I18nService);
  private readonly selected = signal<string | null>(null);
  private readonly tz = signal(browserTimezone());

  readonly apiOrigin = API_ORIGIN;
  readonly locale = computed<ArisethLocale>(() => this.i18n.lang());
  readonly timezone = this.tz.asReadonly();
  readonly user = computed<ArisethUser | null>(() => {
    const u = this.injector.get(CurrentUserService).user();
    return { login: u.handle.replace(/^@/, ''), name: u.name, initial: u.initial };
  });
  readonly selectedDate = computed(() => this.selected() ?? localDateKey());

  setSelectedDate(date: string | null): void {
    this.selected.set(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null);
  }

  navigate(url: string): Promise<boolean> {
    return this.injector.get(Router).navigateByUrl(url);
  }

  toast(message: string, kind: ArisethToastKind = 'info'): void {
    this.injector.get(ToastService).show(message, kind);
  }
}
