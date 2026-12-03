import { noteDayKeys, noteLinkQuery } from './note-links.logic';

describe('note links logic', () => {
  it('maps day counts to keys within the visible range', () => {
    const keys = noteDayKeys({ '2026-11-29': 1, '2026-12-03': 2, '2026-12-04': 0, '2027-01-02': 5 }, '2026-11-30', '2026-12-31');
    expect([...keys]).toEqual(['2026-12-03']);
  });

  it('handles empty input', () => {
    expect(noteDayKeys(null, '2026-01-01', '2026-12-31').size).toBe(0);
  });

  it('links by id, falling back to path', () => {
    expect(noteLinkQuery({ id: 7, path: '/a.md' })).toEqual({ note: '7' });
    expect(noteLinkQuery({ id: null, path: '/a.md' })).toEqual({ path: '/a.md' });
  });
});
