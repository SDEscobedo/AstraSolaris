// Checks the shared language module (issue #106) and every registered dictionary set:
// both languages must have the same keys and no empty strings.
//   node scripts/verify-i18n.mjs   (part of pnpm test)
import assert from 'node:assert/strict';
import {
  LANGUAGES, DEFAULT_LANGUAGE, normalizeLanguage, languageFromSearch, resolveLanguage,
  detectLanguage, saveLanguage, withLanguage, translate, missingKeys, STORAGE_KEY,
} from '../packages/shared/src/i18n.mjs';

let failures = 0;
function check(name, fn) {
  try {
    fn();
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
const DICTIONARIES = [];
for (const { name, load } of DICTIONARIES) {
  const dictionaries = await load();
  check(`${name}: English and Spanish have the same keys`, () => {
    const missing = missingKeys(dictionaries);
    assert.deepEqual(missing, { en: [], es: [] }, JSON.stringify(missing));
  });
}

if (failures) {
  console.error(`\n${failures} language check(s) failed`);
  process.exit(1);
}
console.log('\nLanguage checks passed');
