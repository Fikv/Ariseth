import { Injectable, computed, inject, signal } from '@angular/core';
import { jwtDecode } from 'jwt-decode';
import { AuthService } from '../../core/auth/auth.service';

export interface CurrentUser {
  name: string;
  handle: string;
  initial: string;
}

const FALLBACK_LOGIN = 'fikv';

@Injectable({ providedIn: 'root' })
export class CurrentUserService {
  private readonly auth = inject(AuthService);
  private readonly login = signal<string>(this.readLogin());

  readonly user = computed<CurrentUser>(() => {
    const login = this.login();
    const name = login.charAt(0).toUpperCase() + login.slice(1);
    return { name, handle: '@' + login.toLowerCase(), initial: name.charAt(0) };
  });

  refresh(): void {
    this.login.set(this.readLogin());
  }

  private readLogin(): string {
    const token = this.auth.getToken();
    if (!token) {
      return FALLBACK_LOGIN;
    }
    try {
      const payload = jwtDecode<{ sub?: string; login?: string; username?: string }>(token);
      const login = (payload.sub ?? payload.login ?? payload.username ?? '').trim();
      return login || FALLBACK_LOGIN;
    } catch {
      return FALLBACK_LOGIN;
    }
  }
}
