/** What the sponsor notice says, exactly as the maintainer asked for it (issue #93). */
const SPONSOR_NOTICE_TEXT = 'Sponsored by Netlify';
/** The maintainer asked for a logo that links to Netlify (2026-12-14). */
const SPONSOR_URL = 'https://www.netlify.com/';
/**
 * Netlify's official full logo, copied unmodified from the zip on Netlify's press page
 * (https://www.netlify.com/assets/logos/netlify-logo-full.zip, retrieved 2026-12-14).
 * The press page asks that the files not be changed and that the light or dark variant
 * match the background, with black for print: the banner is dark, so the screen shows the
 * dark-mode variant and print shows the black one.
 */
const SPONSOR_LOGO = {
  screen: '/sponsors/netlify-logo-darkmode.svg',
  print: '/sponsors/netlify-logo-black.svg',
  width: 592,
  height: 152,
} as const;

function logoImage(src: string, className: string, alt: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = className;
  img.src = src;
  img.alt = alt;
  img.width = SPONSOR_LOGO.width;
  img.height = SPONSOR_LOGO.height;
  img.decoding = 'async';
  return img;
}

/**
 * Sponsor notice shown on the landing page only (inside the hero, above the badge).
 * It is a labelled aside, so screen readers list it once as a complementary region;
 * it is not an alert and has no close button. The words "Sponsored by" are followed by
 * Netlify's logo, which links to netlify.com, marked rel="sponsored" as a paid placement.
 * The logo's alt text is "Netlify", so the notice reads "Sponsored by Netlify".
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
    link.appendChild(logoImage(SPONSOR_LOGO.screen, 'sponsor-notice-logo', 'Netlify'));
    const printLogo = logoImage(SPONSOR_LOGO.print, 'sponsor-notice-logo sponsor-notice-logo-print', '');
    printLogo.setAttribute('aria-hidden', 'true');
    link.appendChild(printLogo);
    text.appendChild(link);

    aside.appendChild(text);
    this.element = aside;
  }

  render(): HTMLElement {
    return this.element;
  }
}

export { SPONSOR_LOGO, SPONSOR_NOTICE_TEXT, SPONSOR_URL, SponsorNotice };
