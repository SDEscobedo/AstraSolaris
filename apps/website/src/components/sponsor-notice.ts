/** Text of the sponsor notice, exactly as the maintainer asked for it (issue #93). */
const SPONSOR_NOTICE_TEXT = 'Sponsored by Netlify';

/**
 * Sponsor notice shown on the landing page only (inside the hero, above the badge).
 * It is a labelled aside, so screen readers list it once as a complementary region;
 * it is not an alert and has no close button. The word Netlify is plain text: a link
 * or Netlify's logo is added only if the maintainer asks for it.
 */
class SponsorNotice {
  private readonly element: HTMLElement;

  constructor() {
    const aside = document.createElement('aside');
    aside.className = 'sponsor-notice';
    aside.setAttribute('aria-label', 'Sponsor');

    const text = document.createElement('p');
    text.className = 'sponsor-notice-text';
    text.textContent = SPONSOR_NOTICE_TEXT;

    aside.appendChild(text);
    this.element = aside;
  }

  render(): HTMLElement {
    return this.element;
  }
}

export { SPONSOR_NOTICE_TEXT, SponsorNotice };
