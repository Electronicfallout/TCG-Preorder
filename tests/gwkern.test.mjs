// Aufruf: node --test tests/gwkern.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../js/gwkern.js';
const z = (ss, n, ean, pc, m = 'BS:A', q = 1) => ({ ss, n, ean, pc, m, q, ek: 10, vk: 20 }), on = m => m === 'BS:A';

test('Vorwoche: neu, weg und geänderte Nummern', () => {
  const D = K.gwDiff([z('1-1', 'Panzer', '111', 'P1'), z('1-2', 'Held', '222', 'P2'), z('1-3', 'Buch', '333', 'P3', ''), z('1-4', 'Alt', '444', 'P4')],
    [z('1-1', 'Panzer', '119', 'P9'), z('9-2', 'Held', '222', 'P2'), z('1-3', 'Buch', '333', 'P3'), z('1-5', 'Neu', '555', 'P5')], on);
  assert.deepEqual(D.num.map(x => x.f.map(f => f[0])), [['SS-Code'], ['EAN', 'Artikelnummer']]);
  assert.deepEqual(D.modNeu.map(x => x.r.ss), ['1-3', '1-5']); assert.deepEqual(D.modWeg.map(x => x.r.ss), ['1-4']);
  assert.equal(D.pc[0], 'P1');
});
test('DE und EN mit gleichem SS-Code werden nicht vertauscht, alle Nummern neu = nur Vermutung', () => {
  const D = K.gwDiff([z('5-1', 'Buch DE', '1', 'A'), z('5-1', 'Buch EN', '2', 'B'), z('7-1', 'Drache', '7', 'C')], [z('5-1', 'Buch EN', '2', 'B'), z('5-1', 'Buch DE', '1', 'A'), z('8-1', 'DRACHE', '8', 'D')], on);
  assert.equal(D.num.length, 1); assert.equal(D.num[0].guess, true); assert.equal(D.neu.length + D.weg.length, 0);
});
test('Neue Auflage nur bei Lagerstand und echter Änderung', () => {
  const p = { ch: ['EAN'], oldEan: '111', newEan: '119', stock: 2 };
  assert.equal(K.gwEdition(p, '').length, 1); assert.equal(K.gwEdition({ ...p, stock: 0 }, ''), null);
  assert.equal(K.gwEdition(p, '111'), null); assert.equal(K.gwEdition({ ch: ['Lief.-Nr.'], oldCode: '98-05', newCode: '98-05 DE', stock: 1 }), null);
  assert.equal(K.gwEdition({ ch: [], stock: 1 }, '', ['P1', 'P9'])[0][0], 'Artikelnummer');
});
test('Nicht aufnehmen über SS-Code oder EAN, Liste nach 7 Tagen alt', () => {
  const M = { '1-1': { ean: '111' } }; assert.equal(K.gwSkipped(M, { ss: '1-1' }), '1-1'); assert.equal(K.gwSkipped(M, { ss: '2-2', ean: '111' }), '1-1'); assert.equal(K.gwSkipped(M, { ss: '2-2', ean: '9' }), '');
  assert.equal(K.gwOld(Date.now() - 8 * 864e5), true); assert.equal(K.gwOld(Date.now() - 6 * 864e5), false);
});
test('Nicht mehr nachbestellen: Kundenauftrag bleibt', () => {
  assert.equal(K.gwStopNeed({ cust: 3, stock: 1, back: 0, backAll: 0 }), 2); assert.equal(K.gwStopNeed({ cust: 0, stock: 0 }), 0); assert.equal(K.gwStopNeed({ cust: 2, stock: 0, back: 0, backAll: 2 }), 0);
});
test('Neue Auflage auch bei geändertem Herstellercode ohne Lieferantennummer', () => {
  assert.deepEqual(K.gwEdition({ stock: 2, ch: ['Herstellercode'], oldHerst: '48-12', newHerst: '48-99' }), [['SS-Code', '48-12', '48-99']]);
  assert.equal(K.gwEdition({ stock: 0, ch: ['Herstellercode'], oldHerst: '48-12', newHerst: '48-99' }), null);
});
test('Suche bei neuen Artikeln: SS-Code mit und ohne Bindestrich, EAN, Name', () => {
  const r = { ss: '48-30 DE', ean: '5011921000111', name: 'SPACE MARINES: LAND RAIDER' };
  for (const q of ['', '48-30', '4830', '48', '48-30 de', '501192100', 'raider space']) assert.equal(K.gwFind(q, r), true, q);
  for (const q of ['8-30', '48-31', '483 1', '0111', 'rhino']) assert.equal(K.gwFind(q, r), false, q);
});
test('Farben: geänderter Packungs-Barcode ist keine Meldung', () => {
  const D = K.gwDiff([z('21-01', 'Base', '9918', 'P1', 'BS:F', 6)], [z('21-01', 'Base', '9919', 'P1', 'BS:F', 6)], on);
  assert.equal(D.num.length, 0);
});
