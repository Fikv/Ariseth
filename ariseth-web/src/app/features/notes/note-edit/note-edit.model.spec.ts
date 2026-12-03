import {
  asConflict,
  bodyForSave,
  checkNoteName,
  copyName,
  insertIndent,
  isDirty,
  noteBaseName,
  noteFolder,
  parseDeepLink,
  samePath
} from './note-edit.model';

const params = (q: Record<string, string>) => ({ get: (k: string) => q[k] ?? null });

describe('note edit model', () => {
  const root = '/DropsyncFiles';

  it('builds the conflict copy name once', () => {
    expect(copyName('/DropsyncFiles/V1/Plan.md')).toBe('Plan (Ariseth copy)');
    expect(copyName('/DropsyncFiles/V1/Plan (Ariseth copy).md')).toBe('Plan (Ariseth copy)');
    expect(noteBaseName('/a/b/Notes.MD')).toBe('Notes');
  });

  it('finds the folder for POST /notes, blank for the root', () => {
    expect(noteFolder('/DropsyncFiles/V1/TECH/x.md', root)).toBe('/DropsyncFiles/V1/TECH');
    expect(noteFolder('/DropsyncFiles/x.md', root)).toBe('');
    expect(noteFolder('/DropsyncFiles/x.md', root + '/')).toBe('');
    expect(noteFolder('/x.md', '')).toBe('');
  });

  it('tracks dirty state ignoring line endings', () => {
    expect(isDirty('a\r\nb', 'a\nb')).toBe(false);
    expect(isDirty('a\nb', 'a\nb ')).toBe(true);
    expect(isDirty(null, '')).toBe(false);
    expect(isDirty(undefined, 'x')).toBe(true);
  });

  it('keeps CRLF files CRLF on save', () => {
    expect(bodyForSave('a\nb', 'x\r\ny')).toBe('a\r\nb');
    expect(bodyForSave('a\nb', 'x\ny')).toBe('a\nb');
  });

  it('validates new note names', () => {
    expect(checkNoteName('  Plan.md ')).toEqual({ ok: true, name: 'Plan' });
    expect(checkNoteName('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(checkNoteName('a/b')).toEqual({ ok: false, reason: 'invalid' });
    expect(checkNoteName('.hidden')).toEqual({ ok: false, reason: 'invalid' });
    expect(checkNoteName('Zażółć 2026-12-03')).toEqual({ ok: true, name: 'Zażółć 2026-12-03' });
  });

  it('reads 409 conflicts only', () => {
    expect(asConflict({ status: 409, error: { message: 'm', remoteBody: 'r', remoteRev: '9' } })).toEqual({
      message: 'm',
      remoteBody: 'r',
      remoteRev: '9'
    });
    expect(asConflict({ status: 409, error: { message: 'm' } })).toBeNull();
    expect(asConflict({ status: 403, error: { remoteBody: 'r' } })).toBeNull();
    expect(asConflict(null)).toBeNull();
  });

  it('indents with two spaces over the selection', () => {
    expect(insertIndent('abcd', 1, 3)).toEqual({ value: 'a  d', selectionStart: 3, selectionEnd: 3 });
    expect(insertIndent('', 0, 0)).toEqual({ value: '  ', selectionStart: 2, selectionEnd: 2 });
  });

  it('parses deep links', () => {
    expect(parseDeepLink(params({ note: '42', path: '/x.md' }))).toEqual({ kind: 'note', id: 42 });
    expect(parseDeepLink(params({ note: 'abc', path: ' /a/b.md ' }))).toEqual({ kind: 'path', path: '/a/b.md' });
    expect(parseDeepLink(params({}))).toBeNull();
  });

  it('matches paths case-insensitively on segment boundaries', () => {
    expect(samePath('/DropsyncFiles/V1/Plan.md', 'V1/plan.md')).toBe(true);
    expect(samePath('/DropsyncFiles/V1/Plan.md', '/dropsyncfiles/v1/plan.md')).toBe(true);
    expect(samePath('/DropsyncFiles/V1/MyPlan.md', 'Plan.md')).toBe(false);
  });
});
