import type { NoteConflict } from '../note.service';

/** Suffix of the copy saved when the user keeps their version after a conflict. */
export const COPY_SUFFIX = ' (Ariseth copy)';

function trimSlash(p: string): string {
  return p.replace(/\/+$/, '');
}

/** Textareas normalise line breaks to `\n`; compare and edit in that form. */
export function normalizeEol(text: string | null | undefined): string {
  return (text ?? '').replace(/\r\n?/g, '\n');
}

/** True when the draft differs from the saved body (ignoring CRLF vs LF). */
export function isDirty(original: string | null | undefined, draft: string): boolean {
  return normalizeEol(original) !== normalizeEol(draft);
}

/** Body to upload: keeps the file's original CRLF line endings if it used them. */
export function bodyForSave(draft: string, original: string | null | undefined): string {
  const lf = normalizeEol(draft);
  return (original ?? '').includes('\r\n') ? lf.replace(/\n/g, '\r\n') : lf;
}

/** File name without folder and `.md`: `/Drop/V1/Plan.md` → `Plan`. */
export function noteBaseName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  return file.replace(/\.md$/i, '');
}

/**
 * Full stored folder of a note, as `POST /notes` expects it: `/Drop/V1/Plan.md` → `/Drop/V1`.
 * Notes directly in the Dropbox root give `''` (= root).
 */
export function noteFolder(path: string, root: string): string {
  const i = path.lastIndexOf('/');
  const dir = i <= 0 ? '' : path.slice(0, i);
  return trimSlash(dir) === trimSlash(root) ? '' : dir;
}

/** Name for the conflict copy: `Plan` → `Plan (Ariseth copy)`; never stacks the suffix twice. */
export function copyName(path: string): string {
  const base = noteBaseName(path);
  return base.endsWith(COPY_SUFFIX) ? base : base + COPY_SUFFIX;
}

export type NameCheck = { ok: true; name: string } | { ok: false; reason: 'empty' | 'invalid' };

/** Validates a new note name: trims, drops a typed `.md`, rejects path separators and reserved chars. */
export function checkNoteName(raw: string): NameCheck {
  const name = raw.trim().replace(/\.md$/i, '').trim();
  if (!name) return { ok: false, reason: 'empty' };
  if (/[\\/:*?"<>|]/.test(name) || name === '.' || name === '..' || name.startsWith('.')) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, name };
}

/** Starting body for a new note. */
export function newNoteBody(name: string): string {
  return `# ${name}\n\n`;
}

/** Extracts the conflict payload from an HTTP error, or `null` if it is not a usable 409. */
export function asConflict(err: unknown): NoteConflict | null {
  const e = err as { status?: number; error?: Partial<NoteConflict> } | null;
  if (e?.status !== 409 || !e.error || typeof e.error.remoteBody !== 'string') return null;
  return {
    message: e.error.message ?? '',
    remoteBody: e.error.remoteBody,
    remoteRev: e.error.remoteRev ?? ''
  };
}

/** Result of an editor keystroke transform: the new value and caret position. */
export interface TextEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Tab key: replaces the selection with two spaces and puts the caret after them. */
export function insertIndent(value: string, start: number, end: number, indent = '  '): TextEdit {
  const next = value.slice(0, start) + indent + value.slice(end);
  const caret = start + indent.length;
  return { value: next, selectionStart: caret, selectionEnd: caret };
}

export type DeepLink = { kind: 'note'; id: number } | { kind: 'path'; path: string } | null;

/** Reads `?note=<id>` (wins) or `?path=<path>` from the Notes URL. */
export function parseDeepLink(params: { get(name: string): string | null }): DeepLink {
  const id = Number(params.get('note'));
  if (Number.isInteger(id) && id > 0) return { kind: 'note', id };
  const path = params.get('path')?.trim();
  return path ? { kind: 'path', path } : null;
}

/** Case-insensitive, Unicode-normalised path equality (search fallback for `?path=`). */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => '/' + p.normalize('NFC').replace(/^\/+/, '').toLowerCase();
  return norm(a) === norm(b) || norm(a).endsWith(norm(b));
}
