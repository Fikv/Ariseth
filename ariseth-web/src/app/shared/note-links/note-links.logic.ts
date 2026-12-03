import { LinkedNote } from './note-links.service';

/** Day keys (yyyy-mm-dd) that have at least one note, limited to [from, to]. */
export function noteDayKeys(counts: Record<string, number> | null | undefined, from: string, to: string): Set<string> {
  const keys = new Set<string>();
  if (!counts) return keys;
  for (const [key, count] of Object.entries(counts)) {
    if (count > 0 && key >= from && key <= to) keys.add(key);
  }
  return keys;
}

/** Router target for a linked note: by id, or by path when the note row is gone. */
export function noteLinkQuery(note: Pick<LinkedNote, 'id' | 'path'>): Record<string, string> {
  return note.id != null ? { note: String(note.id) } : { path: note.path };
}
