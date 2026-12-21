// Types for i18n.mjs (languages of the public site, the Gallery and the model, issue #106).

export type Language = 'en' | 'es';
export type Dictionary = Record<string, string>;
export type Dictionaries = Record<Language, Dictionary>;

export declare const LANGUAGES: Language[];
export declare const DEFAULT_LANGUAGE: Language;
export declare const STORAGE_KEY: string;
export declare const LANG_PARAM: string;
export declare const LANGUAGE_NAMES: Record<Language, string>;

export declare function normalizeLanguage(tag: unknown): Language | null;
export declare function languageFromSearch(search: string | null | undefined): Language | null;
export declare function resolveLanguage(options?: {
  search?: string | null;
  stored?: string | null;
  navigatorLanguages?: ReadonlyArray<string | null | undefined>;
}): Language;
export declare function detectLanguage(win?: Window | null): Language;
export declare function saveLanguage(lang: string, win?: Window | null): void;
export declare function withLanguage(url: string, lang: string): string;
export declare function translate(
  dictionaries: Partial<Record<Language, Dictionary>>,
  lang: string,
  key: string,
  vars?: Record<string, string | number>,
): string;
export declare function createTranslator(
  dictionaries: Partial<Record<Language, Dictionary>>,
  getLanguage: () => string,
): (key: string, vars?: Record<string, string | number>) => string;
export declare function missingKeys(dictionaries: Partial<Record<Language, Dictionary>>): Record<Language, string[]>;
