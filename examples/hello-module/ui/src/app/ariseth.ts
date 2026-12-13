// Single place where the example touches the Ariseth author libraries.
// @ariseth/ui and @ariseth/sdk come from ariseth-web/dist (see ../../package.json) and are
// shared with the host as singletons, so ModuleGateway/ArisethContext are the host's instances,
// already scoped to this module id by the host's child injector.
// If a library renames an export, adapt it here only.
export {
  ArisethButtonComponent,
  ArisethCardComponent,
  ArisethStatComponent,
} from '@ariseth/ui';
export { ArisethContext, ModuleGateway } from '@ariseth/sdk';

/** Body of GET /api/modules/hello/hello (server: HelloModuleService). */
export interface HelloResponse {
  message: string;
  userId: number;
  locale: string;
  timezone: string;
  at: string;
}

/** Body of POST /api/modules/hello/tasks: the task CoreService.CreateTask created. */
export interface CreatedTask {
  id: number;
  title: string;
  status: string;
  dueDate: string | null;
  categoryId: number | null;
}

/** Body of GET /api/modules/hello/badges. */
export interface HelloBadges {
  greetings: number;
}

export function errorText(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { status?: unknown; error?: unknown; message?: unknown };
    const body = e.error as { error?: unknown } | undefined;
    if (typeof e.status === 'number' && body && typeof body.error === 'string') {
      return `${e.status}: ${body.error}`;
    }
    if (typeof e.message === 'string') {
      return e.message;
    }
  }
  return 'Request failed';
}

/** pl/en text picked from the host locale signal. */
export function pick(locale: string | null | undefined, pl: string, en: string): string {
  return locale === 'en' ? en : pl;
}
