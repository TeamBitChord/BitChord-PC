import files from './files.js';

export type Language = string;
export const catalogs: Record<string, Record<string, string>> = Object.create(null);
export const languages: { value: Language; label: string }[] = [];

for (const [path, catalog] of Object.entries(files)) {
  const match = /^\.\/([a-z]{2,3}(?:-[a-z0-9]{2,8})*)\.json$/i.exec(path);
  const code = match?.[1]?.toLowerCase();
  if (!code || code === 'en' || Object.hasOwn(catalogs, code)) {
    throw new Error(`Invalid, reserved or duplicate language code in ${path}`);
  }
  if (!catalog || Array.isArray(catalog) || typeof catalog !== 'object'
    || Object.values(catalog).some((value) => typeof value !== 'string')) {
    throw new Error(`Expected a JSON object with string translations in ${path}`);
  }
  const { _name, ...messages } = catalog;
  catalogs[code] = messages;
  languages.push({ value: code, label: _name?.trim() || code });
}
languages.push({ value: 'en', label: 'English' });
const byName = new Intl.Collator(undefined, { sensitivity: 'base' });
languages.sort((a, b) => byName.compare(a.label, b.label));

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (value === 'en' || Object.hasOwn(catalogs, value));
}

export function translated(code: string | undefined, text: string): string {
  const catalog = code ? catalogs[code] : undefined;
  const value = catalog && Object.hasOwn(catalog, text) ? catalog[text] : undefined;
  return value?.trim() ? value : text;
}
