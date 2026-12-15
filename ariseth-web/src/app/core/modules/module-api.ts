import { environment } from '../../environments/environment';

/** Backend origin (apiUrl without the `/api/v1` suffix). Module endpoints live at `/api/modules` and `/modules`. */
export const API_ORIGIN: string = environment.apiUrl.replace(/\/api\/v1\/?$/, '');

export const MODULES_URL = `${API_ORIGIN}/api/modules`;

export function moduleBadgesUrl(moduleId: string): string {
  return `${MODULES_URL}/${encodeURIComponent(moduleId)}/badges`;
}

/** Turns the backend's origin-relative `remoteEntry` path into an absolute URL. */
export function absoluteRemoteEntry(remoteEntry: string): string {
  return /^https?:\/\//.test(remoteEntry) ? remoteEntry : API_ORIGIN + (remoteEntry.startsWith('/') ? '' : '/') + remoteEntry;
}
