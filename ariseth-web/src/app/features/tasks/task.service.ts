import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../environments/environment';

export type TaskStatus = 'todo' | 'progress' | 'done';

export interface TaskCategoryRef {
  id: number;
  name: string;
  color: string;
  icon: string;
}

export interface TaskDto {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: string;
  tag: string | null;
  dueDate: string | null;
  sortOrder: number;
  progress: number;
  startsAt: string | null;
  endsAt: string | null;
  categoryId?: number | null;
  category?: TaskCategoryRef | null;
  noteCount?: number;
  createdTimestamp?: string;
  updatedTimestamp?: string;
}

export interface TaskWrite {
  title?: string;
  description?: string | null;
  status?: TaskStatus | string;
  priority?: string;
  tag?: string | null;
  dueDate?: string | null;
  sortOrder?: number;
  startsAt?: string | null;
  endsAt?: string | null;
  categoryId?: number | null;
}

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/tasks`;

  list(): Observable<TaskDto[]> {
    return this.http.get<TaskDto[]>(this.base);
  }

  openCount(): Observable<number> {
    return this.http.get<{ count: number }>(`${this.base}/open-count`).pipe(map(r => r.count));
  }

  create(body: TaskWrite): Observable<TaskDto> {
    return this.http.post<TaskDto>(this.base, body);
  }

  update(id: number, body: TaskWrite): Observable<TaskDto> {
    return this.http.put<TaskDto>(`${this.base}/${id}`, body);
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
