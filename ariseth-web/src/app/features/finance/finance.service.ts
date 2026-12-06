import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';

export type TransactionType = 'expense' | 'income';

export interface ExpenseCategory {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  monthlyBudget: number | null;
  sortOrder: number;
}

export interface ExpenseCategoryWrite {
  name: string;
  color: string;
  icon?: string | null;
  monthlyBudget?: number | null;
  sortOrder?: number;
}

export interface TransactionCategoryRef {
  id: number;
  name: string;
  color: string;
}

export interface Transaction {
  id: number;
  type: TransactionType;
  amount: number;
  date: string;
  description: string | null;
  note: string | null;
  categoryId: number | null;
  category: TransactionCategoryRef | null;
  createdTimestamp?: string;
}

export interface TransactionWrite {
  type: TransactionType;
  amount: number;
  date: string;
  description: string | null;
  note: string | null;
  categoryId: number | null;
}

export interface CategorySpend {
  categoryId: number | null;
  name: string;
  color: string;
  spent: number;
  budget: number | null;
}

export interface DailySpend {
  date: string;
  spent: number;
}

export interface FinanceSummary {
  month: string;
  spent: number;
  income: number;
  balance: number;
  budgetTotal: number;
  byCategory: CategorySpend[];
  daily: DailySpend[];
}

@Injectable({ providedIn: 'root' })
export class FinanceService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  categories(): Observable<ExpenseCategory[]> {
    return this.http.get<ExpenseCategory[]>(`${this.api}/expense-categories`).pipe(map(list => list.map(normalizeCategory)));
  }

  createCategory(body: ExpenseCategoryWrite): Observable<ExpenseCategory> {
    return this.http.post<ExpenseCategory>(`${this.api}/expense-categories`, body).pipe(map(normalizeCategory));
  }

  /**
   * Backend PUT semantics: monthlyBudget null/absent = "unchanged", -1 = clear.
   * Callers pass the desired state (null = no budget); this maps null → -1.
   */
  updateCategory(id: number, body: ExpenseCategoryWrite): Observable<ExpenseCategory> {
    const payload = { ...body, monthlyBudget: body.monthlyBudget == null ? -1 : body.monthlyBudget };
    return this.http.put<ExpenseCategory>(`${this.api}/expense-categories/${id}`, payload).pipe(map(normalizeCategory));
  }

  deleteCategory(id: number): Observable<void> {
    return this.http.delete<void>(`${this.api}/expense-categories/${id}`);
  }

  transactions(from?: string, to?: string): Observable<Transaction[]> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<Transaction[]>(`${this.api}/transactions`, { params });
  }

  createTransaction(body: TransactionWrite): Observable<Transaction> {
    return this.http.post<Transaction>(`${this.api}/transactions`, body);
  }

  /** Full replace: every field is sent; categoryId null clears the category. */
  updateTransaction(id: number, body: TransactionWrite): Observable<Transaction> {
    return this.http.put<Transaction>(`${this.api}/transactions/${id}`, body);
  }

  deleteTransaction(id: number): Observable<void> {
    return this.http.delete<void>(`${this.api}/transactions/${id}`);
  }

  /** month = YYYY-MM */
  summary(month: string): Observable<FinanceSummary> {
    return this.http.get<FinanceSummary>(`${this.api}/finance/summary`, { params: { month } });
  }
}

/** Defensive: treat a non-positive budget (e.g. the -1 "clear" sentinel) as no budget; icon may be null. */
function normalizeCategory(c: ExpenseCategory): ExpenseCategory {
  return { ...c, icon: c.icon ?? null, monthlyBudget: c.monthlyBudget != null && c.monthlyBudget > 0 ? c.monthlyBudget : null };
}

/** Shared helpers (also used by the Home "this month" card). */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const PLN = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PLN0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });

/** "1 234,56" (no currency suffix; templates add "zł"). */
export function formatAmount(v: number | null | undefined): string {
  return PLN.format(v ?? 0);
}

/** "4 500" — whole złoty, for budgets. */
export function formatWhole(v: number | null | undefined): string {
  return PLN0.format(Math.round(v ?? 0));
}
