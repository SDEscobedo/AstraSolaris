import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CodePreview } from '../src/components/code-preview';
import { FeatureCards } from '../src/components/feature-cards';
import { Footer } from '../src/components/footer';
import { Header } from '../src/components/header';
import { Hero } from '../src/components/hero';
import { DYNAMIC_STRINGS, collectStrings, getLanguage, localize, normalizeText, onLanguageChange, setLanguage, tr } from '../src/i18n';
import es from '../src/i18n/es.json';
import { AboutPage } from '../src/pages/about';
import { CommunityPage } from '../src/pages/community';
import { GalleryPage } from '../src/pages/gallery';
import { HomePage } from '../src/pages/home';

/** Every part of the public site, rendered as the app renders it (src/main.ts). */
function renderAll(): HTMLElement {
  const root = document.createElement('div');
  const parts: HTMLElement[] = [
    new Header({ onNavigate: () => {}, currentPage: 'home' }).render(),
    new Hero({ onExploreClick: () => {}, onPlaygroundClick: () => {} }).render(),
    new FeatureCards().render(),
    new CodePreview().render(),
    new HomePage().render(),
    new GalleryPage().render(),
    new AboutPage().render(),
    new CommunityPage().render(),
    new Footer().render(),
  ];
  parts.forEach((part) => root.appendChild(part));
  return root;
}

function siteStrings(): string[] {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
  const meta = [...html.matchAll(/<(?:title)>([^<]+)<\/title>|name="description"\s+content="([^"]+)"/g)]
    .map((m) => normalizeText(m[1] || m[2]));
  const examples = (new CodePreview() as unknown as { examples: Array<{ description: string }> }).examples;
  const exampleText = examples.map((e) => normalizeText(e.description));
  return [...new Set([...collectStrings(renderAll()), ...DYNAMIC_STRINGS.map(normalizeText), ...meta, ...exampleText])].sort();
}

describe('public site languages (issue #107)', () => {
  const strings = siteStrings();
  if (process.env.DUMP_I18N) {
    writeFileSync(process.env.DUMP_I18N, JSON.stringify(strings, null, 2));
  }
  const spanish = es as Record<string, string>;

  it('every English string has a Spanish translation', () => {
    const missing = strings.filter((s) => !(s in spanish) || spanish[s] === '');
    expect(missing).toEqual([]);
  });

  it('the Spanish dictionary has no entries the site no longer shows', () => {
    const unused = Object.keys(spanish).filter((key) => !strings.includes(key));
    expect(unused).toEqual([]);
  });

  it('localize() turns a rendered page into Spanish and leaves code alone', () => {
    const page = new GalleryPage().render();
    const code = new CodePreview().render();
    const codeBefore = [...code.querySelectorAll('pre, code')].map((el) => el.textContent);
    localize(page, 'es');
    localize(code, 'es');
    const english = collectStrings(new GalleryPage().render());
    const after = collectStrings(page);
    expect(after.some((s) => english.includes(s) && tr(s, 'es') !== s)).toBe(false);
    expect([...code.querySelectorAll('pre, code')].map((el) => el.textContent)).toEqual(codeBefore);
  });

  it('links into the model and the Gallery carry the language', () => {
    const page = new GalleryPage().render();
    localize(page, 'es');
    const appLinks = [...page.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '').filter((h) => h.includes('/app/'));
    expect(appLinks.length).toBeGreaterThan(0);
    appLinks.forEach((href) => expect(href).toMatch(/[?&]lang=es(#|$)/));
  });

  it('the header switch changes and saves the language and asks the app to re-render', () => {
    const seen: string[] = [];
    onLanguageChange((lang) => seen.push(lang));
    const header = new Header({ onNavigate: () => {}, currentPage: 'home' }).render();
    const es = header.querySelector<HTMLButtonElement>('.lang-switch-button[data-lang="es"]');
    expect(es).not.toBeNull();
    es!.click();
    expect(getLanguage()).toBe('es');
    expect(seen).toEqual(['es']);
    expect(window.localStorage.getItem('astra-lang')).toBe('es');
    const spanishHeader = new Header({ onNavigate: () => {}, currentPage: 'home' }).render();
    expect(spanishHeader.textContent).toContain('Galería');
    expect(spanishHeader.querySelector('.lang-switch-button[data-lang="es"]')!.getAttribute('aria-pressed')).toBe('true');
    setLanguage('en');
  });
});
