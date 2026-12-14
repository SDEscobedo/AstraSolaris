/** Text of the sponsor notice, exactly as the maintainer asked for it (issue #93). */
const SPONSOR_NOTICE_TEXT = 'Sponsored by Netlify';
/** The maintainer asked for a link to Netlify (2026-12-14). */
const SPONSOR_URL = 'https://www.netlify.com/';

/**
 * Sponsor notice shown on the landing page only (inside the hero, above the badge).
 * It is a labelled aside, so screen readers list it once as a complementary region;
 * it is not an alert and has no close button. "Netlify" links to netlify.com, marked
 * rel="sponsored" as a paid placement.
 */
class SponsorNotice {
  private readonly element: HTMLElement;

  constructor() {
    const aside = document.createElement('aside');
    aside.className = 'sponsor-notice';
    aside.setAttribute('aria-label', 'Sponsor');

    const text = document.createElement('p');
    text.className = 'sponsor-notice-text';
    text.appendChild(document.createTextNode('Sponsored by '));

    const link = document.createElement('a');
    link.className = 'sponsor-notice-link';
    link.href = SPONSOR_URL;
    link.rel = 'sponsored noopener';
    link.textContent = 'Netlify';
    text.appendChild(link);

    aside.appendChild(text);
    this.element = aside;
  }

  render(): HTMLElement {
    return this.element;
  }
}

export { SPONSOR_NOTICE_TEXT, SPONSOR_URL, SponsorNotice };
