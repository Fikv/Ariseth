import { categoryGlyph, glyphInk, glyphToStore } from './category-glyph';

describe('category glyph', () => {
  it('derives the first letter of the name, incl. Polish letters', () => {
    expect(categoryGlyph({ name: 'Praca/Tech', icon: 'laptop' })).toBe('P');
    expect(categoryGlyph({ name: 'żagle', icon: null })).toBe('Ż');
    expect(categoryGlyph({ name: '  #2 projekt', icon: '' })).toBe('2');
    expect(categoryGlyph({ name: '', icon: '' })).toBe('#');
  });

  it('uses a 1–2 char custom glyph from icon', () => {
    expect(categoryGlyph({ name: 'Zakupy', icon: 'zk' })).toBe('Zk');
    expect(categoryGlyph({ name: 'Dom', icon: 'h' })).toBe('H');
  });

  it('picks readable ink for the swatch colour', () => {
    expect(glyphInk('#f59e0b')).toBe('#111114');
    expect(glyphInk('#4c8dff')).toBe('#ffffff');
    expect(glyphInk('nope')).toBe('#ffffff');
  });

  it('normalises input to the backend icon pattern', () => {
    expect(glyphToStore(' Zk ')).toBe('zk');
    expect(glyphToStore('Ż!a')).toBe('a');
    expect(glyphToStore('abc')).toBe('ab');
    expect(glyphToStore('')).toBe('');
  });
});
