// Aufruf: node --test tests/planer.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../js/planer-kern.js'; import { merge } from '../js/store.js';
const H = '2027-01-04'; // Montag
const neu = () => { const o = K.leer(); K.startwerte(o, H); return o; };
const an = (o, sid, d) => { const s = { id: sid, ...o.serien[sid] }; return K.serienTermin(o, s, K.serienTage(o, s, d, d)[0]); };

test('Serie ab Stichtag: frühere Termine bleiben, eigens geänderte auch', () => {
  const o = neu(); K.setze(o, 'ausnahmen', 'fr-pkm|2027-02-12', { beginn: '16:00' }); K.serieAb(o, 'fr-pkm', '2027-02-05', { geld: '6' });
  assert.equal(an(o, 'fr-pkm', '2027-01-29').geld, '5'); assert.equal(an(o, 'fr-pkm', '2027-02-05').geld, '6');
  const x = an(o, 'fr-pkm', '2027-02-12'); assert.equal(x.beginn, '16:00'); assert.equal(x.geld, '6');
});
test('Frühere Serienänderung überschreibt spätere nur in den geänderten Feldern', () => {
  const o = neu(); K.serieAb(o, 'fr-pkm', '2027-03-05', { geld: '8', beginn: '18:00' }); K.serieAb(o, 'fr-pkm', '2027-02-05', { geld: '6' });
  const x = an(o, 'fr-pkm', '2027-03-12'); assert.equal(x.geld, '6'); assert.equal(x.beginn, '18:00');
});
test('Schließtag: wöchentlich entfällt, monatlich rückt eine Woche', () => {
  const o = neu(); K.setze(o, 'zu', '2027-01-08', { grund: 'x' }); assert.equal(an(o, 'fr-pkm', '2027-01-08').stand, 'Abgesagt');
  K.setze(o, 'serien', 'm', { name: 'M', spiel: 'Pokémon', art: 'monat', tag: 5, n: 2, von: H, bis: '', zuRegel: 'woche', orte: [] });
  assert.deepEqual(K.serienTage(o, { id: 'm', ...o.serien.m }, H, '2027-02-28').map(t => t.datum), ['2027-01-15', '2027-02-12']);
});
test('Monatlich verschoben, wenn der reguläre Tag geschlossen ist', () => {
  const o = neu(); K.setze(o, 'serien', 'm', { name: 'M', spiel: 'Pokémon', art: 'monat', tag: 5, n: 2, von: H, bis: '', zuRegel: 'woche', orte: [] }); K.setze(o, 'zu', '2027-02-12', { grund: 'x' });
  const t = K.serienTage(o, { id: 'm', ...o.serien.m }, '2027-02-01', '2027-02-28'); assert.equal(t[0].datum, '2027-02-19'); assert.equal(t[0].wv, '2027-02-12');
});
test('Haken gehen nur bei Angaben auf, die an dem Ort stehen', () => {
  const o = neu(); K.setze(o, 'events', 'e', { name: 'A', spiel: 'Pokémon', datum: '2027-02-06', beginn: '11:00', geld: '15', stand: 'Fixiert', orte: ['homepage', 'webshop'] });
  const t = () => K.eventTermin({ id: 'e', ...o.events.e }), offen = () => K.orteVon(o, t()).filter(x => x.offen).map(x => x.ort);
  assert.deepEqual(offen(), ['homepage', 'webshop']); for (const x of ['homepage', 'webshop']) K.hake(o, t(), x, 'p'); assert.deepEqual(offen(), []);
  K.setze(o, 'events', 'e', { beginn: '12:00' }); assert.deepEqual(offen(), ['homepage']);
  K.setze(o, 'events', 'e', { stand: 'Abgesagt' }); assert.deepEqual(offen(), ['homepage', 'webshop']);
  assert.ok(!/12:00/.test(K.kopiertext(t(), true))); assert.ok(/12:00/.test(K.kopiertext(t())));
});
test('Neue Serienänderung öffnet den Homepage-Haken der Serie', () => {
  const o = neu(), r = () => K.orteVon(o, K.reihe({ id: 'fr-pkm', ...o.serien['fr-pkm'] })).find(x => x.ort === 'homepage'); assert.equal(r().offen, false);
  K.setze(o, 'ausnahmen', 'fr-pkm|2027-02-12', { weg: 'x' }); assert.equal(r().offen, true);
});
test('Meldung geht an Zuständige und immer Informierte, eigene zählt nicht als neu', () => {
  const o = neu(); for (const [i, im] of [['a', true], ['b', false], ['c', false]]) K.setze(o, 'personen', i, { name: i, immer: im }); K.setze(o, 'spiele', 'sp-0', { zust: ['b'] });
  const id = K.melde(o, { wer: 'b', titel: 't', spiele: ['Pokémon'] }); assert.deepEqual(o.log[id].an.sort(), ['a', 'b']);
  assert.equal(K.ungelesen(o, 'a').length, 1); assert.equal(K.ungelesen(o, 'b').length, 0); assert.equal(K.ungelesen(o, 'c').length, 0); K.lies(o, [id], 'a'); assert.equal(K.ungelesen(o, 'a').length, 0);
});
test('Zwei PCs: verschiedene Felder desselben Events bleiben beide erhalten', () => {
  const o = neu(); K.setze(o, 'events', 'e', { name: 'A', beginn: '11:00', geld: '5' }); const p = structuredClone(o);
  K.setze(o, 'events', 'e', { beginn: '12:00' }); K.setze(p, 'events', 'e', { geld: '7' }); const m = merge(o, p).events.e; assert.equal(m.beginn, '12:00'); assert.equal(m.geld, '7');
});
test('Kopie hat kein Datum, keine Jahreszahl und ist Platzhalter', () => { const k = K.kopie({ name: 'Cup 2026', datum: '2026-05-01', stand: 'Fixiert', hp: '9' }); assert.deepEqual([k.name, k.datum, k.stand, k.hp], ['Cup', '', 'Platzhalter', '']); });
test('Abgleich: Lücke zwischen eingefügten Zeiträumen gilt nicht als fehlend', () => {
  const o = neu(), f = d => ({ id: 82937, title: 'P', start: d + 'T17:00:00', visible: true, excerpt: 'Startgeld: € 6' }), F = K.liesHomepage(JSON.stringify([f('2027-01-08'), f('2027-02-19')]));
  const r = K.vergleiche(o, F, [['2027-01-08', '2027-01-08'], ['2027-02-19', '2027-02-19']], H).funde.filter(x => x.t.sid === 'fr-pkm'); assert.equal(r.length, 2); assert.ok(r.every(x => x.art === 'anders'));
  assert.ok(K.vergleiche(o, F, null, H).funde.some(x => x.t.sid === 'fr-pkm' && x.art === 'fehlt')); assert.throws(() => K.liesHomepage('<html>'));
});
test('Beträge', () => { assert.deepEqual([K.euro('0'), K.euro('7.5'), K.euro('15'), K.euro('')], ['gratis', '€ 7,50', '€ 15', '']); });
test('Abgleich erkennt ein im Planer angelegtes Event ohne Kalender-Nummer', () => {
  const o = K.leer(); K.setze(o, 'events', 'e', { name: 'Prerelease Nauctis', spiel: 'Magic: The Gathering', datum: '2027-01-29', beginn: '18:30', geld: '35', stand: 'Fixiert', orte: ['homepage'], hp: '' });
  const F = K.liesHomepage(JSON.stringify([{ id: 5, title: 'MTG Prerelease: Nauctis', start: '2027-01-29T18:30:00', visible: true }, { id: 6, title: 'MTG Booster Draft', start: '2027-01-29T18:30:00', visible: true }, { id: 7, title: 'x', start: 'kaputt' }]));
  const r = K.vergleiche(o, F, null, H); assert.deepEqual(r.erkannt, [{ eid: 'e', hp: '5' }]); assert.equal(r.funde.length, 0); assert.deepEqual(r.neu.map(f => f.hp), ['6']);
});
test('Webshop-Text enthält nie eine Uhrzeit, auch nicht aus dem Hinweis', () => {
  const t = i => K.kopiertext(K.eventTermin({ id: 'x', name: 'A', spiel: 'Pokémon', datum: '2027-02-06', beginn: '11:00', einlass: '10:30', geld: '15', info: i }), true);
  for (const i of ['Einlass ab 10:30', 'Deckbau um 19 Uhr', 'ab 10.30 Uhr']) assert.ok(!/Hinweis|Uhr|:30/.test(t(i)), i); assert.ok(/Hinweis: Decklistenpflicht/.test(t('Decklistenpflicht')));
});
test('Event mit Zeitraum: nicht in der Tagesliste, nicht fehlend, erinnert ans Datum', () => {
  const o = K.leer(); K.setze(o, 'events', 'n', { name: 'Nike', spiel: 'One Piece', datum: '2027-02-01', bis: '2027-04-30', stand: 'Fixiert', orte: ['homepage'] });
  assert.equal(K.termine(o, H, '2027-12-31').length, 0); assert.equal(K.offene(o, '2027-03-01', '2027-03-02').length, 1);
  const a = K.aufgaben(o, '2027-03-01'); assert.equal(a.length, 1); assert.equal(a[0].fix, true); assert.equal(a[0].orte.length, 0); assert.equal(K.aufgaben(o, '2027-05-01').length, 0);
  const F = K.liesHomepage(JSON.stringify([{ id: 1, title: 'x', start: '2027-01-30T10:00:00' }, { id: 1, title: 'x', start: '2027-05-30T10:00:00' }])); assert.equal(K.vergleiche(o, F, null, H).funde.length, 0);
  K.setze(o, 'events', 'n', { datum: '2027-03-06', bis: '' }); assert.deepEqual(K.aufgaben(o, '2027-03-01')[0].orte.map(x => x.ort), ['homepage']);
});
test('Abgleich verwechselt Events verschiedener Spiele nicht und bietet Zeitraum-Events nicht doppelt an', () => {
  const o = K.leer(), b = { datum: '2027-01-29', stand: 'Fixiert', orte: ['homepage'], hp: '', geld: '' };
  K.setze(o, 'events', 'p', { ...b, name: 'Pokémon Prerelease Glurak', spiel: 'Pokémon', beginn: '18:30' }); K.setze(o, 'events', 'm', { ...b, name: 'MTG Prerelease Nauctis', spiel: 'Magic: The Gathering', beginn: '18:30' });
  K.setze(o, 'events', 'n', { ...b, name: 'One Piece Nike Turnier', spiel: 'One Piece', datum: '2027-01-20', bis: '2027-02-10', beginn: '', stand: 'Platzhalter' });
  const r = K.vergleiche(o, K.liesHomepage(JSON.stringify([{ id: 5, title: 'MTG Prerelease: Nauctis', start: '2027-01-29T18:30:00' }, { id: 6, title: 'One Piece Nike Turnier', start: '2027-01-29T12:00:00' }])), null, H);
  assert.deepEqual(r.erkannt, [{ eid: 'm', hp: '5' }]); assert.deepEqual(r.funde.map(x => [x.t.eid, x.art]), [['p', 'fehlt']]); assert.equal(r.neu.length, 0);
});
test('Webshop-Text: Schreibweisen von Uhrzeiten, aber keine Preise oder Dauern', () => {
  const t = (n, i) => K.kopiertext(K.eventTermin({ id: 'x', name: n, spiel: 'Pokémon', datum: '2027-02-06', info: i }), true);
  for (const i of ['Einlass 18.30', 'Start 18h30', 'Check-in 9.45']) assert.ok(!/Hinweis/.test(t('A', i)), i); for (const i of ['2 h Deckbau', 'Aufpreis € 7.50', 'Anmeldung bis 29.01.2027']) assert.ok(/Hinweis/.test(t('A', i)), i);
  assert.ok(t('Cup 12-15 Uhr', '').startsWith('Cup\n'));
});
test('Reserviert: nirgends einzutragen, erinnert ans Nachfragen und hält den Tag frei', () => {
  const o = K.leer(), b = { spiel: 'One Piece', datum: '2027-02-27', orte: ['homepage'], beginn: '', geld: '' }, art = (id, tag) => K.hinweise(o, K.eventTermin({ id, ...o.events[id] }), tag).map(h => h.art);
  K.setze(o, 'events', 'n', { ...b, name: 'Nike', stand: K.RESERVIERT, zusage: 'Bandai' }); K.setze(o, 'events', 'y', { ...b, name: 'YGO', spiel: 'Yu-Gi-Oh!', stand: 'Platzhalter' });
  const a = K.aufgaben(o, '2027-01-02').filter(x => x.t.eid === 'n'); assert.equal(a.length, 1); assert.equal(a[0].frag, true); assert.equal(a[0].orte.length, 0);
  assert.deepEqual(art('n', '2027-01-02'), ['zusage']); assert.ok(art('y', '2027-01-02').includes('reserviert')); assert.deepEqual(K.reservierungen(o, ['2027-02-27']).map(e => e.id), ['n']);
  K.setze(o, 'events', 'n', { gefragt: '2027-01-02' }); assert.equal(K.aufgaben(o, '2027-01-15').length, 0); assert.equal(K.aufgaben(o, '2027-01-16').length, 1); assert.deepEqual(art('n', '2027-01-15'), ['wartet']);
  const F = K.liesHomepage(JSON.stringify([{ id: 1, title: 'x', start: '2027-02-20T10:00:00' }, { id: 2, title: 'y', start: '2027-03-05T10:00:00' }])); assert.equal(K.vergleiche(o, F, null, '2027-02-20').funde.length, 0);
  K.setze(o, 'events', 'n', { stand: 'Fixiert' }); assert.deepEqual(K.aufgaben(o, '2027-01-15')[0].orte.map(x => x.ort), ['homepage']); assert.ok(!art('y', '2027-01-15').includes('reserviert'));
});
test('Mitarbeiter aus der App: einmal anlegen, gleiche Namen verknüpfen, Entfernte bleiben weg', () => {
  const o = K.leer(); K.setze(o, 'personen', 'p1', { name: 'Anna' }); const l = [{ k: 'AN', n: 'anna' }, { k: 'BE', n: 'Ben' }];
  assert.equal(K.leute(o, l), true); assert.equal(o.personen.p1.kuerzel, 'AN'); assert.equal(o.personen['m-BE'].name, 'Ben'); assert.equal(K.leute(o, l), false);
  for (const [id, k] of [['m-BE', 'BE'], ['p1', 'AN']]) { K.loesche(o, 'personen', id); K.setze(o, 'raus', k, { name: k }); }
  assert.equal(K.leute(o, l), false);
});
