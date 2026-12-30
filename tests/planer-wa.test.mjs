// Aufruf: node --test tests/planer-wa.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../js/planer-kern.js'; import * as W from '../js/planer-wa.js';
const T = K.heute(), P = n => K.plus(T, n);
const neu = (e = {}) => { const o = K.leer(); K.startwerte(o, T); K.setze(o, 'events', 'e', { name: 'Skirmish', spiel: 'Riftbound', datum: P(6), beginn: '12:30', einlass: '12:00', geld: '15', anm: 'Webshop', stand: 'Fixiert', ticket: 'https://shop.hivegames.at/shop/p0044471-riftbound-49290', ...e }); return o; };
const st = (o, tag = T) => W.faellig(o, tag).map(f => f.stufe);

test('Ankündigung ab 7 Tage vorher, Erinnerung ab dem Vortag, wöchentliche nie', () => {
  assert.deepEqual(st(neu({ datum: P(8) })), []); assert.deepEqual(st(neu({ datum: P(7) })), ['woche']); assert.deepEqual(st(neu({ datum: P(2) })), ['woche']);
  assert.deepEqual(st(neu({ datum: P(1) })), ['tag']); assert.deepEqual(st(neu({ datum: T })), ['tag']); assert.deepEqual(st(neu({ datum: P(-1) })), []);
});
test('Nicht fixierte Events und offene Zeiträume kommen nicht vor', () => {
  for (const s of ['Platzhalter', K.RESERVIERT, 'Noch nicht genehmigt', 'Abgesagt']) assert.deepEqual(st(neu({ stand: s })), []);
  assert.deepEqual(st(neu({ bis: P(20) })), []);
});
test('Monatliche Serie kommt vor', () => {
  const o = K.leer(), d = P(5); K.setze(o, 'serien', 'm', { name: 'Monat', spiel: 'Pokémon', art: 'monat', tag: K.wtag(d), n: Math.ceil(+d.slice(8) / 7), von: T, bis: '', orte: [] });
  if (Math.ceil(+d.slice(8) / 7) < 5) assert.deepEqual(st(o), ['woche']);
});
test('Abhaken: Ankündigung erledigt, am Vortag kommt die Erinnerung', () => {
  const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p'); assert.deepEqual(st(o), []); assert.deepEqual(st(o, P(5)), ['tag']);
  W.vergiss(o, 'E:e~woche'); assert.deepEqual(st(o), ['woche']);
});
test('Schon früher verschickt ersetzt die Ankündigung nicht', () => {
  const o = neu({ datum: P(20) }); W.merke(o, { key: 'E:e', stufe: 'frueh', t: W.finde(o, 'E:e') }, 'p'); assert.deepEqual(st(o, P(13)), ['woche']);
});
test('Änderung nach dem Verschicken: Korrektur, danach Ruhe', () => {
  const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p'); K.setze(o, 'events', 'e', { beginn: '13:00' });
  const [f] = W.faellig(o, T); assert.equal(f.stufe, 'korr'); assert.match(W.nachricht(f, T), /Neuer Beginn: 13:00 Uhr \(statt 12:30 Uhr\)/); assert.doesNotMatch(W.nachricht(f, T), /Startgeld/);
  o.wa['E:e~woche'].t -= 1000; W.merke(o, f, 'p'); assert.deepEqual(st(o), []);
});
test('Absage, Löschen und Verschieben nach dem Verschicken', () => {
  for (const [fn, re] of [[o => K.setze(o, 'events', 'e', { stand: 'Abgesagt' }), /Abgesagt: Skirmish/], [o => K.loesche(o, 'events', 'e'), /Abgesagt: Skirmish/], [o => K.setze(o, 'events', 'e', { stand: 'Platzhalter' }), /Noch nicht fix: Skirmish/]]) {
    const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p'); fn(o); const l = W.faellig(o, T); assert.equal(l.length, 1); assert.match(W.nachricht(l[0], T), re);
    o.wa['E:e~woche'].t -= 1000; W.merke(o, l[0], 'p'); assert.deepEqual(st(o), []);
  }
});
test('Ausgelassen: keine Korrektur nötig', () => { const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p', true); K.setze(o, 'events', 'e', { stand: 'Abgesagt' }); assert.deepEqual(st(o), []); });
test('Neues Datum: zur gegebenen Zeit wieder eine Ankündigung', () => {
  const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p'); K.setze(o, 'events', 'e', { datum: P(30) }); const [f] = W.faellig(o, T); assert.match(W.nachricht(f, T), /Neues Datum/);
  o.wa['E:e~woche'].t -= 1000; W.merke(o, f, 'p'); assert.deepEqual(st(o), []); assert.deepEqual(st(o, P(23)), ['woche']);
});
test('Text: Ticket-Link, wenige, ausverkauft', () => {
  const o = neu(), [f] = W.faellig(o, T), n = x => W.nachricht(f, T, x);
  assert.match(n(), /Tickets: https:\/\/shop/); assert.doesNotMatch(n(), /wenige/); assert.match(n({ rest: 3, knapp: true }), /wenige Tickets verfügbar!\nTickets: /);
  assert.match(n({ rest: 0, knapp: true }), /ausverkauft/); assert.doesNotMatch(n({ rest: 0 }), /https/); assert.match(n(), /^\*Skirmish\*\n/);
  assert.equal(W.mitWenige(W.mitWenige(n(), true), false), n()); assert.equal(W.mitWenige(n(), true), n({ knapp: true }));
});
test('Artikelnummer aus dem Shop-Link, Grenze einstellbar', () => {
  assert.equal(W.ticketNr('https://shop.hivegames.at/shop/p0044471-riftbound-9-janner-2027-49290?category=214'), 49290); for (const u of ['https://example.org/x-1', 'https://shop.hivegames.at/shop/category/tickets-5', 'https://shop.hivegames.at/shop/category/tickets-5/page/2', 'https://shop.hivegames.at/shop/page/2']) assert.equal(W.ticketNr(u), 0); assert.equal(W.istLink('javascript:alert(1)'), false);
  assert.equal(W.grenze({}), 5); assert.equal(W.grenze({ einst: { wa: { knapp: '10' } } }), 10); assert.equal(W.grenze({ einst: { wa: { knapp: '0' } } }), 0);
});
test('Noch nicht bestätigt am selben Tag ist nicht „verschoben“, wöchentlich gewordene Serie schweigt', () => {
  const o = neu(); W.merke(o, W.faellig(o, T)[0], 'p'); K.setze(o, 'events', 'e', { stand: 'Noch nicht genehmigt' }); assert.match(W.nachricht(W.faellig(o, T)[0], T), /Noch nicht fix/);
  K.setze(o, 'events', 'e', { bis: P(20) }); assert.match(W.nachricht(W.faellig(o, T)[0], T), /Verschoben/);
  const d = P(5), q = K.leer(); K.setze(q, 'serien', 'm', { name: 'M', spiel: 'Pokémon', art: 'woche', tag: K.wtag(d), von: T, bis: '', beginn: '12:00', orte: [] }); K.setze(q, 'wa', `S:m|${d}~woche`, { snap: { name: 'M', datum: d, stand: 'Fixiert', beginn: '11:00' }, t: Date.now() }); assert.deepEqual(st(q), []);
});
