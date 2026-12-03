import { HttpClient } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { TaskCategory, TaskCategoryWrite } from './task-category.model';
import { sortCategories } from './task-categories.logic';

/** Signal cache of the user's task categories. Loads lazily, browser only. */
@Injectable({ providedIn: 'root' })
export class TaskCategoriesService {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly base = `${environment.apiUrl}/task-categories`;
  private readonly state = signal<TaskCategory[]>([]);
  private loadedOnce = false;
  private inFlight = false;

  readonly categories = computed(() => sortCategories(this.state()));
  readonly loaded = signal(false);
  readonly byId = computed(() => new Map(this.state().map(c => [c.id, c])));

  /** Loads once per session; call from components that need categories. */
  ensureLoaded(): void {
    if (this.loadedOnce || this.inFlight) return;
    this.refresh();
  }

  refresh(): void {
    if (!this.isBrowser) return;
    this.inFlight = true;
    this.http.get<TaskCategory[]>(this.base).subscribe({
      next: list => {
        this.state.set(list ?? []);
        this.loadedOnce = true;
        this.inFlight = false;
        this.loaded.set(true);
      },
      error: () => {
        this.inFlight = false;
      }
    });
  }

  get(id: number | null | undefined): TaskCategory | null {
    return id == null ? null : this.byId().get(id) ?? null;
  }

  create(body: TaskCategoryWrite): Observable<TaskCategory> {
    return this.http.post<TaskCategory>(this.base, body).pipe(
      tap(created => this.state.update(list => [...list, created]))
    );
  }

  update(id: number, body: TaskCategoryWrite): Observable<TaskCategory> {
    return this.http.put<TaskCategory>(`${this.base}/${id}`, body).pipe(
      tap(updated => this.state.update(list => list.map(c => (c.id === id ? { ...c, ...updated } : c))))
    );
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`).pipe(
      tap(() => this.state.update(list => list.filter(c => c.id !== id)))
    );
  }

  /** Local optimistic patch (e.g. sortOrder during reorder, task counts). */
  patchLocal(id: number, patch: Partial<TaskCategory>): void {
    this.state.update(list => list.map(c => (c.id === id ? { ...c, ...patch } : c)));
  }
}
