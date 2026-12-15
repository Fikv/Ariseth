import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ARISETH_HOST, ARISETH_MODULE_ID } from './host';

export type GatewayParams =
  | HttpParams
  | Record<string, string | number | boolean | ReadonlyArray<string | number | boolean>>;

export interface GatewayOptions {
  params?: GatewayParams;
  headers?: Record<string, string>;
}

/**
 * HTTP client scoped to one module: every call goes to `/api/modules/{id}/...` on the Ariseth backend.
 * It uses the host's HttpClient, so the host adds the user's auth; the module backend never sees the JWT.
 * Locale and timezone travel as `X-Ariseth-Locale` / `X-Ariseth-Timezone`.
 */
@Injectable()
export class ModuleGateway {
  private readonly http = inject(HttpClient);
  private readonly host = inject(ARISETH_HOST);

  readonly moduleId: string = inject(ARISETH_MODULE_ID);

  url(path = ''): string {
    const sub = path === '' ? '' : path.startsWith('/') ? path : '/' + path;
    return `${this.host.apiOrigin}/api/modules/${encodeURIComponent(this.moduleId)}${sub}`;
  }

  get<T>(path: string, options?: GatewayOptions): Observable<T> {
    return this.http.get<T>(this.url(path), this.options(options));
  }

  delete<T>(path: string, options?: GatewayOptions): Observable<T> {
    return this.http.delete<T>(this.url(path), this.options(options));
  }

  post<T>(path: string, body: unknown, options?: GatewayOptions): Observable<T> {
    return this.http.post<T>(this.url(path), body, this.options(options));
  }

  put<T>(path: string, body: unknown, options?: GatewayOptions): Observable<T> {
    return this.http.put<T>(this.url(path), body, this.options(options));
  }

  patch<T>(path: string, body: unknown, options?: GatewayOptions): Observable<T> {
    return this.http.patch<T>(this.url(path), body, this.options(options));
  }

  private options(options?: GatewayOptions): { params?: GatewayParams; headers: Record<string, string> } {
    const headers: Record<string, string> = {
      ...(options?.headers ?? {}),
      'X-Ariseth-Locale': this.host.locale(),
      'X-Ariseth-Timezone': this.host.timezone()
    };
    return options?.params ? { params: options.params, headers } : { headers };
  }
}
