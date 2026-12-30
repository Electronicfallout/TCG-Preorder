// Aufruf: node --test tests/quellen.test.mjs
// Die Quellenliste (Content-Security-Policy) in index.html muss zu dem passen, was App und Erweiterung wirklich laden.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs';
const lies = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = lies('index.html'), csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const regel = Object.fromEntries(csp.split(';').map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
const erlaubt = (art, host) => regel[art].some(q => q === 'https://' + host || (q.startsWith('https://*.') && host.endsWith(q.slice(9))));

test('Skripte nur aus der App selbst, keine eingebetteten', () => {
  assert.deepEqual(regel['script-src'], ["'self'"]);
  assert.ok(html.indexOf('Content-Security-Policy') < html.search(/<(link|script|style)/), 'Regel muss vor allen Quellen stehen');
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'eingebettetes Skript in index.html');
  assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html), 'on…-Attribut in index.html');
});
test('Kein on…-Attribut in den Vorlagen der App (würde nicht mehr reagieren)', () => {
  for (const f of readdirSync(new URL('../js/', import.meta.url))) assert.ok(!/<[a-z][^<>\n]*\son(click|change|input|error|load|submit|key\w+|blur|focus|paste|drop)\s*=/i.test(lies('js/' + f)), f);
});
test('Alle Bildadressen, die die Erweiterung laden darf, darf die App auch zeigen', () => {
  const rx = lies('erweiterung/background.js').match(/const IMG_URL = (\/.+\/i);/)[1];
  const hosts = [...rx.replace(/\((heo\|heomedia\|wizards)\)\\\.com/, 'heo\\.com|heomedia\\.com|wizards\\.com').replaceAll('\\.', '.').matchAll(/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|de|si|eu|net|at))(?![a-z])/g)].map(m => m[1]);
  assert.ok(hosts.length >= 12, 'IMG_URL nicht gelesen: ' + hosts);
  for (const h of hosts) for (const x of [h, 'www.' + h]) if (new RegExp(rx.slice(1, -2), 'i').test(`https://${x}/s/files/a.jpg`)) assert.ok(erlaubt('img-src', x), 'fehlt in img-src: ' + x);
});
test('Alle direkten Abfragen der App sind erlaubt', () => {
  for (const f of readdirSync(new URL('../js/', import.meta.url))) for (const m of lies('js/' + f).matchAll(/(?:fetch\(|url = )["'`]https:\/\/([a-z0-9.-]+)/g)) assert.ok(erlaubt('connect-src', m[1]), `${f}: ${m[1]}`);
  for (const h of ['api.dropboxapi.com', 'content.dropboxapi.com']) assert.ok(erlaubt('connect-src', h), h);
});
