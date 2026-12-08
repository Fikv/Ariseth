import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { environment } from '../../environments/environment';
import {
  ExpenseCategory,
  FinanceService,
  TransactionWrite,
  formatAmount,
  formatWhole,
  isoDate,
  monthKey
} from './finance.service';

const api = environment.apiUrl;
const cat = (over: Partial<ExpenseCategory> = {}): ExpenseCategory => ({
  id: 1, name: 'Jedzenie', color: '#E8A33D', icon: null, monthlyBudget: 500, sortOrder: 0, ...over
});

describe('FinanceService', () => {
  let svc: FinanceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(FinanceService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  describe('categories', () => {
    it('GETs /expense-categories and normalizes budgets <= 0 to null and missing icon to null', () => {
      let out: ExpenseCategory[] = [];
      svc.categories().subscribe(r => (out = r));
      http.expectOne(`${api}/expense-categories`).flush([
        cat({ id: 1, monthlyBudget: 250.5 }),
        cat({ id: 2, monthlyBudget: -1 }),
        cat({ id: 3, monthlyBudget: 0 }),
        cat({ id: 4, monthlyBudget: null }),
        { ...cat({ id: 5 }), icon: undefined } as unknown as ExpenseCategory
      ]);
      expect(out.map(c => c.monthlyBudget)).toEqual([250.5, null, null, null, 500]);
      expect(out[4].icon).toBeNull();
    });

    it('createCategory POSTs the body as-is and normalizes the response', () => {
      let out: ExpenseCategory | undefined;
      const body = { name: 'X', color: '#fff', monthlyBudget: null };
      svc.createCategory(body).subscribe(r => (out = r));
      const req = http.expectOne(`${api}/expense-categories`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(body);
      req.flush(cat({ monthlyBudget: -1 }));
      expect(out!.monthlyBudget).toBeNull();
    });

    it('updateCategory maps null budget to the -1 "clear" sentinel', () => {
      svc.updateCategory(7, { name: 'A', color: '#000', monthlyBudget: null }).subscribe();
      const req = http.expectOne(`${api}/expense-categories/7`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body.monthlyBudget).toBe(-1);
      req.flush(cat());
    });

    it('updateCategory maps an omitted budget to -1 too', () => {
      svc.updateCategory(7, { name: 'A', color: '#000' }).subscribe();
      const req = http.expectOne(`${api}/expense-categories/7`);
      expect(req.request.body.monthlyBudget).toBe(-1);
      req.flush(cat());
    });

    it('updateCategory keeps a positive budget unchanged', () => {
      svc.updateCategory(7, { name: 'A', color: '#000', monthlyBudget: 120 }).subscribe();
      const req = http.expectOne(`${api}/expense-categories/7`);
      expect(req.request.body.monthlyBudget).toBe(120);
      req.flush(cat());
    });

    it('updateCategory response with budget <= 0 is mapped to null', () => {
      let out: ExpenseCategory | undefined;
      svc.updateCategory(1, { name: 'A', color: '#000', monthlyBudget: null }).subscribe(r => (out = r));
      http.expectOne(`${api}/expense-categories/1`).flush(cat({ monthlyBudget: 0 }));
      expect(out!.monthlyBudget).toBeNull();
    });

    it('deleteCategory DELETEs by id', () => {
      svc.deleteCategory(3).subscribe();
      const req = http.expectOne(`${api}/expense-categories/3`);
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
    });
  });

  describe('transactions', () => {
    it('sends no query params when no range is given', () => {
      svc.transactions().subscribe();
      const req = http.expectOne(r => r.url === `${api}/transactions`);
      expect(req.request.params.keys()).toEqual([]);
      req.flush([]);
    });

    it('sends from and to when both are given', () => {
      svc.transactions('2026-12-01', '2026-12-31').subscribe();
      const req = http.expectOne(r => r.url === `${api}/transactions`);
      expect(req.request.params.get('from')).toBe('2026-12-01');
      expect(req.request.params.get('to')).toBe('2026-12-31');
      req.flush([]);
    });

    it('sends only "to" when from is omitted', () => {
      svc.transactions(undefined, '2026-12-31').subscribe();
      const req = http.expectOne(r => r.url === `${api}/transactions`);
      expect(req.request.params.has('from')).toBeFalse();
      expect(req.request.params.get('to')).toBe('2026-12-31');
      req.flush([]);
    });

    const body: TransactionWrite = {
      type: 'expense', amount: 12.5, date: '2026-12-08', description: 'kawa', note: null, categoryId: null
    };

    it('create/update/delete use the right verbs and URLs', () => {
      svc.createTransaction(body).subscribe();
      let req = http.expectOne(`${api}/transactions`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(body);
      req.flush({});

      svc.updateTransaction(9, body).subscribe();
      req = http.expectOne(`${api}/transactions/9`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual(body);
      req.flush({});

      svc.deleteTransaction(9).subscribe();
      req = http.expectOne(`${api}/transactions/9`);
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
    });
  });

  it('summary passes the month as a query param', () => {
    svc.summary('2026-12').subscribe();
    const req = http.expectOne(r => r.url === `${api}/finance/summary`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('month')).toBe('2026-12');
    req.flush({});
  });
});

describe('finance helpers', () => {
  it('isoDate zero-pads month and day (local time)', () => {
    expect(isoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(isoDate(new Date(2026, 11, 31))).toBe('2026-12-31');
  });

  it('monthKey is YYYY-MM', () => {
    expect(monthKey(new Date(2026, 2, 17))).toBe('2026-03');
  });

  it('formatAmount uses pl-PL grouping (groups from 5 digits, ICU rule), 2 decimals and tolerates null', () => {
    const norm = (s: string) => s.replace(/[  ]/g, ' ');
    expect(norm(formatAmount(12345.5))).toBe('12 345,50');
    expect(formatAmount(0)).toBe('0,00');
    expect(formatAmount(null)).toBe('0,00');
    expect(formatAmount(undefined)).toBe('0,00');
  });

  it('formatWhole rounds to whole złoty', () => {
    const norm = (s: string) => s.replace(/[  ]/g, ' ');
    expect(norm(formatWhole(45000.4))).toBe('45 000');
    expect(norm(formatWhole(45000.6))).toBe('45 001');
    expect(formatWhole(null)).toBe('0');
  });
});
