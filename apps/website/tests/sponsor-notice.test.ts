import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Hero } from '../src/components/hero';
import { SPONSOR_LOGO, SPONSOR_NOTICE_TEXT, SPONSOR_URL, SponsorNotice } from '../src/components/sponsor-notice';
import { AboutPage } from '../src/pages/about';
import { CommunityPage } from '../src/pages/community';
import { GalleryPage } from '../src/pages/gallery';
import { HomePage } from '../src/pages/home';

/** What a screen reader reads: text, plus the alt text of images that are not hidden. */
function accessibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (!(node instanceof HTMLElement)) return '';
  if (node.getAttribute('aria-hidden') === 'true') return '';
  if (node instanceof HTMLImageElement) return node.alt;
  return Array.from(node.childNodes).map(accessibleText).join('');
}

/**
 * Sponsor notice (issue #93): the landing page shows "Sponsored by" and Netlify's logo,
 * which links to netlify.com, as the first item of the hero (which only the home page
 * renders). These tests
 * render the real components in jsdom; layout at 375 px and 1280 px is not measured here.
 */
describe('Sponsor notice', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses the exact text the maintainer asked for', () => {
    expect(SPONSOR_NOTICE_TEXT).toBe('Sponsored by Netlify');
  });

  it('is a labelled aside, not an alert, whose Netlify logo links to netlify.com', () => {
    const notice = new SponsorNotice().render();

    expect(notice.tagName).toBe('ASIDE');
    expect(notice.getAttribute('aria-label')).toBe('Sponsor');
    expect(notice.getAttribute('role')).toBeNull();
    expect(notice.getAttribute('aria-live')).toBeNull();
    expect(accessibleText(notice).trim()).toBe(SPONSOR_NOTICE_TEXT);
    expect(notice.textContent?.trim()).toBe('Sponsored by');
    expect(notice.querySelector('button')).toBeNull();

    const links = notice.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(SPONSOR_URL).toBe('https://www.netlify.com/');
    expect(links[0].getAttribute('href')).toBe('https://www.netlify.com/');
    expect(links[0].getAttribute('rel')).toBe('sponsored noopener');
    expect(accessibleText(links[0])).toBe('Netlify');
  });

  it('shows the official dark-mode logo on screen and the black logo only for print', () => {
    const notice = new SponsorNotice().render();
    const images = Array.from(notice.querySelectorAll('a img')) as HTMLImageElement[];

    expect(images).toHaveLength(2);
    expect(images[0].getAttribute('src')).toBe(SPONSOR_LOGO.screen);
    expect(images[0].alt).toBe('Netlify');
    expect(images[0].classList.contains('sponsor-notice-logo-print')).toBe(false);
    expect(images[1].getAttribute('src')).toBe(SPONSOR_LOGO.print);
    expect(images[1].alt).toBe('');
    expect(images[1].getAttribute('aria-hidden')).toBe('true');
    expect(images[1].classList.contains('sponsor-notice-logo-print')).toBe(true);
    for (const image of images) {
      expect(image.getAttribute('width')).toBe('592');
      expect(image.getAttribute('height')).toBe('152');
    }
  });

  it('serves the logo files unmodified from the public folder', () => {
    const publicDir = resolve(__dirname, '../public');
    for (const src of [SPONSOR_LOGO.screen, SPONSOR_LOGO.print]) {
      const svg = readFileSync(resolve(publicDir, `.${src}`), 'utf8');
      expect(svg.startsWith('<svg width="592" height="152" viewBox="0 0 592 152"')).toBe(true);
      expect(svg).not.toMatch(/<script|href=/i);
    }
  });

  it('is the first item of the home page hero, above the badge and the title', () => {
    const hero = new Hero({ onExploreClick: () => {}, onPlaygroundClick: () => {} }).render();
    document.getElementById('app')?.appendChild(hero);

    const content = hero.querySelector('.hero-content');
    expect(content).not.toBeNull();

    const first = content?.firstElementChild as HTMLElement | null;
    expect(first?.classList.contains('sponsor-notice')).toBe(true);
    expect(accessibleText(first as HTMLElement).trim()).toBe('Sponsored by Netlify');
    expect(first?.nextElementSibling?.classList.contains('hero-badge')).toBe(true);

    expect(hero.querySelectorAll('.sponsor-notice')).toHaveLength(1);
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  it('does not appear on the other pages or in the home page sections below the hero', () => {
    const pages: HTMLElement[] = [
      new HomePage().render(),
      new AboutPage().render(),
      new CommunityPage().render(),
      new GalleryPage().render(),
    ];

    for (const page of pages) {
      expect(page.querySelector('.sponsor-notice')).toBeNull();
      expect(page.textContent ?? '').not.toContain('Sponsored by');
    }
  });
});
