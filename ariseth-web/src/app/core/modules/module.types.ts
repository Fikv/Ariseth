/** Shapes of `GET /api/modules` (backend: fikv.ariseth.modules.web.ModulesController). */

export interface LocalizedText {
  pl: string;
  en: string;
}

export type ModuleSlotType = 'page' | 'dashboard-card' | 'settings-section' | 'day-context';

export const MODULE_SLOT_TYPES: readonly ModuleSlotType[] = ['page', 'dashboard-card', 'settings-section', 'day-context'];

export interface ModuleNavLink {
  type: 'link';
  key: string;
  label: LocalizedText;
  icon: string;
  route: string;
  badge?: string | null;
}

export interface ModuleNavGroup {
  type: 'group';
  key: string;
  label: LocalizedText;
  icon: string;
  children: ModuleNavLink[];
}

export type ModuleNavEntry = ModuleNavLink | ModuleNavGroup;

export interface ModuleSlot {
  type: ModuleSlotType;
  /** Federation exposed name, e.g. `./Page`. */
  exposed: string;
}

export interface ActiveModule {
  id: string;
  version: string;
  name: LocalizedText;
  /** Absolute URL of the module's `remoteEntry.json` (ticketed path on the backend origin). */
  remoteEntry: string;
  nav: ModuleNavEntry[];
  slots: ModuleSlot[];
}
