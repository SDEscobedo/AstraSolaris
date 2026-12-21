/**
 * Languages of the public site (issue #107, PROJECT.md "Languages").
 *
 * The site's components are written in English. Spanish comes from es.json, keyed by the
 * English text of each text node or attribute (as gettext keys messages by their source).
 * After each render, localize() replaces those strings in place. Code (pre, code, and any
 * element with translate="no") is never translated, so Astra examples keep their keywords.
 * tests/i18n.test.ts renders every page and fails when a string has no Spanish entry or an
 * entry is no longer used.
 */
import {
  LANGUAGES,
  LANGUAGE_NAMES,
  detectLanguage,
  saveLanguage,
  withLanguage,
} from '@astra-solaris/shared/i18n.mjs';
import type { Language } from '@astra-solaris/shared/i18n.mjs';

import es from './es.json';

export type { Language };
export { LANGUAGES, LANGUAGE_NAMES };

const DICTIONARIES: Record<Language, Record<string, string>> = { en: {}, es };

/** Attributes whose text the reader sees or hears. */
export const TRANSLATED_ATTRIBUTES = ['title', 'aria-label', 'alt', 'placeholder'];

/** Elements whose content is never translated. */
const SKIP_SELECTOR = 'script, style, pre, code, svg, [translate="no"]';

let current: Language = detectLanguage();
const listeners: Array<(lang: Language) => void> = [];

export function getLanguage(): Language {
  return current;
}

/** Changes the language, saves the choice and notifies listeners (the app re-renders). */
export function setLanguage(lang: Language): void {
  if (lang === current) return;
  current = lang;
  saveLanguage(lang);
  for (const listener of listeners) listener(lang);
}

export function onLanguageChange(listener: (lang: Language) => void): void {
  listeners.push(listener);
}

/** Collapses runs of whitespace, so source indentation does not change the key. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Translates one English string into the current language (or the one given). */
export function tr(text: string, lang: Language = current): string {
  if (lang === 'en') return text;
  const key = normalizeText(text);
  const value = DICTIONARIES[lang][key];
  return value === undefined ? text : value;
}

/** Whether a string carries words to translate (not only digits, symbols or spaces). */
export function isTranslatable(text: string): boolean {
  return /\p{L}/u.test(text);
}

function skipped(node: Node): boolean {
  const parent = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return !!parent && !!parent.closest(SKIP_SELECTOR);
}

/** Every translatable text node and attribute under root, as English keys. */
export function collectStrings(root: ParentNode): string[] {
  const found = new Set<string>();
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (skipped(node)) continue;
    const key = normalizeText(node.nodeValue || '');
    if (key && isTranslatable(key)) found.add(key);
  }
  root.querySelectorAll('*').forEach((element) => {
    if (element.closest('[translate="no"]')) return;
    for (const name of TRANSLATED_ATTRIBUTES) {
      const value = element.getAttribute(name);
      const key = value ? normalizeText(value) : '';
      if (key && isTranslatable(key)) found.add(key);
    }
  });
  return [...found];
}

/** Links into the model and the Gallery carry the site language (?lang=). */
function localizeLink(anchor: HTMLAnchorElement, lang: Language): void {
  const href = anchor.getAttribute('href');
  if (!href || !/(^|\/\/[^/]+)\/app\//.test(href)) return;
  anchor.setAttribute('href', withLanguage(href, lang));
}

/** Rewrites text nodes, attributes and model links under root into the current language. */
export function localize(root: ParentNode, lang: Language = current): void {
  root.querySelectorAll('a[href]').forEach((a) => localizeLink(a as HTMLAnchorElement, lang));
  if (lang === 'en') return;
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  for (const node of nodes) {
    if (skipped(node)) continue;
    const raw = node.nodeValue || '';
    const key = normalizeText(raw);
    if (!key || !isTranslatable(key)) continue;
    const value = DICTIONARIES[lang][key];
    if (value === undefined) continue;
    const lead = raw.match(/^\s*/)![0] ? ' ' : '';
    const tail = raw.match(/\s*$/)![0] ? ' ' : '';
    node.nodeValue = lead + value + tail;
  }
  root.querySelectorAll('*').forEach((element) => {
    if (element.closest('[translate="no"]')) return;
    for (const name of TRANSLATED_ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (value) element.setAttribute(name, tr(value, lang));
    }
  });
}

/** Sets <html lang>, the title and the description for the current language. */
export function localizeDocument(lang: Language = current): void {
  document.documentElement.lang = lang;
  if (!document.documentElement.dataset.titleEn) {
    document.documentElement.dataset.titleEn = document.title;
  }
  document.title = tr(document.documentElement.dataset.titleEn, lang);
  for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
    const meta = document.querySelector(selector) as HTMLMetaElement | null;
    if (!meta) continue;
    if (!meta.dataset.en) meta.dataset.en = meta.content;
    meta.content = tr(meta.dataset.en, lang);
  }
}

/** Address of the current page in another language, for the switch and for sharing. */
export function currentUrlIn(lang: Language): string {
  const { pathname, search, hash } = window.location;
  return withLanguage(pathname + search + hash, lang);
}

/**
 * English strings that components set after rendering (animations, status text). They are not
 * in the rendered DOM when the test collects strings, so they are listed here.
 */
export const DYNAMIC_STRINGS: string[] = [
  'Something went wrong',
  'We encountered an error while loading AstraSolaris. Please try refreshing the page.',
  'Refresh Page',
  '✨ Thanks for subscribing!',
];
