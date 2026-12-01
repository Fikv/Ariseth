import type { FolderSummary, NoteSummary } from '../note.service';
import { TreeLevel, ancestorFolders, flattenLevels, folderOf, relativeToRoot, sortLevel } from './note-tree.model';

const note = (id: number, path: string): NoteSummary => ({
  id,
  path,
  title: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''),
  tags: null,
  dropboxModified: null,
  updatedTimestamp: ''
});

const folder = (path: string, noteCount: number): FolderSummary => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  noteCount
});

describe('lazy note tree model', () => {
  const root = '/DropsyncFiles';

  it('sorts a level with Polish collation without mutating the input', () => {
    const api = {
      folders: [folder('/DropsyncFiles/V1/TECH', 3), folder('/DropsyncFiles/V1/Łódź', 1), folder('/DropsyncFiles/V1/Lista', 2)],
      notes: [note(1, '/DropsyncFiles/V1/Zeszyt.md'), note(2, '/DropsyncFiles/V1/Ąbecadło.md'), note(3, '/DropsyncFiles/V1/Czego.md')]
    };
    const level = sortLevel(api);
    expect(level.folders.map(f => f.name)).toEqual(['Lista', 'Łódź', 'TECH']);
    expect(level.notes.map(n => n.title)).toEqual(['Ąbecadło', 'Czego', 'Zeszyt']);
    expect(api.folders[0].name).toBe('TECH');
  });

  it('computes ancestor folder paths below the root', () => {
    expect(ancestorFolders('/DropsyncFiles/V1/TECH/Java/x.md', root)).toEqual([
      '/DropsyncFiles/V1',
      '/DropsyncFiles/V1/TECH',
      '/DropsyncFiles/V1/TECH/Java'
    ]);
    expect(ancestorFolders('/DropsyncFiles/x.md', root)).toEqual([]);
    expect(ancestorFolders('/Other/V1/x.md', root)).toEqual([]);
    expect(ancestorFolders('/A/x.md', '')).toEqual(['/A']);
    expect(relativeToRoot('/DropsyncFiles/V1/x.md', root + '/')).toBe('V1/x.md');
    expect(folderOf('/DropsyncFiles/V1/TECH/x.md', root)).toBe('V1/TECH');
    expect(folderOf('/DropsyncFiles/x.md', root)).toBe('');
  });

  it('flattens only expanded, loaded levels: folders first, then notes', () => {
    const levels = new Map<string, TreeLevel>([
      ['', { folders: [folder('/D/V1', 3), folder('/D/V2', 1)], notes: [note(9, '/D/Root.md')] }],
      ['/D/V1', { folders: [folder('/D/V1/TECH', 2)], notes: [note(6, '/D/V1/Lista.md')] }]
    ]);
    const rows = flattenLevels(levels, new Set(['/D/V1', '/D/V2', '/D/V1/TECH']), new Set(['/D/V2']));
    expect(rows.map(r => (r.kind === 'folder' ? `d:${r.folder.name}@${r.depth}` : `n:${r.note.id}@${r.depth}`))).toEqual([
      'd:V1@0',
      'd:TECH@1',
      'n:6@1',
      'd:V2@0',
      'n:9@0'
    ]);
    const v2 = rows.find(r => r.kind === 'folder' && r.folder.name === 'V2');
    expect(v2?.kind === 'folder' && v2.loading).toBeTrue();
  });
});
