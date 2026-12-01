import type { FolderSummary, NoteSummary, NoteTreeLevel } from '../note.service';

/** One loaded folder level. Keyed by the folder's full path; the root level uses the key `''`. */
export interface TreeLevel {
  folders: FolderSummary[];
  notes: NoteSummary[];
}

export type TreeRow =
  | {
      kind: 'folder';
      key: string;
      folder: FolderSummary;
      depth: number;
      expanded: boolean;
      loading: boolean;
    }
  | { kind: 'note'; key: string; note: NoteSummary; depth: number };

const collator = new Intl.Collator('pl', { sensitivity: 'base', numeric: true });

/** Copies a level from the API, re-sorted with Polish collation (folders and notes separately). */
export function sortLevel(level: Pick<NoteTreeLevel, 'folders' | 'notes'>): TreeLevel {
  return {
    folders: [...(level.folders ?? [])].sort((a, b) => collator.compare(a.name, b.name)),
    notes: [...(level.notes ?? [])].sort((a, b) => collator.compare(a.title, b.title))
  };
}

function trimSlash(p: string): string {
  return p.replace(/\/+$/, '');
}

/** Note path relative to the Dropbox root (for display), e.g. `V1/TECH/Plan.md`. */
export function relativeToRoot(path: string, root: string): string {
  const r = trimSlash(root);
  return r && path.startsWith(r + '/') ? path.slice(r.length + 1) : path.replace(/^\/+/, '');
}

/** Folder part of a path relative to the root, e.g. `V1/TECH` (empty for root-level notes). */
export function folderOf(path: string, root: string): string {
  const rel = relativeToRoot(path, root);
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

/**
 * Full paths of every folder between the root and the note, outermost first:
 * root `/Drop`, note `/Drop/V1/TECH/x.md` → `['/Drop/V1', '/Drop/V1/TECH']`.
 * Returns `[]` when the note is outside the root.
 */
export function ancestorFolders(notePath: string, root: string): string[] {
  const r = trimSlash(root);
  if (r && !notePath.startsWith(r + '/')) return [];
  const segs = notePath.slice(r.length).split('/').filter(Boolean);
  segs.pop(); // file name
  const out: string[] = [];
  let acc = r;
  for (const seg of segs) {
    acc = `${acc}/${seg}`;
    out.push(acc);
  }
  return out;
}

/** Visible rows in display order: folders first, then notes, recursing into expanded, loaded folders. */
export function flattenLevels(
  levels: ReadonlyMap<string, TreeLevel>,
  expanded: ReadonlySet<string>,
  loading: ReadonlySet<string>,
  key = '',
  depth = 0,
  out: TreeRow[] = []
): TreeRow[] {
  const level = levels.get(key);
  if (!level) return out;
  for (const folder of level.folders) {
    const isOpen = expanded.has(folder.path);
    out.push({
      kind: 'folder',
      key: 'd:' + folder.path,
      folder,
      depth,
      expanded: isOpen,
      loading: loading.has(folder.path)
    });
    if (isOpen) flattenLevels(levels, expanded, loading, folder.path, depth + 1, out);
  }
  for (const note of level.notes) {
    out.push({ kind: 'note', key: 'n:' + note.id, note, depth });
  }
  return out;
}
