import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

/** A note linked to a task or day. id is null when the linked file is gone. */
export interface LinkedNote {
  id: number | null;
  path: string;
  title: string;
  auto: boolean;
  missing: boolean;
}

export interface NoteHit {
  id: number;
  path: string;
  title: string;
}

export type NoteLinkTarget = { kind: 'task'; taskId: number } | { kind: 'day'; date: string };

/** Small client for note↔task / note↔day links (separate from features/notes NoteService). */
@Injectable({ providedIn: 'root' })
export class NoteLinksService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  private url(target: NoteLinkTarget): string {
    return target.kind === 'task'
      ? `${this.api}/tasks/${target.taskId}/notes`
      : `${this.api}/days/${target.date}/notes`;
  }

  list(target: NoteLinkTarget): Observable<LinkedNote[]> {
    return this.http.get<LinkedNote[]>(this.url(target));
  }

  attach(target: NoteLinkTarget, noteId: number): Observable<LinkedNote[]> {
    return this.http.post<LinkedNote[]>(this.url(target), { noteId });
  }

  detach(target: NoteLinkTarget, path: string): Observable<LinkedNote[]> {
    return this.http.delete<LinkedNote[]>(this.url(target), { params: new HttpParams().set('path', path) });
  }

  search(q: string, limit = 20): Observable<NoteHit[]> {
    const params = new HttpParams().set('q', q).set('limit', limit);
    return this.http.get<NoteHit[]>(`${this.api}/notes/search`, { params });
  }

  /** {"2026-12-03": 2, ...} – note counts per day (incl. auto daily notes). */
  dayCounts(from: string, to: string): Observable<Record<string, number>> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<Record<string, number>>(`${this.api}/days/notes`, { params });
  }
}
