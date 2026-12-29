// Aufruf: node --test tests/bfkorb.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { cgCalc, reach, shopOf } from '../js/cgkorb.js';
const cfg = { months: 6, cheap: 25 }, line = o => ({ pid: 1, lid: 1, sku: '72203', ean: '', name: 'A', qty: 1, lqty: 1, price: 20, stock: 0, sold: 9, out: 0, fresh: false, acc: false, ...o }), hit = o => ({ id: '118031', min: 1, step: 1, price: 20, stock: 'full', how: 'ean', name: 'A', ...o });
const one = (l, s, off = {}) => cgCalc([line(l)], { 1: s }, {}, off, cfg)[0];
test('EAN passt: angehakt, nur Nummer oder falscher Preis: nachfragen', () => {
  assert.equal(one({}, hit()).on, true); assert.equal(one({}, hit({ how: 'code' })).on, true);
  for (const s of [hit({ how: 'no' }), hit({ how: 'clash' }), hit({ how: 'code', price: 10 })]) { const e = one({}, s); assert.equal(e.on, false); assert.match(e.g.ask, /richtige Artikel/); assert.equal(e.zero, false); assert.equal(one({}, s, { 1: false }).on, true); }
});
test('Nicht lagernd: bleibt in etron stehen, nicht angehakt', () => { const e = one({}, hit({ stock: 'empty' })); assert.equal(e.on, false); assert.equal(e.zero, false); assert.equal(e.left, true); });
test('Nicht mehr gefunden: erst nach Haken auf 0', () => { const s = { gone: true, msg: 'nicht gefunden' }; assert.equal(one({}, s).zero, false); assert.equal(one({}, s, { 1: true }).zero, true); assert.equal(one({ lqty: 2, qty: 3 }, s, { 1: true }).zero, false); });
test('Reichweite', () => { assert.equal(reach(100, 322), 'reicht ca. 4 Monate'); assert.equal(reach(1, 0), ''); assert.equal(reach(1, 322), 'reicht ca. 1 Tag'); assert.equal(reach(4, 1), 'reicht ca. 4 Jahre'); });
test('Shop am Lieferantennamen', () => { assert.equal(shopOf('ADC Blackfire Entertainment GmbH'), 'bf'); assert.equal(shopOf('Cube Golem Deutschland GmbH & Co. KG'), 'de'); assert.equal(shopOf('Burst Spiele GmbH'), 'burst'); assert.equal(shopOf('Pegasus Spiele GmbH'), 'pegasus'); });
