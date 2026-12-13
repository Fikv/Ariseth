import { TestBed } from '@angular/core/testing';

import { DICTIONARIES, DictPair } from './dict';
import { authDict } from './dict/auth';
import { commonDict } from './dict/common';
import { dialDict } from './dict/dial';
import { financeDict } from './dict/finance';
import { habitsDict } from './dict/habits';
import { homeDict } from './dict/home';
import { journalDict } from './dict/journal';
import { modulesDict } from './dict/modules';
import { notesDict } from './dict/notes';
import { plannerDict } from './dict/planner';
import { settingsDict } from './dict/settings';
import { shellDict } from './dict/shell';
import { tasksDict } from './dict/tasks';
import { I18nService } from './i18n.service';
import { TPipe } from './t.pipe';

const FILES: Record<string, DictPair> = {
  common: commonDict, shell: shellDict, home: homeDict, tasks: tasksDict, habits: habitsDict,
  planner: plannerDict, auth: authDict, settings: settingsDict, dial: dialDict, notes: notesDict,
  finance: financeDict, journal: journalDict, modules: modulesDict
};

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('i18n dictionaries', () => {
  for (const [name, pair] of Object.entries(FILES)) {
    describe(`${name}.ts`, () => {
      const en = Object.keys(pair.en);
      const pl = Object.keys(pair.pl);

      it('has the same keys in en and pl', () => {
        expect(en.filter(k => !(k in pair.pl))).withContext('missing in pl').toEqual([]);
        expect(pl.filter(k => !(k in pair.en))).withContext('missing in en').toEqual([]);
      });

      it('has no empty translations', () => {
        const empty = [
          ...en.filter(k => !pair.en[k]?.trim()).map(k => 'en:' + k),
          ...pl.filter(k => !pair.pl[k]?.trim()).map(k => 'pl:' + k)
        ];
        expect(empty).toEqual([]);
      });

      it('uses the same {placeholders} in en and pl', () => {
        const bad = en.filter(k => k in pair.pl && placeholders(pair.en[k]).join() !== placeholders(pair.pl[k]).join());
        expect(bad).toEqual([]);
      });
    });
  }

  it('no key is defined in more than one dict file (later files would silently override)', () => {
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const [name, pair] of Object.entries(FILES)) {
      for (const k of Object.keys(pair.en)) {
        if (seen.has(k)) dupes.push(`${k} (${seen.get(k)} & ${name})`);
        else seen.set(k, name);
      }
    }
    expect(dupes).toEqual([]);
  });

  it('the merged DICTIONARIES cover every key of every file, for both languages', () => {
    const total = Object.values(FILES).reduce((n, p) => n + Object.keys(p.en).length, 0);
    expect(Object.keys(DICTIONARIES.en).length).toBe(total);
    expect(Object.keys(DICTIONARIES.pl).length).toBe(total);
    expect(Object.keys(DICTIONARIES.en).sort()).toEqual(Object.keys(DICTIONARIES.pl).sort());
  });

  it('the registry in dict/index.ts includes every dict file tested here', () => {
    for (const pair of Object.values(FILES)) {
      for (const k of Object.keys(pair.en)) expect(DICTIONARIES.en[k]).toBe(pair.en[k]);
    }
  });
});

describe('I18nService', () => {
  let i18n: I18nService;

  beforeEach(() => {
    window.localStorage.removeItem('ariseth-lang');
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => window.localStorage.removeItem('ariseth-lang'));

  it('defaults to pl, sets <html lang> and locale', () => {
    expect(i18n.lang()).toBe('pl');
    expect(i18n.locale()).toBe('pl-PL');
    expect(document.documentElement.lang).toBe('pl');
  });

  it('setLang persists, switches locale and updates <html lang>', () => {
    i18n.setLang('en');
    expect(i18n.lang()).toBe('en');
    expect(i18n.locale()).toBe('en-GB');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('ariseth-lang')).toBe('en');
    i18n.toggle();
    expect(i18n.lang()).toBe('pl');
  });

  it('restores a saved language on construction and ignores garbage', () => {
    window.localStorage.setItem('ariseth-lang', 'en');
    TestBed.resetTestingModule();
    expect(TestBed.inject(I18nService).lang()).toBe('en');
    window.localStorage.setItem('ariseth-lang', 'xx');
    TestBed.resetTestingModule();
    expect(TestBed.inject(I18nService).lang()).toBe('pl');
  });

  it('t() translates per language', () => {
    i18n.setLang('en');
    expect(i18n.t('common.save')).toBe(DICTIONARIES.en['common.save']);
    i18n.setLang('pl');
    expect(i18n.t('common.save')).toBe(DICTIONARIES.pl['common.save']);
    expect(DICTIONARIES.en['common.save']).not.toBe(DICTIONARIES.pl['common.save']);
  });

  it('t() returns the key for unknown keys', () => {
    expect(i18n.t('no.such.key')).toBe('no.such.key');
  });

  it('t() interpolates params, leaving unknown placeholders intact', () => {
    i18n.setLang('en');
    expect(i18n.t('dial.open', { name: 'Notes' })).toBe('Open Notes');
    expect(i18n.t('dial.open', {})).toBe('Open {name}');
    expect(i18n.t('dial.open', { name: 0 })).toBe('Open 0');
  });
});

describe('TPipe', () => {
  it('delegates to I18nService and follows language changes (impure)', () => {
    window.localStorage.removeItem('ariseth-lang');
    const i18n = TestBed.inject(I18nService);
    const pipe = TestBed.runInInjectionContext(() => new TPipe());
    i18n.setLang('en');
    expect(pipe.transform('dial.open', { name: 'X' })).toBe('Open X');
    i18n.setLang('pl');
    expect(pipe.transform('dial.open', { name: 'X' })).toBe(DICTIONARIES.pl['dial.open'].replace('{name}', 'X'));
    window.localStorage.removeItem('ariseth-lang');
  });
});
