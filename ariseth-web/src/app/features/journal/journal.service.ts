import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface JournalListItem {
  date: string;
  noteId: number | null;
  mood: number | null;
  energy: number | null;
  tags: string[];
  excerpt: string;
  wordCount: number;
}

export interface JournalEntry {
  date: string;
  noteId: number | null;
  /** Dropbox revision of the note; sent back as `baseRev`. */
  rev: string | null;
  mood: number | null;
  energy: number | null;
  tags: string[];
  gratitude: string[];
  body: string;
}

export interface JournalWrite {
  mood: number | null;
  energy: number | null;
  tags: string[];
  gratitude: string[];
  body: string;
  baseRev: string | null;
}

export interface JournalStats {
  streak: number;
  longestStreak: number;
  total: number;
  moodSeries: { date: string; mood: number | null }[];
}

/** Folder inside the Obsidian vault where entries live. */
export const JOURNAL_FOLDER = 'Dziennik';

export function journalPath(date: string): string {
  return `${JOURNAL_FOLDER}/${date}.md`;
}

@Injectable({ providedIn: 'root' })
export class JournalService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/journal`;

  list(from?: string, to?: string): Observable<JournalListItem[]> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    return this.http.get<JournalListItem[]>(this.base, { params });
  }

  get(date: string): Observable<JournalEntry> {
    return this.http.get<JournalEntry>(`${this.base}/${date}`);
  }

  save(date: string, body: JournalWrite): Observable<JournalEntry> {
    return this.http.put<JournalEntry>(`${this.base}/${date}`, body);
  }

  stats(): Observable<JournalStats> {
    return this.http.get<JournalStats>(`${this.base}/stats`);
  }
}

/** True when the error says the Obsidian/Dropbox vault is not connected (409/412 `{error:'vault_not_connected'}`). */
export function isVaultNotConnected(err: unknown): boolean {
  const e = err as { status?: number; error?: { error?: string } | null } | null;
  return (e?.status === 409 || e?.status === 412) && e?.error?.error === 'vault_not_connected';
}

/** 403 from the backend: the Dropbox connection has no write scope (connected before editing existed). */
export function isNoWritePermission(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 403;
}

/** Normalises a server entry (arrays may be missing on an empty entry). */
export function normalizeEntry(e: JournalEntry): JournalEntry {
  return {
    ...e,
    mood: e.mood ?? null,
    energy: e.energy ?? null,
    rev: e.rev ?? null,
    noteId: e.noteId ?? null,
    tags: e.tags ?? [],
    gratitude: e.gratitude ?? [],
    body: e.body ?? ''
  };
}
