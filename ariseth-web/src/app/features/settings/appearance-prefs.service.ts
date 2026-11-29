import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { ThemeService } from '../../core/theme/theme.service';

export type ThemeMode = 'dark' | 'light' | 'system';
export type Density = 'compact' | 'comfort' | 'roomy';

const THEME_KEY = 'ariseth-theme'; // owned by ThemeService
const DENSITY_KEY = 'ariseth-density';
const FONT_KEY = 'ariseth-font-size';

export const DENSITY_SCALE: Record<Density, number> = { compact: 0.88, comfort: 1, roomy: 1.12 };
export const FONT_MIN = 12;
export const FONT_MAX = 18;
export const FONT_DEFAULT = 14;

/**
 * Appearance preferences on top of ThemeService:
 *  - theme mode incl. 'system' (follows prefers-color-scheme; implemented by
 *    clearing ThemeService's saved key, so ThemeService's own startup fallback
 *    to the system theme takes over after a reload)
 *  - density → --ui-density + html[data-density]
 *  - font size → --ui-font-size + body font-size
 * Instantiated by AppShell so saved prefs apply on every page. SSR-safe.
 */
@Injectable({ providedIn: 'root' })
export class AppearancePrefsService {
  private readonly document = inject(DOCUMENT);
  private readonly theme = inject(ThemeService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private media: MediaQueryList | null = null;

  readonly mode = signal<ThemeMode>('dark');
  readonly density = signal<Density>('comfort');
  readonly fontSize = signal<number>(FONT_DEFAULT);

  constructor() {
    if (!this.isBrowser) {
      return;
    }
    this.media = window.matchMedia('(prefers-color-scheme: light)');
    this.media.addEventListener('change', () => {
      if (this.mode() === 'system') {
        this.theme.changeTheme(this.systemTheme());
        this.remove(THEME_KEY); // ThemeService persists; keep 'system' unsaved
      }
    });

    const saved = this.read(THEME_KEY);
    this.mode.set(saved === 'dark' || saved === 'light' ? saved : 'system');

    const density = this.read(DENSITY_KEY);
    this.applyDensity(density === 'compact' || density === 'roomy' ? density : 'comfort', false);

    const font = Number(this.read(FONT_KEY));
    this.applyFontSize(font >= FONT_MIN && font <= FONT_MAX ? font : FONT_DEFAULT, false);
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    if (mode === 'system') {
      this.theme.changeTheme(this.systemTheme());
      this.remove(THEME_KEY);
    } else {
      this.theme.changeTheme(mode);
      this.write(THEME_KEY, mode);
    }
  }

  applyDensity(density: Density, persist = true): void {
    this.density.set(density);
    if (!this.isBrowser) return;
    const root = this.document.documentElement;
    root.dataset['density'] = density;
    root.style.setProperty('--ui-density', String(DENSITY_SCALE[density]));
    if (persist) this.write(DENSITY_KEY, density);
  }

  applyFontSize(px: number, persist = true): void {
    const size = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(px)));
    this.fontSize.set(size);
    if (!this.isBrowser) return;
    this.document.documentElement.style.setProperty('--ui-font-size', `${size}px`);
    this.document.body.style.fontSize = size === FONT_DEFAULT ? '' : `${size}px`;
    if (persist) this.write(FONT_KEY, String(size));
  }

  private systemTheme(): 'light' | 'dark' {
    return this.media?.matches ? 'light' : 'dark';
  }

  private read(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  }

  private remove(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }
}
