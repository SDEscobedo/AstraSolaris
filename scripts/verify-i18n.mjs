// Checks the shared language module (issue #106) and every registered dictionary set:
// both languages must have the same keys and no empty strings.
//   node scripts/verify-i18n.mjs   (part of pnpm test)
import assert from 'node:assert/strict';
import {
  LANGUAGES, DEFAULT_LANGUAGE, normalizeLanguage, languageFromSearch, resolveLanguage,
  detectLanguage, saveLanguage, withLanguage, translate, missingKeys, STORAGE_KEY,
} from '../packages/shared/src/i18n.mjs';

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${name}\n     ${error.message}`);
  }
}

check('offers English and Spanish, English first', () => {
  assert.deepEqual(LANGUAGES, ['en', 'es']);
  assert.equal(DEFAULT_LANGUAGE, 'en');
});

check('normalizes language tags', () => {
  assert.equal(normalizeLanguage('es-MX'), 'es');
  assert.equal(normalizeLanguage('EN_gb'), 'en');
  assert.equal(normalizeLanguage('fr'), null);
  assert.equal(normalizeLanguage(''), null);
  assert.equal(normalizeLanguage(undefined), null);
});

check('reads ?lang= from the address', () => {
  assert.equal(languageFromSearch('?mode=normal&lang=es'), 'es');
  assert.equal(languageFromSearch('lang=en'), 'en');
  assert.equal(languageFromSearch('?lang=de'), null);
  assert.equal(languageFromSearch(''), null);
});

check('resolution order: address, saved choice, browser, English', () => {
  assert.equal(resolveLanguage({ search: '?lang=es', stored: 'en', navigatorLanguages: ['en-US'] }), 'es');
  assert.equal(resolveLanguage({ search: '', stored: 'es', navigatorLanguages: ['en-US'] }), 'es');
  assert.equal(resolveLanguage({ search: '?lang=xx', stored: null, navigatorLanguages: ['fr-FR', 'es-AR'] }), 'es');
  assert.equal(resolveLanguage({ navigatorLanguages: ['de', 'fr'] }), 'en');
  assert.equal(resolveLanguage(), 'en');
});

check('detects from a window and saves the choice', () => {
  const store = {};
  const win = {
    location: { search: '' },
    navigator: { languages: ['pt-BR', 'es'] },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
  };
  assert.equal(detectLanguage(win), 'es');
  saveLanguage('en', win);
  assert.equal(store[STORAGE_KEY], 'en');
  assert.equal(detectLanguage(win), 'en');
  saveLanguage('fr', win);
  assert.equal(store[STORAGE_KEY], 'en');
  const blocked = { location: { search: '?lang=es' }, navigator: {}, get localStorage() { throw new Error('denied'); } };
  assert.equal(detectLanguage(blocked), 'es');
  saveLanguage('es', blocked);
});

check('adds the language to links without losing parameters or hash', () => {
  assert.equal(withLanguage('/app/solarsystem.html', 'es'), '/app/solarsystem.html?lang=es');
  assert.equal(withLanguage('/app/solarsystem.html?mode=normal#x', 'es'), '/app/solarsystem.html?mode=normal&lang=es#x');
  assert.equal(withLanguage('https://a.org/?lang=en&b=1', 'es'), 'https://a.org/?b=1&lang=es');
  assert.equal(withLanguage('/x?lang=es', 'zz'), '/x?lang=en');
});

check('translates with fallback and placeholders', () => {
  const d = { en: { hi: 'Hello {name}', only: 'English only' }, es: { hi: 'Hola {name}' } };
  assert.equal(translate(d, 'es', 'hi', { name: 'Ana' }), 'Hola Ana');
  assert.equal(translate(d, 'es', 'only'), 'English only');
  assert.equal(translate(d, 'en', 'nope'), 'nope');
  assert.deepEqual(missingKeys(d), { en: [], es: ['only'] });
});

// Dictionary sets of the public site, the model and the Gallery register here as they are added.
const DICTIONARIES = [
  { name: 'Solar System model', load: async () => (await import('../apps/solarsystem/src/model-i18n.mjs')).MESSAGES },
  { name: 'Orbital Elements (Gallery)', load: async () => (await import('../apps/solarsystem/src/orbital-elements-text.mjs')).ORBIT_TEXT },
];
for (const { name, load } of DICTIONARIES) {
  const dictionaries = await load();
  check(`${name}: English and Spanish have the same keys`, () => {
    const missing = missingKeys(dictionaries);
    assert.deepEqual(missing, { en: [], es: [] }, JSON.stringify(missing));
  });
}

// Solar System model (issue #108): every string of the page has Spanish, and the command
// reference exists in both languages, each linking the other.
{
  const { readFile } = await import('node:fs/promises');
  const model = await import('../apps/solarsystem/src/model-i18n.mjs');
  const html = await readFile(new URL('../apps/solarsystem/app/solarsystem.html', import.meta.url), 'utf8');
  check('Solar System model: every string of the page has Spanish', () => {
    const missing = model.staticStrings(html).filter((text) => !(text in model.STATIC_ES));
    assert.deepEqual(missing, []);
  });
  check('Solar System model: no unused Spanish entries', () => {
    const used = new Set(model.staticStrings(html));
    const unused = Object.keys(model.STATIC_ES).filter((text) => !used.has(text));
    assert.deepEqual(unused, []);
  });
  check('Solar System model: the language switch and the English command reference are linked', () => {
    assert.match(html, /id="lang_en"/);
    assert.match(html, /id="lang_es"/);
    assert.match(html, /id="terminal_help" href="astra_commands_reference_en\.html"/);
  });
  const es = await readFile(new URL('../apps/solarsystem/app/astra_commands_reference.html', import.meta.url), 'utf8');
  const en = await readFile(new URL('../apps/solarsystem/app/astra_commands_reference_en.html', import.meta.url), 'utf8');
  check('command reference in English and Spanish, each linking the other', () => {
    assert.match(es, /<html lang="es"/);
    assert.match(en, /<html lang="en"/);
    assert.match(es, /href="astra_commands_reference_en\.html"/);
    assert.match(en, /href="astra_commands_reference\.html"/);
  });
  check('model messages: body lists and placeholders in Spanish', () => {
    assert.equal(model.joinNames(['Mars', 'Phobos', 'Jupiter', 'Europa'], 'es', 'or'), 'Marte, Fobos, Júpiter o Europa');
    assert.equal(model.joinNames(['Mars', 'Jupiter'], 'en', 'and'), 'Mars and Jupiter');
    assert.equal(model.message('es', 'briefMissing', { list: ['Ganymede', 'Io'] }), 'Sin datos de posición: Ganímedes y Ío (ocultos).');
    assert.equal(model.briefText('es', [{ id: 'briefHorizons', vars: {} }]), 'Posiciones de los datos de JPL Horizons de la NASA.');
  });
}

// Gallery (issue #110): every public item has its panel in both languages, with sources and code,
// and the website's Gallery card shows the same title and summary.
{
  const { readFile, access } = await import('node:fs/promises');
  const { GALLERY } = await import('../packages/shared/src/sites.mjs');
  const { GALLERY_INFO, PANEL_TEXT, panelHtml } = await import('../apps/solarsystem/src/gallery-info.mjs');
  const siteEs = JSON.parse(await readFile(new URL('../apps/website/src/i18n/es.json', import.meta.url), 'utf8'));
  const FIELDS = ['title', 'summary', 'teaches', 'howTo', 'simplifications'];
  check('Gallery panel labels in both languages', () => {
    assert.deepEqual(Object.keys(PANEL_TEXT.en).sort(), Object.keys(PANEL_TEXT.es).sort());
  });
  for (const item of GALLERY) {
    const info = GALLERY_INFO[item.file];
    await check(`Gallery ${item.file}: panel in English and Spanish, sources and code`, async () => {
      assert.ok(info, 'no entry in gallery-info.mjs');
      for (const lang of ['en', 'es']) {
        for (const field of FIELDS) assert.ok(info[lang][field] && info[lang][field].length, `${lang}.${field}`);
      }
      assert.equal(info.en.simplifications.length, info.es.simplifications.length);
      assert.ok(info.sources.length >= 1, 'at least one source');
      for (const source of info.sources) {
        assert.match(source.url, /^https:\/\//);
        assert.ok(source.en && source.es, source.url);
      }
      assert.ok(info.code.length >= 1);
      for (const path of info.code) await access(new URL('../' + path, import.meta.url));
      assert.match(panelHtml(item.file, 'es'), /Fuentes/);
    });
    check(`Gallery ${item.file}: the website card shows the same title and summary`, () => {
      assert.equal(info.en.title, item.title);
      assert.equal(info.en.summary, item.description);
      assert.equal(siteEs[item.title], info.es.title);
      assert.equal(siteEs[item.description], info.es.summary);
    });
  }
}

if (failures) {
  console.error(`\n${failures} language check(s) failed`);
  process.exit(1);
}
console.log('\nLanguage checks passed');
