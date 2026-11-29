import { Injectable, computed, inject, signal } from '@angular/core';
import { jwtDecode } from 'jwt-decode';
import { AuthService } from '../../core/auth/auth.service';

export interface CurrentUser {
  /** Display name, e.g. 'Fikv'. */
  name: string;
  /** Handle including '@', e.g. '@fikv'. */
  handle: string;
  /** Upper-case first letter for avatars. */
  initial: string;
}

const FALLBACK_LOGIN = 'fikv';

/**
 * Derives the signed-in user from the JWT (`sub` = login). Falls back to
 * 'Fikv' / '@fikv' when there is no (decodable) token, e.g. during SSR.
 */
@Injectable({ providedIn: 'root' })
export class CurrentUserService {
  private readonly auth = inject(AuthService);
  private readonly login = signal<string>(this.readLogin());

  readonly user = computed<CurrentUser>(() => {
    const login = this.login();
    const name = login.charAt(0).toUpperCase() + login.slice(1);
    return { name, handle: '@' + login.toLowerCase(), initial: name.charAt(0) };
  });

  /** Re-read the token (call after login / logout). */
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
