import { HttpClient, HttpParams } from '@angular/common/http';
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
  /** Dropbox revision of the stored body; sent back as `baseRev` when saving. */
  dropboxRev: string | null;
}

/** Body of a 409 from `PUT /notes/{id}`: the note changed in Dropbox since it was loaded. */
export interface NoteConflict {
  message: string;
  remoteBody: string;
  remoteRev: string;
}

export interface NoteCreate {
  /** Full stored folder path (e.g. `/DropsyncFiles/V1`); blank = Dropbox root. */
  folder: string;
  /** File name without `.md`. */
  name: string;
  body: string;
}

/** Tasks and planner days a note is attached to. */
export interface NoteLinks {
  tasks: { id: number; title: string; dueDate: string | null }[];
  /** `yyyy-mm-dd` dates. */
  days: string[];
}

export interface FolderSummary {
  name: string;
  /** Full stored path, e.g. `/DropsyncFiles/V1/TECH`. */
  path: string;
  /** Notes in this folder and all sub-folders. */
  noteCount: number;
}

export interface NoteTreeLevel {
  /** Dropbox root path, e.g. `/DropsyncFiles`. */
  root: string;
  /** Folder this level belongs to (empty for the root). */
  folder: string;
  folders: FolderSummary[];
  notes: NoteSummary[];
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
  /** Token has `files.content.write`; false for connections made before editing existed. */
  canWrite: boolean;
}

export interface DropboxConfig {
  configured: boolean;
  appKey: string;
  hasSecret: boolean;
  rootPath: string;
  redirectUri: string;
  source: string;
}

export interface DropboxConfigWrite {
  appKey: string;
  appSecret?: string;
  rootPath?: string;
  redirectUri?: string;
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

  /** One level of the folder tree; omit `folder` for the root. */
  tree(folder?: string): Observable<NoteTreeLevel> {
    const params = folder ? new HttpParams().set('folder', folder) : undefined;
    return this.http.get<NoteTreeLevel>(`${this.notesBase}/tree`, { params });
  }

  search(q: string, limit = 100): Observable<NoteSummary[]> {
    const params = new HttpParams().set('q', q).set('limit', limit);
    return this.http.get<NoteSummary[]>(`${this.notesBase}/search`, { params });
  }

  /** Resolves a wikilink target (without `|alias` / `#heading`); 404 when not found. */
  resolve(target: string): Observable<NoteSummary> {
    const params = new HttpParams().set('target', target);
    return this.http.get<NoteSummary>(`${this.notesBase}/resolve`, { params });
  }

  /** Deletes every imported note. */
  clear(): Observable<{ deleted: number }> {
    return this.http.delete<{ deleted: number }>(this.notesBase);
  }

  get(id: number): Observable<NoteDetail> {
    return this.http.get<NoteDetail>(`${this.notesBase}/${id}`);
  }

  /** Saves the body to Dropbox; 409 with {@link NoteConflict} when the remote changed, 403 without write scope. */
  update(id: number, body: string, baseRev: string | null): Observable<NoteDetail> {
    return this.http.put<NoteDetail>(`${this.notesBase}/${id}`, { body, baseRev });
  }

  /** Creates `<folder>/<name>.md` in Dropbox (auto-renamed on collision). */
  create(req: NoteCreate): Observable<NoteDetail> {
    return this.http.post<NoteDetail>(this.notesBase, req);
  }

  links(id: number): Observable<NoteLinks> {
    return this.http.get<NoteLinks>(`${this.notesBase}/${id}/links`);
  }

  dropboxStatus(): Observable<DropboxStatus> {
    return this.http.get<DropboxStatus>(`${this.dropboxBase}/status`);
  }

  dropboxConfig(): Observable<DropboxConfig> {
    return this.http.get<DropboxConfig>(`${this.dropboxBase}/config`);
  }

  saveDropboxConfig(body: DropboxConfigWrite): Observable<DropboxConfig> {
    return this.http.put<DropboxConfig>(`${this.dropboxBase}/config`, body);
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
