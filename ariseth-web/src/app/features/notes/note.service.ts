import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface NoteSummary {
  id: number;
  path: string;
  title: string;
  tags: string | null;
  dropboxModified: string | null;
  updatedTimestamp: string;
}

export interface NoteDetail extends NoteSummary {
  body: string;
  createdTimestamp: string;
}

export interface DropboxStatus {
  configured: boolean;
  connected: boolean;
  rootPath: string;
  accountId: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  noteCount: number;
}

export interface DropboxSyncResult {
  upserted: number;
  skipped: number;
  noteCount: number;
  message: string;
}

@Injectable({ providedIn: 'root' })
export class NoteService {
  private readonly http = inject(HttpClient);
  private readonly notesBase = `${environment.apiUrl}/notes`;
  private readonly dropboxBase = `${environment.apiUrl}/integrations/dropbox`;

  list(): Observable<NoteSummary[]> {
    return this.http.get<NoteSummary[]>(this.notesBase);
  }

  get(id: number): Observable<NoteDetail> {
    return this.http.get<NoteDetail>(`${this.notesBase}/${id}`);
  }

  dropboxStatus(): Observable<DropboxStatus> {
    return this.http.get<DropboxStatus>(`${this.dropboxBase}/status`);
  }

  authorizeUrl(): Observable<{ url: string }> {
    return this.http.get<{ url: string }>(`${this.dropboxBase}/authorize`);
  }

  sync(): Observable<DropboxSyncResult> {
    return this.http.post<DropboxSyncResult>(`${this.dropboxBase}/sync`, {});
  }

  disconnect(): Observable<void> {
    return this.http.delete<void>(this.dropboxBase);
  }
}
