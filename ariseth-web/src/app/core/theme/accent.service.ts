import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { AppTheme, ThemeService } from './theme.service';

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'white', name: 'White', hex: '#FFFFFF' },
  { id: 'orange', name: 'Orange', hex: '#FF5A1F' },
  { id: 'cobalt', name: 'Cobalt', hex: '#3D7BFF' },
  { id: 'lime', name: 'Lime', hex: '#B8F03A' },
  { id: 'violet', name: 'Violet', hex: '#8B5CF6' },
  { id: 'crimson', name: 'Crimson', hex: '#FF3B4A' },
  { id: 'mint', name: 'Mint', hex: '#2EE6A6' },
  { id: 'amber', name: 'Amber', hex: '#FFB020' },
  { id: 'pink', name: 'Pink', hex: '#FF4FA3' }
];

export const DEFAULT_ACCENT = ACCENT_PRESETS[0].hex;

export interface AccentPalette {
  accent: string;
  ink: string;
  soft: string;
  strong: string;
  tint: string;
}

const HEX_RE = /^#[0-9a-f]{6}$/i;

@Injectable({ providedIn: 'root' })
export class AccentService {
  static readonly STORAGE_KEY = 'ariseth-accent';

  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly theme = inject(ThemeService);
  private readonly accentState = signal<string>(DEFAULT_ACCENT);

  readonly presets = ACCENT_PRESETS;
  readonly accent = this.accentState.asReadonly();
  readonly preset = computed(() => ACCENT_PRESETS.find(p => p.hex === this.accentState()) ?? null);
  readonly isCustom = computed(() => this.preset() === null);
  /** Palette actually applied: the chosen accent adjusted for contrast with the current theme. */
  readonly palette = computed(() =>
    AccentService.paletteFor(AccentService.forTheme(this.accentState(), this.theme.theme()))
  );

  constructor() {
    if (!this.isBrowser) {
      return;
    }
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(AccentService.STORAGE_KEY);
    } catch {
      saved = null;
    }
    this.setAccent(saved && HEX_RE.test(saved) ? saved : DEFAULT_ACCENT, false);
    // re-apply when the theme flips (white accent becomes ink on light surfaces)
    effect(() => this.apply(this.palette()));
  }

  /**
   * Keeps the accent readable on the theme's surfaces.
   * Light theme: near-white accents turn into the text ink, other light ones get darkened.
   * Dark theme: near-black accents turn into the light text colour.
   * Keep in sync with the bootstrap script in index.html.
   */
  static forTheme(hex: string, theme: AppTheme): string {
    const rgb = AccentService.rgb(hex);
    const lum = AccentService.luminance(...rgb);
    if (theme === 'light') {
      if (lum > 0.8) return '#141416';
      let c = rgb;
      for (let i = 0; i < 8 && 1.05 / (AccentService.luminance(...c) + 0.05) < 2.4; i++) {
        c = c.map(v => Math.round(v * 0.88)) as [number, number, number];
      }
      return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    }
    return lum < 0.02 ? '#F5F5F7' : hex;
  }

  setAccent(hex: string, persist = true): void {
    if (!HEX_RE.test(hex)) {
      return;
    }
    const value = hex.toUpperCase();
    this.accentState.set(value);

    if (!this.isBrowser) {
      return;
    }
    this.apply(AccentService.paletteFor(AccentService.forTheme(value, this.theme.theme())));
    // the rail is always dark, so it gets the dark-theme variant too
    this.apply(AccentService.paletteFor(AccentService.forTheme(value, 'dark')), '--accent-d');
    if (persist) {
      try {
        window.localStorage.setItem(AccentService.STORAGE_KEY, value);
      } catch {
      }
    }
  }

  reset(): void {
    this.setAccent(DEFAULT_ACCENT);
  }

  static paletteFor(hex: string): AccentPalette {
    const [r, g, b] = AccentService.rgb(hex);
    return {
      accent: hex,
      ink: AccentService.luminance(r, g, b) > 0.179 ? '#000000' : '#ffffff',
      soft: `rgba(${r}, ${g}, ${b}, 0.14)`,
      strong: AccentService.mix([r, g, b], 0, 0.23),
      tint: AccentService.mix([r, g, b], 255, 0.35)
    };
  }

  private apply(p: AccentPalette, prefix = '--accent'): void {
    const style = this.document.documentElement.style;
    style.setProperty(prefix, p.accent);
    style.setProperty(`${prefix}-ink`, p.ink);
    style.setProperty(`${prefix}-soft`, p.soft);
    style.setProperty(`${prefix}-strong`, p.strong);
    style.setProperty(`${prefix}-tint`, p.tint);
  }

  private static rgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  private static luminance(r: number, g: number, b: number): number {
    const lin = [r, g, b].map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  private static mix(rgb: number[], target: number, weight: number): string {
    return '#' + rgb
      .map(v => Math.round(v + (target - v) * weight).toString(16).padStart(2, '0'))
      .join('');
  }
}
