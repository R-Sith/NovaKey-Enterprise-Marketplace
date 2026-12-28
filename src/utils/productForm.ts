/**
 * Pure helpers for the Admin Console "Add New Item" product form.
 */

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

export function suggestSkuFromTitle(title: string, region = 'GLOBAL'): string {
  const words = title
    .toUpperCase()
    .replace(/[^A-Z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const shortTitle = words
    .slice(0, 3)
    .map((word) => word.slice(0, 4))
    .join('-');
  const cleanRegion = region
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 6) || 'GL';
  const base = shortTitle ? `${shortTitle}-${cleanRegion}` : `ITEM-${cleanRegion}`;
  return base.slice(0, 40).replace(/-+$/g, '');
}

export function parseUsdToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) return null;
  return Math.round(value * 100);
}

export function parseOptionalCodesLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 4 && !line.startsWith('#'));
}
