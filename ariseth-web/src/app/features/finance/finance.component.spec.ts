import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { I18nService } from '../../core/i18n/i18n.service';
import { FinanceComponent } from './finance.component';
import {
  ExpenseCategory,
  FinanceService,
  FinanceSummary,
  Transaction
} from './finance.service';

const norm = (s: string) => s.replace(/[  ]/g, ' ');

function summary(over: Partial<FinanceSummary> = {}): FinanceSummary {
  return { month: '2026-12', spent: 0, income: 0, balance: 0, budgetTotal: 0, byCategory: [], daily: [], ...over };
}
function tx(over: Partial<Transaction>): Transaction {
  return {
    id: 1, type: 'expense', amount: 10, date: '2026-12-08', description: null, note: null,
    categoryId: null, category: null, ...over
  };
}
function cat(over: Partial<ExpenseCategory>): ExpenseCategory {
  return { id: 1, name: 'Jedzenie', color: '#E8A33D', icon: null, monthlyBudget: null, sortOrder: 0, ...over };
}

describe('FinanceComponent', () => {
  let fixture: ComponentFixture<FinanceComponent>;
  let c: FinanceComponent;
  let api: jasmine.SpyObj<FinanceService>;
  let i18n: I18nService;

  beforeEach(async () => {
    window.localStorage.removeItem('ariseth-lang');
    api = jasmine.createSpyObj<FinanceService>('FinanceService', [
      'summary', 'transactions', 'categories', 'createTransaction', 'updateTransaction',
      'deleteTransaction', 'createCategory', 'updateCategory', 'deleteCategory'
    ]);
    api.summary.and.returnValue(of(summary()));
    api.transactions.and.returnValue(of([]));
    api.categories.and.returnValue(of([]));
    api.createTransaction.and.returnValue(of(tx({})));
    api.updateTransaction.and.returnValue(of(tx({})));
    api.deleteTransaction.and.returnValue(of(undefined));
    api.updateCategory.and.returnValue(of(cat({})));
    api.deleteCategory.and.returnValue(of(undefined));
    api.createCategory.and.returnValue(of(cat({})));

    await TestBed.configureTestingModule({
      imports: [FinanceComponent],
      providers: [provideRouter([]), { provide: FinanceService, useValue: api }]
    }).compileComponents();

    fixture = TestBed.createComponent(FinanceComponent);
    c = fixture.componentInstance;
    i18n = TestBed.inject(I18nService);
    i18n.setLang('pl');
  });

  afterEach(() => window.localStorage.removeItem('ariseth-lang'));

  /** Pin "today" and the viewed month (Dec 2026, 31 days). */
  function pin(day = 10, monthIndex = 11, year = 2026) {
    c.today.set(new Date(year, monthIndex, day));
    c.month.set(new Date(year, monthIndex, 1));
  }

  it('should create and render', () => {
    fixture.detectChanges();
    expect(c).toBeTruthy();
    expect(c.loading()).toBeFalse();
  });

  describe('loading', () => {
    it('requests the viewed month, the previous month, the date range and categories', () => {
      c.month.set(new Date(2026, 0, 1));
      api.summary.calls.reset();
      api.transactions.calls.reset();
      c.load();
      expect(api.summary.calls.allArgs()).toEqual([['2026-01'], ['2025-12']]);
      expect(api.transactions).toHaveBeenCalledWith('2026-01-01', '2026-01-31');
    });

    it('tolerates a failing previous-month summary', () => {
      api.summary.and.callFake(m => (m === '2026-11' ? throwError(() => new Error('x')) : of(summary({ spent: 5 }))));
      c.month.set(new Date(2026, 11, 1));
      c.load();
      expect(c.error()).toBeFalse();
      expect(c.prevSummary()).toBeNull();
      expect(c.spent()).toBe(5);
    });

    it('sets error when the main request fails', () => {
      api.transactions.and.returnValue(throwError(() => new Error('boom')));
      c.load();
      expect(c.error()).toBeTrue();
      expect(c.loading()).toBeFalse();
    });

    it('shiftMonth moves across year boundaries and reloads', () => {
      c.month.set(new Date(2026, 11, 1));
      api.summary.calls.reset();
      c.shiftMonth(1);
      expect(c.monthKey()).toBe('2027-01');
      expect(api.summary).toHaveBeenCalledWith('2027-01');
      c.shiftMonth(-2);
      expect(c.monthKey()).toBe('2026-11');
    });
  });

  describe('KPIs', () => {
    it('spent/income/balance fall back to 0 / income-spent', () => {
      expect(c.spent()).toBe(0);
      c.summary.set(summary({ spent: 30, income: 100, balance: undefined as unknown as number }));
      expect(c.balance()).toBe(70);
    });

    it('budgetPct is spent/budget capped at 100, 0 without budget', () => {
      c.summary.set(summary({ spent: 250, budgetTotal: 1000 }));
      expect(c.budgetPct()).toBe(25);
      expect(c.overBudget()).toBeFalse();
      c.summary.set(summary({ spent: 1500, budgetTotal: 1000 }));
      expect(c.budgetPct()).toBe(100);
      expect(c.overBudget()).toBeTrue();
      c.summary.set(summary({ spent: 100, budgetTotal: 0 }));
      expect(c.budgetPct()).toBe(0);
      expect(c.overBudget()).toBeFalse();
    });

    it('daysInMonth handles Feb in a leap and non-leap year', () => {
      c.month.set(new Date(2028, 1, 1));
      expect(c.daysInMonth()).toBe(29);
      c.month.set(new Date(2026, 1, 1));
      expect(c.daysInMonth()).toBe(28);
    });

    it('current vs past month flags', () => {
      pin();
      expect(c.isCurrentMonth()).toBeTrue();
      expect(c.isPastMonth()).toBeFalse();
      c.month.set(new Date(2026, 10, 1));
      expect(c.isCurrentMonth()).toBeFalse();
      expect(c.isPastMonth()).toBeTrue();
    });

    it('incomeCount counts income transactions', () => {
      c.transactions.set([tx({ id: 1, type: 'income' }), tx({ id: 2 }), tx({ id: 3, type: 'income' })]);
      expect(c.incomeCount()).toBe(2);
    });
  });

  describe('perDay (remaining per day)', () => {
    it('current month: (budget - spent) / days left including today', () => {
      pin(10); // days left: 31 - 10 + 1 = 22
      c.summary.set(summary({ budgetTotal: 2200, spent: 0 }));
      expect(c.perDay()).toEqual({ value: 100, days: 22, kind: 'current' });
      c.summary.set(summary({ budgetTotal: 2200, spent: 1100 }));
      expect(c.perDay().value).toBe(50);
    });

    it('never goes negative when over budget', () => {
      pin(10);
      c.summary.set(summary({ budgetTotal: 100, spent: 500 }));
      expect(c.perDay().value).toBe(0);
    });

    it('future month: budget / days of that month', () => {
      pin(10);
      c.month.set(new Date(2027, 1, 1)); // Feb 2027 = 28 days
      c.summary.set(summary({ budgetTotal: 2800 }));
      expect(c.perDay()).toEqual({ value: 100, days: 28, kind: 'future' });
    });

    it('past month is closed; no budget → nobudget', () => {
      pin(10);
      c.month.set(new Date(2026, 10, 1));
      c.summary.set(summary({ budgetTotal: 1000 }));
      expect(c.perDay().kind).toBe('closed');
      c.month.set(new Date(2026, 11, 1));
      c.summary.set(summary({ budgetTotal: 0 }));
      expect(c.perDay().kind).toBe('nobudget');
    });
  });

  describe('delta vs previous month', () => {
    it('is null without previous data or with a zero base', () => {
      pin();
      expect(c.delta()).toBeNull();
      c.prevSummary.set(summary({ spent: 0 }));
      expect(c.delta()).toBeNull();
    });

    it('past/future month compares to the full previous month', () => {
      pin(10);
      c.month.set(new Date(2026, 10, 1)); // viewing November (past)
      c.summary.set(summary({ spent: 150 }));
      c.prevSummary.set(summary({ spent: 100 }));
      const d = c.delta()!;
      expect(d.pct).toBe(50);
      expect(d.text).toBe('+50%');
      expect(d.toDate).toBeFalse();
    });

    it('current month compares to the same day-of-month window of the previous month', () => {
      pin(3);
      c.summary.set(summary({ spent: 50 }));
      c.prevSummary.set(summary({
        spent: 9999,
        daily: [
          { date: '2026-11-01', spent: 40 },
          { date: '2026-11-03', spent: 60 },
          { date: '2026-11-04', spent: 1000 }
        ]
      }));
      const d = c.delta()!;
      expect(d.toDate).toBeTrue();
      expect(d.pct).toBe(-50); // 50 vs 100
      expect(d.text).toBe('−50%');
    });
  });

  describe('daily chart', () => {
    it('has one bar per day with past/today/future state and label flags', () => {
      pin(10);
      c.summary.set(summary({ daily: [{ date: '2026-12-02', spent: 40 }] }));
      const { bars } = c.chart();
      expect(bars.length).toBe(31);
      expect(bars[0].state).toBe('past');
      expect(bars[9].state).toBe('today');
      expect(bars[10].state).toBe('future');
      expect(bars.filter(b => b.label).map(b => b.day)).toEqual([1, 5, 10, 15, 20, 25, 30, 31]);
      expect(bars[1].spent).toBe(40);
      expect(bars[2].spent).toBe(0);
    });

    it('scales the tallest bar to at most 100% and returns ticks that cover the peak', () => {
      pin(10);
      c.summary.set(summary({ daily: [{ date: '2026-12-02', spent: 80 }, { date: '2026-12-03', spent: 20 }] }));
      const ch = c.chart();
      const max = Math.max(...ch.bars.map(b => b.pct));
      expect(max).toBeLessThanOrEqual(100);
      expect(max).toBeGreaterThan(50);
      expect(ch.ticks.length).toBeGreaterThan(0);
      expect(ch.ticks[ch.ticks.length - 1].pct).toBeCloseTo(100, 5);
      expect(ch.pacePct).toBeNull(); // no budget
    });

    it('draws a budget pace line when a budget exists', () => {
      pin(10);
      c.summary.set(summary({ budgetTotal: 3100, daily: [{ date: '2026-12-02', spent: 50 }] }));
      expect(c.pace()).toBe(100);
      const ch = c.chart();
      expect(ch.pacePct).not.toBeNull();
      expect(ch.pacePct!).toBeGreaterThan(0);
      expect(ch.pacePct!).toBeLessThanOrEqual(100);
    });

    it('an empty month does not divide by zero', () => {
      pin(10);
      const ch = c.chart();
      expect(ch.bars.every(b => b.pct === 0)).toBeTrue();
      expect(ch.ticks.length).toBeGreaterThan(0);
    });
  });

  describe('category rows', () => {
    it('are sorted by sortOrder then id, with spent/budget/over', () => {
      c.categories.set([
        cat({ id: 3, name: 'C', sortOrder: 1 }),
        cat({ id: 2, name: 'B', sortOrder: 0, monthlyBudget: 100 }),
        cat({ id: 1, name: 'A', sortOrder: 0 })
      ]);
      c.summary.set(summary({
        byCategory: [{ categoryId: 2, name: 'B', color: '#000', spent: 150, budget: 100 }]
      }));
      const rows = c.categoryRows();
      expect(rows.map(r => r.name)).toEqual(['A', 'B', 'C']);
      const b = rows[1];
      expect(b.spent).toBe(150);
      expect(b.pct).toBe(100);
      expect(b.over).toBeTrue();
      expect(rows[0].over).toBeFalse();
      expect(rows[0].pct).toBe(0);
    });

    it('appends an uncategorised row only when something is spent without a category', () => {
      c.categories.set([cat({ id: 1 })]);
      c.summary.set(summary());
      expect(c.categoryRows().length).toBe(1);
      c.summary.set(summary({ byCategory: [{ categoryId: null, name: 'x', color: '#000', spent: 12, budget: null }] }));
      const rows = c.categoryRows();
      expect(rows.length).toBe(2);
      expect(rows[1].key).toBe('none');
      expect(rows[1].spent).toBe(12);
      expect(c.isNone(rows[1])).toBeTrue();
    });
  });

  describe('transaction filtering and grouping', () => {
    beforeEach(() => {
      pin(8);
      c.transactions.set([
        tx({ id: 4, date: '2026-12-08', amount: 20, description: 'Kawa', categoryId: 1, category: { id: 1, name: 'Jedzenie', color: '#000' } }),
        tx({ id: 3, date: '2026-12-08', type: 'income', amount: 100, description: 'Premia' }),
        tx({ id: 2, date: '2026-12-07', amount: 5, note: 'bilet' , categoryId: 2, category: { id: 2, name: 'Transport', color: '#000' } }),
        tx({ id: 1, date: '2026-12-01', amount: 1 })
      ]);
    });

    it('filters by type tab', () => {
      c.setTab('income');
      expect(c.filtered().map(t => t.id)).toEqual([3]);
      c.setTab('expense');
      expect(c.filtered().map(t => t.id)).toEqual([4, 2, 1]);
      c.setTab('all');
      expect(c.filtered().length).toBe(4);
    });

    it('filters by category id and by "none"', () => {
      c.onCategorySelect('2');
      expect(c.filtered().map(t => t.id)).toEqual([2]);
      c.onCategorySelect('none');
      expect(c.filtered().map(t => t.id)).toEqual([3, 1]);
      c.onCategorySelect('');
      expect(c.filtered().length).toBe(4);
      expect(c.catFilterValue()).toBe('');
    });

    it('searches description, note and category name case-insensitively', () => {
      c.search.set('  KAWA ');
      expect(c.filtered().map(t => t.id)).toEqual([4]);
      c.search.set('bilet');
      expect(c.filtered().map(t => t.id)).toEqual([2]);
      c.search.set('transport');
      expect(c.filtered().map(t => t.id)).toEqual([2]);
    });

    it('toggleCategoryFilter toggles, and is disabled in manage mode', () => {
      c.toggleCategoryFilter(1);
      expect(c.catFilter()).toBe(1);
      c.toggleCategoryFilter(1);
      expect(c.catFilter()).toBeNull();
      c.manage.set(true);
      c.toggleCategoryFilter(1);
      expect(c.catFilter()).toBeNull();
    });

    it('groups by day keeping order, with signed day totals (income +, expense −)', () => {
      const g = c.groups();
      expect(g.map(x => x.date)).toEqual(['2026-12-08', '2026-12-07', '2026-12-01']);
      expect(g[0].items.length).toBe(2);
      expect(g[0].total).toBe(80); // +100 - 20
      expect(g[1].total).toBe(-5);
    });

    it('labels today and yesterday, otherwise weekday', () => {
      const labels = c.groups().map(g => g.label);
      expect(labels[0].startsWith('Dzisiaj') || labels[0].toLowerCase().startsWith('dzi')).toBeTrue();
      expect(labels[1].toLowerCase().startsWith('wczoraj')).toBeTrue();
      expect(labels[2]).toContain('·');
      expect(labels[2].toLowerCase()).not.toContain('wczoraj');
    });

    it('filterName resolves the active category name', () => {
      c.categories.set([cat({ id: 2, name: 'Transport' })]);
      c.summary.set(summary());
      expect(c.filterName()).toBeNull();
      c.catFilter.set(2);
      expect(c.filterName()).toBe('Transport');
    });
  });

  describe('formatting', () => {
    it('signed / signedTotal use pl-PL amounts and the unicode minus', () => {
      expect(norm(c.signed(tx({ type: 'income', amount: 12345.5 })))).toBe('+12 345,50');
      expect(norm(c.signed(tx({ type: 'expense', amount: 5 })))).toBe('−5,00');
      expect(c.signedTotal(0)).toBe('0,00');
      expect(c.signedTotal(-12)).toBe('−12,00');
      expect(c.signedTotal(12)).toBe('+12,00');
    });

    it('monthLabel is localized and capitalised', () => {
      c.month.set(new Date(2026, 11, 1));
      expect(c.monthLabel()).toBe('Grudzień 2026');
      i18n.setLang('en');
      expect(c.monthLabel()).toBe('December 2026');
    });
  });

  describe('transaction save', () => {
    it('rejects invalid amounts without calling the API', () => {
      pin();
      for (const bad of ['', '0', '-3', 'abc']) {
        c.openAdd('expense');
        c.patchDialog({ amount: bad });
        c.saveDialog();
        expect(c.dialogError()).toBe('amount');
      }
      expect(api.createTransaction).not.toHaveBeenCalled();
    });

    it('accepts comma decimals and spaces, trims text, and closes the dialog', () => {
      pin(8);
      c.openAdd('expense');
      c.patchDialog({ amount: '1 234,567', description: '  kawa ', note: '   ', categoryId: 2, date: '2026-12-08' });
      c.saveDialog();
      expect(api.createTransaction).toHaveBeenCalledWith({
        type: 'expense', amount: 1234.57, date: '2026-12-08', description: 'kawa', note: null, categoryId: 2
      });
      expect(c.dialog()).toBeNull();
    });

    it('edit uses update with the id', () => {
      pin(8);
      c.openEdit(tx({ id: 42, amount: 12.5, description: 'x' }));
      expect(c.dialog()!.amount).toBe('12,50');
      c.saveDialog();
      expect(api.updateTransaction).toHaveBeenCalled();
      expect(api.updateTransaction.calls.mostRecent().args[0]).toBe(42);
      expect(api.updateTransaction.calls.mostRecent().args[1].amount).toBe(12.5);
    });

    it('shows a save error and re-enables the form on API failure', () => {
      pin();
      api.createTransaction.and.returnValue(throwError(() => new Error('x')));
      c.openAdd('income');
      c.patchDialog({ amount: '5' });
      c.saveDialog();
      expect(c.dialogError()).toBe('save');
      expect(c.dialogBusy()).toBeFalse();
      expect(c.dialog()).not.toBeNull();
    });

    it('jumps to the month of a saved entry from another month', () => {
      pin(8);
      c.openAdd('expense');
      c.patchDialog({ amount: '5', date: '2027-02-03' });
      c.saveDialog();
      expect(c.monthKey()).toBe('2027-02');
    });

    it('new entries default to the 1st when viewing another month', () => {
      pin(8);
      c.month.set(new Date(2026, 5, 1));
      c.openAdd('expense');
      expect(c.dialog()!.date).toBe('2026-06-01');
    });
  });

  describe('quick entry', () => {
    it('flags an error on bad amount and keeps type/category/date after success', () => {
      pin(8);
      c.patchQuick({ amount: '' });
      c.submitQuick();
      expect(c.quickError()).toBeTrue();
      expect(api.createTransaction).not.toHaveBeenCalled();

      c.patchQuick({ amount: '9,99', description: 'x', categoryId: 3 });
      expect(c.quickError()).toBeFalse();
      c.submitQuick();
      expect(api.createTransaction).toHaveBeenCalled();
      expect(c.quick().amount).toBe('');
      expect(c.quick().description).toBe('');
      expect(c.quick().categoryId).toBe(3);
    });
  });

  describe('delete', () => {
    it('removes optimistically, calls API and reloads', () => {
      c.transactions.set([tx({ id: 1 }), tx({ id: 2 })]);
      api.transactions.calls.reset();
      c.confirmDelete(1);
      expect(api.deleteTransaction).toHaveBeenCalledWith(1);
      expect(api.transactions).toHaveBeenCalled(); // reload
    });

    it('deleteCategory clears an active filter on that category', () => {
      c.categories.set([cat({ id: 5 })]);
      c.catFilter.set(5);
      c.deleteCategory(5);
      expect(c.catFilter()).toBeNull();
      expect(api.deleteCategory).toHaveBeenCalledWith(5);
    });

    it('escape closes dialog and pending states', () => {
      c.openAdd();
      c.askDelete(3);
      c.onEscape();
      expect(c.dialog()).toBeNull();
      expect(c.pendingDelete()).toBeNull();
    });
  });

  describe('category budgets', () => {
    beforeEach(() => api.categories.and.callFake(() => of(c.categories())));
    const rowFor = (cat_: ExpenseCategory) => c.categoryRows().find(r => r.id === cat_.id)!;

    it('empty or zero draft clears the budget (null), valid draft sets it', () => {
      const k = cat({ id: 1, monthlyBudget: 300 });
      c.categories.set([k]);
      c.summary.set(summary());
      c.startBudgetEdit(rowFor(k), new Event('click'));
      expect(c.budgetDraft()).toBe('300');
      c.budgetDraft.set('');
      c.commitBudget(k);
      expect(api.updateCategory.calls.mostRecent().args[1].monthlyBudget).toBeNull();

      c.startBudgetEdit(rowFor(k), new Event('click'));
      c.budgetDraft.set('450,5');
      c.commitBudget(k);
      expect(api.updateCategory.calls.mostRecent().args[1].monthlyBudget).toBe(450.5);
    });

    it('does nothing for an unchanged or unparsable draft', () => {
      const k = cat({ id: 1, monthlyBudget: 300 });
      c.categories.set([k]);
      c.summary.set(summary());
      c.startBudgetEdit(rowFor(k), new Event('click'));
      c.budgetDraft.set('300');
      c.commitBudget(k);
      c.startBudgetEdit(rowFor(k), new Event('click'));
      c.budgetDraft.set('abc');
      c.commitBudget(k);
      expect(api.updateCategory).not.toHaveBeenCalled();
    });

    it('rename ignores blank/same names; recolor ignores same colour (case-insensitive)', () => {
      const k = cat({ id: 1, name: 'A', color: '#AABBCC' });
      c.renameCategory(k, '  ');
      c.renameCategory(k, 'A');
      c.recolorCategory(k, '#aabbcc');
      expect(api.updateCategory).not.toHaveBeenCalled();
      c.renameCategory(k, 'B');
      expect(api.updateCategory.calls.mostRecent().args[1].name).toBe('B');
    });

    it('addCategory appends after the highest sortOrder and falls back to the default name', () => {
      c.categories.set([cat({ id: 1, sortOrder: 4 }), cat({ id: 2, sortOrder: 1 })]);
      c.addCategory();
      const arg = api.createCategory.calls.mostRecent().args[0];
      expect(arg.sortOrder).toBe(5);
      expect(arg.name).toBe(i18n.t('fin.cat.newName'));
    });
  });
});
