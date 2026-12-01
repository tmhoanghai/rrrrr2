import { Language } from '../types';
import type { UiExtras } from './i18nTypes';
import { EN, VI } from './i18nLocalesEnVi';
import { ES, FR, DE } from './i18nLocalesEuro';
import { ZH, JA } from './i18nLocalesAsia';

export type { UiExtras };

const MAP: Record<Language, UiExtras> = {
  [Language.ENGLISH]: EN,
  [Language.SPANISH]: ES,
  [Language.FRENCH]: FR,
  [Language.GERMAN]: DE,
  [Language.CHINESE]: ZH,
  [Language.JAPANESE]: JA,
  [Language.VIETNAMESE]: VI,
};

export function normalizeAppLanguage(lang?: Language | string): Language {
  if (!lang) return Language.VIETNAMESE;
  const values = Object.values(Language) as string[];
  if (values.includes(String(lang))) return lang as Language;
  const lower = String(lang).trim().toLowerCase();
  if (lower.startsWith('en')) return Language.ENGLISH;
  if (lower.startsWith('es')) return Language.SPANISH;
  if (lower.startsWith('fr')) return Language.FRENCH;
  if (lower.startsWith('de')) return Language.GERMAN;
  if (lower.startsWith('zh')) return Language.CHINESE;
  if (lower.startsWith('ja')) return Language.JAPANESE;
  if (lower.startsWith('vi')) return Language.VIETNAMESE;
  return Language.ENGLISH;
}

export function getUiExtras(lang?: Language | string): UiExtras {
  return MAP[normalizeAppLanguage(lang)] || EN;
}

export function fmtText(template: string, vars: Record<string, string | number>): string {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  );
}
