import { hu } from './hu';

/**
 * The app ships in English; Hungarian is a full second locale. English source
 * strings double as translation keys, so `t('Play')` reads naturally and a
 * missing Hungarian entry falls back to the English text instead of a key.
 */
export type Language = 'en' | 'hu';

export const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hu', label: 'Magyar' },
];

const LANGUAGE_KEY = 'bitchord:language';

function readLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'hu' || saved === 'en') return saved;
  } catch {
    // Private mode or a locked-down storage: fall through to the browser's language.
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('hu') ? 'hu' : 'en';
}

let current: Language = readLanguage();

export function getLanguage(): Language {
  return current;
}

/** Applies a language for the rest of the session; the caller re-renders the tree. */
export function applyLanguage(language: Language) {
  current = language;
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // The session still switches; only the preference is lost.
  }
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}

if (typeof document !== 'undefined') document.documentElement.lang = current;

/**
 * Translates an English source string, substituting `{name}` placeholders.
 * With English selected the source is returned untouched.
 */
export function t(source: string, vars?: Record<string, string | number>): string {
  let out = current === 'hu' ? (hu[source] ?? source) : source;
  if (vars) {
    out = out.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
  }
  return out;
}
