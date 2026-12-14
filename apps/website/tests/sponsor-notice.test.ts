import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Hero } from '../src/components/hero';
import { SPONSOR_NOTICE_TEXT, SPONSOR_URL, SponsorNotice } from '../src/components/sponsor-notice';
import { AboutPage } from '../src/pages/about';
import { CommunityPage } from '../src/pages/community';
import { GalleryPage } from '../src/pages/gallery';
import { HomePage } from '../src/pages/home';

/**
 * Sponsor notice (issue #93): the landing page shows "Sponsored by Netlify", exactly as
 * written, as the first item of the hero (which only the home page renders). These tests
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

  it('is a labelled aside, not an alert, whose word Netlify links to netlify.com', () => {
    const notice = new SponsorNotice().render();

    expect(notice.tagName).toBe('ASIDE');
    expect(notice.getAttribute('aria-label')).toBe('Sponsor');
    expect(notice.getAttribute('role')).toBeNull();
    expect(notice.getAttribute('aria-live')).toBeNull();
    expect(notice.textContent?.trim()).toBe('Sponsored by Netlify');
    expect(notice.querySelector('button')).toBeNull();

    const links = notice.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(SPONSOR_URL).toBe('https://www.netlify.com/');
    expect(links[0].getAttribute('href')).toBe('https://www.netlify.com/');
    expect(links[0].textContent).toBe('Netlify');
    expect(links[0].getAttribute('rel')).toBe('sponsored noopener');
  });

  it('is the first item of the home page hero, above the badge and the title', () => {
    const hero = new Hero({ onExploreClick: () => {}, onPlaygroundClick: () => {} }).render();
    document.getElementById('app')?.appendChild(hero);

    const content = hero.querySelector('.hero-content');
    expect(content).not.toBeNull();

    const first = content?.firstElementChild as HTMLElement | null;
    expect(first?.classList.contains('sponsor-notice')).toBe(true);
    expect(first?.textContent?.trim()).toBe('Sponsored by Netlify');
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
