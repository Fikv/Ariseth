import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { MODULES_URL, absoluteRemoteEntry, moduleBadgesUrl } from './module-api';
import {
  ActiveModule,
  LocalizedText,
  MODULE_SLOT_TYPES,
  ModuleNavEntry,
  ModuleNavLink,
  ModuleSlot,
  ModuleSlotType
} from './module.types';

export interface ModuleSlotRef {
  module: ActiveModule;
  slot: ModuleSlot;
}

/**
 * Active modules for the signed-in user (`GET /api/modules`).
 * Loaded by the authenticated shell (after login) and cleared on logout. Any failure leaves the list empty,
 * so the app keeps working with no module entries. Browser only: the server render has zero modules.
 */
@Injectable({ providedIn: 'root' })
export class ModuleRegistryService {
  // HttpClient/AuthService are resolved on first refresh(): slot outlets inject this service on core pages,
  // which must not gain new hard dependencies.
  private readonly injector = inject(Injector);
  private readonly i18n = inject(I18nService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly state = signal<ActiveModule[]>([]);
  private readonly loadedState = signal(false);
  private readonly errorState = signal<string | null>(null);
  private readonly badgeState = signal<Record<string, number | null>>({});
  private generation = 0;

  readonly modules = this.state.asReadonly();
  /** True once a load finished (success or error) for the current session. */
  readonly loaded = this.loadedState.asReadonly();
  readonly error = this.errorState.asReadonly();
  /** Badge values keyed `<moduleId>:<badgeKey>`. */
  readonly badges = this.badgeState.asReadonly();
  readonly hasModules = computed(() => this.state().length > 0);

  private get http(): HttpClient {
    return this.injector.get(HttpClient);
  }

  refresh(): void {
    if (!this.browser) return;
    if (!this.injector.get(AuthService).isLoggedIn()) {
      this.clear();
      return;
    }
    const gen = ++this.generation;
    this.http.get<unknown>(MODULES_URL).subscribe({
      next: body => {
        if (gen !== this.generation) return;
        const modules = normalizeModules(body);
        this.state.set(modules);
        this.errorState.set(null);
        this.loadedState.set(true);
        this.loadBadges(modules, gen);
      },
      error: (err: unknown) => {
        if (gen !== this.generation) return;
        this.state.set([]);
        this.badgeState.set({});
        this.errorState.set(describeError(err));
        this.loadedState.set(true);
      }
    });
  }

  /** Forget everything (logout). Responses still in flight are ignored. */
  clear(): void {
    this.generation++;
    this.state.set([]);
    this.badgeState.set({});
    this.errorState.set(null);
    this.loadedState.set(false);
  }

  get(id: string): ActiveModule | undefined {
    return this.state().find(m => m.id === id);
  }

  slots(type: ModuleSlotType): ModuleSlotRef[] {
    const refs: ModuleSlotRef[] = [];
    for (const module of this.state()) {
      for (const slot of module.slots) {
        if (slot.type === type) refs.push({ module, slot });
      }
    }
    return refs;
  }

  badge(moduleId: string, key: string): number | null {
    return this.badgeState()[`${moduleId}:${key}`] ?? null;
  }

  label(text: LocalizedText): string {
    return this.i18n.lang() === 'en' ? text.en || text.pl : text.pl || text.en;
  }

  /** Optional `GET /api/modules/{id}/badges`; any failure is ignored. */
  private loadBadges(modules: ActiveModule[], gen: number): void {
    for (const module of modules) {
      const keys = badgeKeys(module.nav);
      if (keys.length === 0) continue;
      this.http
        .get<unknown>(moduleBadgesUrl(module.id), {
          headers: {
            'X-Ariseth-Locale': this.i18n.lang(),
            'X-Ariseth-Timezone': browserTimezone()
          }
        })
        .subscribe({
          next: body => {
            if (gen !== this.generation || !body || typeof body !== 'object') return;
            const values = body as Record<string, unknown>;
            const next = { ...this.badgeState() };
            for (const key of keys) {
              const v = values[key];
              next[`${module.id}:${key}`] = typeof v === 'number' && Number.isFinite(v) ? v : null;
            }
            this.badgeState.set(next);
          },
          error: () => undefined
        });
    }
  }
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function describeError(err: unknown): string {
  if (err && typeof err === 'object' && 'status' in err) return `HTTP ${(err as { status: unknown }).status}`;
  return 'request failed';
}

function badgeKeys(nav: ModuleNavEntry[]): string[] {
  const keys: string[] = [];
  const visit = (link: ModuleNavLink) => {
    if (link.badge) keys.push(link.badge);
  };
  for (const entry of nav) {
    if (entry.type === 'group') entry.children.forEach(visit);
    else visit(entry);
  }
  return keys;
}

// --- defensive parsing: a malformed entry is dropped instead of breaking the shell ---

const ID = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function text(v: unknown): LocalizedText {
  return isObj(v) ? { pl: str(v['pl']), en: str(v['en']) } : { pl: '', en: '' };
}

function routeOk(id: string, route: string): boolean {
  return route === `/m/${id}` || route.startsWith(`/m/${id}/`);
}

function link(id: string, v: Record<string, unknown>): ModuleNavLink | null {
  const route = str(v['route']);
  const key = str(v['key']);
  if (!key || !routeOk(id, route)) return null;
  const badge = str(v['badge']);
  return { type: 'link', key, label: text(v['label']), icon: str(v['icon']), route, badge: badge || null };
}

function nav(id: string, v: unknown): ModuleNavEntry[] {
  if (!Array.isArray(v)) return [];
  const out: ModuleNavEntry[] = [];
  for (const e of v) {
    if (!isObj(e)) continue;
    if (e['type'] === 'group') {
      const key = str(e['key']);
      const rawChildren: unknown = e['children'];
      const children = Array.isArray(rawChildren)
        ? rawChildren.filter(isObj).map(c => link(id, c)).filter((c): c is ModuleNavLink => c !== null)
        : [];
      if (key && children.length) out.push({ type: 'group', key, label: text(e['label']), icon: str(e['icon']), children });
    } else {
      const l = link(id, e);
      if (l) out.push(l);
    }
  }
  return out;
}

function slots(v: unknown): ModuleSlot[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isObj)
    .filter(s => (MODULE_SLOT_TYPES as readonly unknown[]).includes(s['type']) && !!str(s['exposed']))
    .map(s => ({ type: s['type'] as ModuleSlotType, exposed: str(s['exposed']) }));
}

export function normalizeModules(body: unknown): ActiveModule[] {
  if (!Array.isArray(body)) return [];
  const seen = new Set<string>();
  const out: ActiveModule[] = [];
  for (const m of body) {
    if (!isObj(m)) continue;
    const id = str(m['id']);
    const remoteEntry = str(m['remoteEntry']);
    if (!ID.test(id) || !remoteEntry || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      version: str(m['version']),
      name: text(m['name']),
      remoteEntry: absoluteRemoteEntry(remoteEntry),
      nav: nav(id, m['nav']),
      slots: slots(m['slots'])
    });
  }
  return out;
}
