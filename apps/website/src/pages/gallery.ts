import { GALLERY, SITES, galleryUrl, modelUrl, siteUrl } from '@astra-solaris/shared/sites.mjs';

/**
 * Gallery page of the public site (issue #29): the Solar System model in Normal mode and the
 * standalone visualizations of apps/solarsystem/app/gallery/. Entries and addresses come from
 * packages/shared/src/sites.mjs; thumbnails are in public/gallery/.
 */

const THUMBNAILS: Record<string, string> = {
  'orbital-elements': 'orbital_elements.jpg',
  'planet-sizes': 'planet_size_comp.jpg',
  sky: 'celestial_sphere.jpg',
  bennu: 'bennu.jpg',
  'periodic-table': 'periodic_table.jpg',
};

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

class GalleryPage {
  private readonly element: HTMLElement;

  constructor() {
    this.element = this.createElement();
    this.injectStyles();
  }

  render(): HTMLElement {
    return this.element;
  }

  private createElement(): HTMLElement {
    const section = document.createElement('section');
    section.id = 'gallery';
    section.className = 'gallery-page section';
    section.setAttribute('aria-labelledby', 'gallery-title');

    const items = GALLERY.map(
      (item) => `
        <li class="gallery-card">
          <a href="${galleryUrl(item.id)}">
            <img src="/gallery/${THUMBNAILS[item.id] ?? 'solarsystem.jpg'}" alt="" loading="lazy" width="320" height="200" />
            <span class="gallery-card-body">
              <span class="gallery-card-title">${escapeHtml(item.title)}</span>
              <span class="gallery-card-text">${escapeHtml(item.description)}</span>
            </span>
          </a>
        </li>`
    ).join('');

    section.innerHTML = `
      <div class="container">
        <header class="section-header gallery-header">
          <h1 id="gallery-title" class="section-title">The <span class="text-gradient">Gallery</span></h1>
          <p class="section-description">
            Interactive visualizations you can open in your browser. Start with the Solar System,
            then explore one idea at a time.
          </p>
        </header>

        <a class="gallery-feature" href="${modelUrl(SITES.public.mode)}">
          <img src="/gallery/solarsystem.jpg" alt="" width="640" height="400" />
          <span class="gallery-feature-body">
            <span class="gallery-feature-kicker">Flagship</span>
            <span class="gallery-feature-title">The Solar System</span>
            <span class="gallery-card-text">
              The Sun, planets, dwarf planets and moons at the date you choose. The planets and our Moon
              are placed from JPL Horizons data; the moons of Mars, Jupiter and Saturn follow simplified orbits,
              and the model labels them as approximate. Pick a body to fly to it, change the date, or type
              commands in the terminal.
            </span>
            <span class="btn btn-primary">Explore the Solar System</span>
          </span>
        </a>

        <ul class="gallery-grid" role="list">${items}</ul>

        <p class="gallery-science">
          Doing research? The <a href="${siteUrl('science')}">scientific site</a> opens the same model in
          <a href="${modelUrl('scientific')}">Scientific mode</a>, with time scales, frames, units and data sources.
        </p>
      </div>
    `;
    return section;
  }

  private injectStyles(): void {
    const styleId = 'gallery-page-styles';
    if (document.getElementById(styleId)) {
      return;
    }
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .gallery-page { padding-top: calc(var(--header-height, 4rem) + var(--space-12, 3rem)); }
      .gallery-header { text-align: center; margin-bottom: var(--space-10, 2.5rem); }
      .gallery-feature {
        display: grid;
        grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
        gap: var(--space-8, 2rem);
        align-items: center;
        padding: var(--space-6, 1.5rem);
        margin-bottom: var(--space-10, 2.5rem);
        border: 1px solid var(--border-subtle, rgba(148, 163, 184, 0.15));
        border-radius: 1.25rem;
        background: var(--bg-glass, rgba(15, 23, 42, 0.6));
        color: inherit;
        text-decoration: none;
        transition: border-color 0.2s ease, transform 0.2s ease;
      }
      .gallery-feature:hover { border-color: var(--border-strong, rgba(148, 163, 184, 0.4)); transform: translateY(-2px); }
      .gallery-feature img { width: 100%; height: auto; border-radius: 0.75rem; display: block; }
      .gallery-feature-body { display: flex; flex-direction: column; gap: var(--space-3, 0.75rem); align-items: flex-start; }
      .gallery-feature-kicker {
        font-family: var(--font-mono, monospace);
        font-size: 0.75rem;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--color-accent-400, #fbbf24);
      }
      .gallery-feature-title { font-family: var(--font-display, sans-serif); font-size: 2rem; font-weight: 600; color: var(--text-primary, #f1f5f9); }
      .gallery-grid {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
        gap: var(--space-6, 1.5rem);
      }
      .gallery-card a {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        border: 1px solid var(--border-subtle, rgba(148, 163, 184, 0.15));
        border-radius: 1rem;
        background: var(--bg-glass, rgba(15, 23, 42, 0.6));
        color: inherit;
        text-decoration: none;
        transition: border-color 0.2s ease, transform 0.2s ease;
      }
      .gallery-card a:hover, .gallery-card a:focus-visible { border-color: var(--border-strong, rgba(148, 163, 184, 0.4)); transform: translateY(-3px); }
      .gallery-card img { width: 100%; height: 10rem; object-fit: cover; display: block; background: #0f172a; }
      .gallery-card-body { display: flex; flex-direction: column; gap: 0.4rem; padding: var(--space-4, 1rem) var(--space-5, 1.25rem) var(--space-5, 1.25rem); }
      .gallery-card-title { font-family: var(--font-display, sans-serif); font-size: 1.15rem; font-weight: 600; color: var(--text-primary, #f1f5f9); }
      .gallery-card-text { color: var(--text-secondary, #cbd5e1); font-size: 0.95rem; line-height: 1.55; }
      .gallery-science { margin-top: var(--space-10, 2.5rem); text-align: center; color: var(--text-tertiary, #94a3b8); }
      .gallery-science a { color: var(--text-link, #a5b4fc); }
      @media (max-width: 768px) {
        .gallery-feature { grid-template-columns: 1fr; }
      }
      @media (prefers-reduced-motion: reduce) {
        .gallery-feature, .gallery-card a { transition: none; }
        .gallery-feature:hover, .gallery-card a:hover { transform: none; }
      }
    `;
    document.head.appendChild(style);
  }
}

export { GalleryPage };
