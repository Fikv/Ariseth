/**
 * Category mark = a small solid square in the category colour with a 1–2 letter glyph.
 * `icon` holds a custom glyph when it is 1–2 chars (backend allows [a-z0-9-]); legacy lucide
 * names like "laptop" fall back to the first letter of the category name.
 */
export function categoryGlyph(c: { name?: string | null; icon?: string | null } | null | undefined): string {
  const custom = (c?.icon ?? '').trim();
  if (custom.length >= 1 && custom.length <= 2) {
    return custom.charAt(0).toUpperCase() + custom.slice(1).toLowerCase();
  }
  const letter = (c?.name ?? '').match(/\p{L}|\p{N}/u)?.[0];
  return letter ? letter.toUpperCase() : '#';
}

/** Dark or light ink for text on a solid swatch of the given hex colour. */
export function glyphInk(hex: string | null | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#111114' : '#ffffff';
}

/** Normalises user input to a storable glyph (backend pattern [a-z0-9-]); empty = derive from name. */
export function glyphToStore(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 2);
}
