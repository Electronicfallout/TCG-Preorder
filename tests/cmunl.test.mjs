// Aufruf: node --test tests/cmunl.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
import { catJobs, compare } from '../js/cmunl.js';

test('Spiel 99 (Zubehör) braucht keinen eigenen Katalog', () => {
  const J = catJobs({ games: [1, 99, 3], noGame: false }); assert.deepEqual(J, [['zubehoer', 1], ['singles', 1], ['nonsingles', 1], ['singles', 3], ['nonsingles', 3]]);
  const N = catJobs({ games: [1, 99], noGame: true }); assert.ok(!N.some(j => j[1] === 99)); assert.ok(N.some(j => j[0] === 'singles' && j[1] === 22)); assert.equal(new Set(N.map(String)).size, N.length);
});
test('Zubehör ohne Link gilt als nicht verknüpft, mit Link als verknüpft', () => {
  const r = (name) => ({ name, en: name, idLanguage: 1, count: 2, type: 'z', game: 99 }), L = [{ name: 'Box Plus', idLanguage: 0, free: 1, active: true, art: 'x' }];
  assert.deepEqual(compare([r('Box'), r('Box Plus')], L).map(x => x.st), ['neu', 'ok']);
});
// Erweiterung: Freigabe zum Löschen mit nachgestellten Katalogen (99 hat wie in echt keinen eigenen)
const src = fs.readFileSync(new URL('../erweiterung/background.js', import.meta.url), 'utf8'), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
const ext = () => { const seen = {}, cat = { zubehoer1: [...Array(1200).keys()].map(i => i + 1), singles1: [...Array(200).keys()].map(i => i + 5000), nonsingles1: [9001] };
  const c = { Date, Set, Promise, AbortSignal, cmUrlOf: m => m.what + m.game, cmSeen: async fn => fn(seen), fetch: async u => cat[u] ? { ok: true, json: async () => ({ products: cat[u].map(idProduct => ({ idProduct })) }) } : { ok: false, status: 403 } };
  vm.createContext(c); vm.runInContext(cut('const CM_OK = {}', '// Eine frisch gelesene') + cut('async function cmUnl', 'async function cmStockRead') + ';this.cmUnl=cmUnl', c);
  return { seen, ask: (idProduct, game, x = {}) => c.cmUnl(JSON.stringify({ article: { idArticle: 7, idProduct, count: 2, ...x } }), game) }; };
test('Erweiterung: Zubehör aus Spiel 99 darf weg, Einzelkarten und Unbekanntes nie', async () => {
  const e = ext(); assert.equal(await e.ask(10, 99), 'ok'); assert.equal(e.seen[7].c, 2);
  assert.match(await e.ask(5001, 99), /steht nicht im Katalog/); assert.match(await e.ask(9001, 99), /steht nicht im Katalog/); assert.match(await e.ask(10, 99, { condition: 'NM' }), /Einzelkarte/);
  assert.match(await e.ask(5001, 1), /steht nicht im Katalog/); assert.equal(await e.ask(9001, 1), 'ok'); assert.match(await e.ask(10, 98), /nicht ladbar/);
});
