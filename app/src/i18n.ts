import { isLanguage, translated, type Language } from '@bitchord/shared/locales';

export type LanguagePreference = 'system' | Language;
const key = 'bitchord:language';

function readLanguage(): LanguagePreference {
  const saved = globalThis.localStorage?.getItem(key);
  return isLanguage(saved) ? saved : 'system';
}

export function resolveLanguage(preference: LanguagePreference, system: string) {
  if (preference !== 'system') return preference;
  const parts = system.toLowerCase().split(/[-_]/);
  while (parts.length) {
    const code = parts.join('-');
    if (isLanguage(code)) return code;
    parts.pop();
  }
  return 'en';
}

export const languagePreference = readLanguage();
export const language = resolveLanguage(languagePreference, typeof window === 'undefined' ? 'en' : window.navigator.language);

export function setLanguage(next: LanguagePreference) {
  localStorage.setItem(key, next);
  // Rebuild module-level navigation labels and settings options in the new language.
  window.location.reload();
}

export function tr(message: string, ...values: unknown[]): string {
  const template = translated(language, message);
  return template.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)]));
}
