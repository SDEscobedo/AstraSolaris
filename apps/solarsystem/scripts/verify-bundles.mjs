#!/usr/bin/env node
// Check that each page's script calls only what its browser bundle exports (issue #171).
//
//   pnpm test   (node scripts/verify-bundles.mjs)
//
// The Gallery pages and the Solar System page load a UMD bundle from build/ (rollup_config.js) and
// call it through the bundle's global name, for example `new PLANETSIZE.App()`. A bundle whose
// source module exports nothing still builds, but defines no global, so the page stops with
// "ReferenceError: PLANETSIZE is not defined" in every language. For every page under app/, this
// script reads the bundles the page loads and checks that each `NAME.member` it uses names one of
// those bundles and is exported by the bundle's source module.

import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Entries of rollup_config.js, read as text: input, then the output's global name and file.
const config = await readFile(join(ROOT, 'rollup_config.js'), 'utf8');
const bundles = [...config.matchAll(/input:\s*'([^']+)'[\s\S]*?name:\s*'([^']+)'[\s\S]*?file:\s*'([^']+)'/g)]
  .map((m) => ({ input: m[1], name: m[2], file: basename(m[3]) }));
if (bundles.length === 0) throw new Error('no bundles found in rollup_config.js');

// Names a module exports: export { a, b as c }, export class/function/const/let/var X.
function exportedNames(source) {
  const names = new Set();
  for (const m of source.matchAll(/^\s*export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const p = part.trim();
      if (!p) continue;
      const as = p.split(/\s+as\s+/);
      names.add(as[as.length - 1].trim());
    }
  }
  for (const m of source.matchAll(/^\s*export\s+(?:default\s+)?(?:async\s+)?(?:class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  return names;
}

async function pages(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await pages(p)));
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

let failures = 0, checked = 0;
const exportsOf = new Map();
for (const b of bundles) exportsOf.set(b.name, exportedNames(await readFile(join(ROOT, b.input), 'utf8')));

for (const b of bundles) {
  if (exportsOf.get(b.name).size === 0) {
    failures++;
    console.log(`  FAIL ${b.input} exports nothing, so build/${b.file} defines no ${b.name}`);
  }
}

const globals = bundles.map((b) => b.name).join('|');
for (const page of await pages(join(ROOT, 'app'))) {
  const html = await readFile(page, 'utf8');
  const loaded = new Set();
  for (const m of html.matchAll(/<script[^>]*\ssrc="[^"]*build\/([^"/?#]+\.js)(?:[?#][^"]*)?"/g)) {
    const b = bundles.find((x) => x.file === m[1]);
    if (b) loaded.add(b.name);
  }
  const uses = new Set();
  for (const m of html.matchAll(new RegExp(`\\b(${globals})\\.([A-Za-z_$][\\w$]*)`, 'g'))) uses.add(`${m[1]}.${m[2]}`);
  for (const use of uses) {
    const [name, member] = use.split('.');
    const where = relative(ROOT, page);
    checked++;
    if (!loaded.has(name)) { failures++; console.log(`  FAIL ${where}: uses ${use} but loads no bundle named ${name}`); continue; }
    if (!exportsOf.get(name).has(member)) { failures++; console.log(`  FAIL ${where}: uses ${use}, which ${bundles.find((x) => x.name === name).input} does not export`); continue; }
    console.log(`  ok   ${where}: ${use}`);
  }
}

console.log(failures ? `\n${failures} bundle check(s) failed` : `\nAll ${checked} page uses of bundle exports found`);
process.exit(failures ? 1 : 0);
