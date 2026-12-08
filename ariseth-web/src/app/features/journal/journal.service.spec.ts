import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { environment } from '../../environments/environment';
import {
  JOURNAL_FOLDER,
  JournalEntry,
  JournalService,
  JournalWrite,
  isNoWritePermission,
  isVaultNotConnected,
  journalPath,
  normalizeEntry
} from './journal.service';

const base = `${environment.apiUrl}/journal`;

describe('JournalService', () => {
  let svc: JournalService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(JournalService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('list without range has no params', () => {
    svc.list().subscribe();
    const req = http.expectOne(r => r.url === base);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.keys()).toEqual([]);
    req.flush([]);
  });

  it('list passes from/to', () => {
    svc.list('2026-12-01', '2026-12-31').subscribe();
    const req = http.expectOne(r => r.url === base);
    expect(req.request.params.get('from')).toBe('2026-12-01');
    expect(req.request.params.get('to')).toBe('2026-12-31');
    req.flush([]);
  });

  it('get hits /journal/{date}', () => {
    svc.get('2026-12-08').subscribe();
    const req = http.expectOne(`${base}/2026-12-08`);
    expect(req.request.method).toBe('GET');
    req.flush({});
  });

  it('save PUTs the body incl. baseRev', () => {
    const body: JournalWrite = { mood: 3, energy: null, tags: ['a'], gratitude: [], body: 'x', baseRev: 'r1' };
    svc.save('2026-12-08', body).subscribe();
    const req = http.expectOne(`${base}/2026-12-08`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(body);
    req.flush({});
  });

  it('stats hits /journal/stats', () => {
    svc.stats().subscribe();
    http.expectOne(`${base}/stats`).flush({});
  });
});

describe('journal helpers', () => {
  it('journalPath places entries in the Dziennik folder', () => {
    expect(JOURNAL_FOLDER).toBe('Dziennik');
    expect(journalPath('2026-12-08')).toBe('Dziennik/2026-12-08.md');
  });

  describe('isVaultNotConnected', () => {
    it('is true for 409 and 412 with the vault_not_connected code', () => {
      expect(isVaultNotConnected({ status: 409, error: { error: 'vault_not_connected' } })).toBeTrue();
      expect(isVaultNotConnected({ status: 412, error: { error: 'vault_not_connected' } })).toBeTrue();
    });
    it('is false for other statuses/codes/shapes', () => {
      expect(isVaultNotConnected({ status: 500, error: { error: 'vault_not_connected' } })).toBeFalse();
      expect(isVaultNotConnected({ status: 409, error: { error: 'conflict' } })).toBeFalse();
      expect(isVaultNotConnected({ status: 409, error: null })).toBeFalse();
      expect(isVaultNotConnected({ status: 409 })).toBeFalse();
      expect(isVaultNotConnected(null)).toBeFalse();
      expect(isVaultNotConnected(undefined)).toBeFalse();
    });
  });

  describe('isNoWritePermission', () => {
    it('is true only for 403', () => {
      expect(isNoWritePermission({ status: 403 })).toBeTrue();
      expect(isNoWritePermission({ status: 401 })).toBeFalse();
      expect(isNoWritePermission(null)).toBeFalse();
    });
  });

  it('normalizeEntry fills missing fields with safe defaults', () => {
    const raw = { date: '2026-12-08' } as unknown as JournalEntry;
    expect(normalizeEntry(raw)).toEqual({
      date: '2026-12-08', mood: null, energy: null, rev: null, noteId: null, tags: [], gratitude: [], body: ''
    });
  });

  it('normalizeEntry keeps provided values', () => {
    const e: JournalEntry = { date: 'd', noteId: 4, rev: 'r', mood: 5, energy: 2, tags: ['t'], gratitude: ['g'], body: 'b' };
    expect(normalizeEntry(e)).toEqual(e);
  });
});
