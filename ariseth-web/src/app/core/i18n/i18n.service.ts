import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { DICTIONARIES, Dict, Lang } from './dict';

export type { Lang } from './dict';

export const LANGS: readonly { id: Lang; label: string; name: string }[] = [
  { id: 'pl', label: 'PL', name: 'Polski' },
  { id: 'en', label: 'EN', name: 'English' }
];

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly doc = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly storageKey = 'ariseth-lang';
  private readonly state = signal<Lang>('pl');

  readonly lang = this.state.asReadonly();
  readonly locale = computed(() => (this.state() === 'pl' ? 'pl-PL' : 'en-GB'));
  private readonly dict = computed<Dict>(() => DICTIONARIES[this.state()]);

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      const saved = window.localStorage.getItem(this.storageKey);
      if (saved === 'pl' || saved === 'en') this.state.set(saved);
    }
    this.doc.documentElement.lang = this.state();
  }

  setLang(lang: Lang): void {
    this.state.set(lang);
    this.doc.documentElement.lang = lang;
    if (isPlatformBrowser(this.platformId)) window.localStorage.setItem(this.storageKey, lang);
  }

  toggle(): void {
    this.setLang(this.state() === 'pl' ? 'en' : 'pl');
  }

  t(key: string, params?: Record<string, string | number>): string {
    const raw = this.dict()[key] ?? DICTIONARIES.en[key] ?? key;
    if (!params) return raw;
    return raw.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
  }
}
