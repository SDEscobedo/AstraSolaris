// Languages of the public site, the Gallery and the Solar System model (issue #106,
// PROJECT.md "Languages"). Browser-safe: no optional chaining, no Node or DOM globals
// at import time, so the model's Rollup bundle and the website's Vite build share it.

/** Languages offered, in menu order. The first is the fallback. */
export const LANGUAGES = ['en', 'es'];
export const DEFAULT_LANGUAGE = 'en';
/** Key under which the reader's choice is saved in localStorage. */
export const STORAGE_KEY = 'astra-lang';
/** Address parameter that sets the language: ?lang=en|es */
export const LANG_PARAM = 'lang';
/** Names shown in the language switch, each in its own language. */
export const LANGUAGE_NAMES = { en: 'English', es: 'Español' };

/** 'es-MX' -> 'es'; returns null when the tag is not an offered language. */
export function normalizeLanguage(tag) {
  if (typeof tag !== 'string' || tag === '') return null;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.indexOf(base) >= 0 ? base : null;
}

/** Reads ?lang= from a search string ('?lang=es&mode=normal'). */
export function languageFromSearch(search) {
  if (typeof search !== 'string' || search === '') return null;
  const query = search.charAt(0) === '?' ? search.slice(1) : search;
  const parts = query.split('&');
  for (let i = 0; i < parts.length; i++) {
    const eq = parts[i].indexOf('=');
    const name = eq < 0 ? parts[i] : parts[i].slice(0, eq);
    if (name === LANG_PARAM) {
      return normalizeLanguage(decodeURIComponent(eq < 0 ? '' : parts[i].slice(eq + 1)));
    }
  }
  return null;
}

/**
 * Language to show, in this order: ?lang= in the address, the saved choice, the
 * browser's languages, then English.
 */
export function resolveLanguage(options) {
  const opts = options || {};
  const fromSearch = languageFromSearch(opts.search);
  if (fromSearch) return fromSearch;
  const stored = normalizeLanguage(opts.stored);
  if (stored) return stored;
  const list = opts.navigatorLanguages || [];
  for (let i = 0; i < list.length; i++) {
    const lang = normalizeLanguage(list[i]);
    if (lang) return lang;
  }
  return DEFAULT_LANGUAGE;
}

function safeStorage(win) {
  try {
    return win && win.localStorage ? win.localStorage : null;
  } catch (e) {
    return null;
  }
}

/** Resolves the language for a page from window.location, localStorage and navigator. */
export function detectLanguage(win) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  if (!w) return DEFAULT_LANGUAGE;
  const storage = safeStorage(w);
  let stored = null;
  try {
    stored = storage ? storage.getItem(STORAGE_KEY) : null;
  } catch (e) {
    stored = null;
  }
  const nav = w.navigator || {};
  const languages = nav.languages && nav.languages.length ? nav.languages : [nav.language];
  return resolveLanguage({
    search: w.location ? w.location.search : '',
    stored: stored,
    navigatorLanguages: languages,
  });
}

/** Saves the reader's choice so later visits open in it. Ignores storage errors. */
export function saveLanguage(lang, win) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  const value = normalizeLanguage(lang);
  const storage = safeStorage(w);
  if (!value || !storage) return;
  try {
    storage.setItem(STORAGE_KEY, value);
  } catch (e) {
    // Private browsing or storage disabled: the choice lasts for this page only.
  }
}

/**
 * Adds or replaces ?lang= on a link, keeping its other parameters and its hash.
 * Works on relative and absolute addresses.
 */
export function withLanguage(url, lang) {
  const value = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
  const hashAt = url.indexOf('#');
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
  const queryAt = beforeHash.indexOf('?');
  const path = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  const query = queryAt < 0 ? '' : beforeHash.slice(queryAt + 1);
  const kept = query === '' ? [] : query.split('&').filter(function (part) {
    return part !== '' && part.split('=')[0] !== LANG_PARAM;
  });
  kept.push(LANG_PARAM + '=' + value);
  return path + '?' + kept.join('&') + hash;
}

/**
 * Looks a key up in { en: {...}, es: {...} } and fills {name} placeholders from vars.
 * Falls back to English, then to the key itself, so a missing string is visible.
 */
export function translate(dictionaries, lang, key, vars) {
  const table = dictionaries[normalizeLanguage(lang) || DEFAULT_LANGUAGE] || {};
  let text = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
  if (text === undefined) {
    const fallback = dictionaries[DEFAULT_LANGUAGE] || {};
    text = Object.prototype.hasOwnProperty.call(fallback, key) ? fallback[key] : key;
  }
  if (!vars) return text;
  return String(text).replace(/\{(\w+)\}/g, function (match, name) {
    return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
  });
}

/** Returns a translator bound to one dictionary set and a language getter. */
export function createTranslator(dictionaries, getLanguage) {
  return function (key, vars) {
    return translate(dictionaries, getLanguage(), key, vars);
  };
}

/**
 * Keys present in one language but not in another: { es: ['a'], en: [] } lists the keys
 * Spanish lacks and the keys English lacks. Used by the checks of every dictionary.
 */
export function missingKeys(dictionaries) {
  const result = {};
  const all = {};
  LANGUAGES.forEach(function (lang) {
    Object.keys(dictionaries[lang] || {}).forEach(function (key) { all[key] = true; });
  });
  LANGUAGES.forEach(function (lang) {
    const table = dictionaries[lang] || {};
    result[lang] = Object.keys(all).filter(function (key) {
      return !Object.prototype.hasOwnProperty.call(table, key) || table[key] === '';
    }).sort();
  });
  return result;
}
