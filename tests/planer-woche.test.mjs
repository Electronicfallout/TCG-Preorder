// Aufruf: node --test tests/planer-woche.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../js/planer-kern.js'; import * as P from '../js/planer-woche.js';
const M = '2027-01-04', b = { einlass: '', geld: '', stand: 'Fixiert', orte: [], bis: '' };
function neu() {
  const o = K.leer(); K.startwerte(o, '2026-12-30'); K.setze(o, 'serien', 'fr-draft', { name: 'MTG Boosterdraft', spiel: 'Magic: The Gathering', art: 'woche', tag: 5, von: '2026-12-30', bis: '', beginn: '18:30', orte: [] });
  K.setze(o, 'zu', '2027-01-06', { grund: 'Heilige Drei Könige' }); K.setze(o, 'events', 'sk', { ...b, name: 'Summoner Skirmish', spiel: 'Riftbound', datum: '2027-01-09', beginn: '12:30' }); return o;
}
const x = (o, m = M) => P.woche(o, m);
test('Woche und Titel', () => {
  assert.equal(P.naechste('2026-12-30'), M); assert.equal(P.naechste('2027-01-03'), M); assert.equal(P.naechste(M), M); assert.equal(P.naechste('2027-01-05'), '2027-01-11');
  assert.equal(P.titelVorschlag(x(neu())), 'VERANSTALTUNGEN 4. - 9. JÄNNER 2027'); assert.equal(P.titelVorschlag(x(neu(), '2026-11-30')), 'VERANSTALTUNGEN 30. NOV. - 5. DEZ. 2026'); assert.equal(P.titelVorschlag(x(neu(), '2026-12-28')), 'VERANSTALTUNGEN 28. DEZ. 2026 - 2. JÄN. 2027');
});
test('Begleittext wie im Plan', () => assert.equal(P.begleittext(x(neu())), `🌟 Diese Woche ist unser Shop am Mittwoch (Heilige Drei Könige) geschlossen!

Am Samstag bei uns: Riftbound Summoner Skirmish

ℹ️ weitere Infos über unsere Veranstaltungen auf unserer Webseite unter "Events"

📆 Unser Programm für die Woche vom 4. - 9. Jänner 2027

Donnerstag:
18:00 Flesh and Blood Armory Event
18:30 MTG Turnier
19:00 One Piece Store Tournament

Freitag:
15:00 Yu-Gi-Oh! Turnier | Advanced
17:00 Pokémon Turnier | Standard
18:30 MTG Boosterdraft
19:00 Riftbound Turnier

Samstag:
12:30 Riftbound Summoner Skirmish
13:30 Yu-Gi-Oh! Turnier | Advanced`));
test('Spalten haben gleich viele Zeilen', () => {
  for (const l of [true, false]) { const n = ['tag', 'bild', 'zeit'].map(k => P.spalte(x(neu()), k, l).split('\n').length); assert.deepEqual(n, l ? [13, 13, 13] : [10, 10, 10]); }
  assert.match(P.spalte(x(neu()), 'tag', true), /^Mittwoch\n\nDonnerstag\n\n\n\nFreitag/); assert.match(P.spalte(x(neu(), '2027-01-11'), 'zeit', true), /^ab 18:00\n18:30\n19:00/);
});
test('Änderungen gelten nur für die Woche, Planeränderungen kommen sonst weiter an', () => {
  const o = neu(), z = () => x(o).zeilen.find(y => y.key === 'E:sk'), w = z(); P.zeileSetzen(o, M, w, { ...w, bild: 'Skirmish!' });
  assert.equal(z().bild, 'Skirmish!'); K.setze(o, 'events', 'sk', { beginn: '13:00' }); assert.equal(z().zeit, '13:00'); assert.equal(z().zeitAnders, false);
  const v = z(); P.zeileSetzen(o, M, v, { ...v, zeit: '14:00' }); K.setze(o, 'events', 'sk', { beginn: '12:00' }); assert.equal(z().zeit, '14:00'); assert.equal(z().zeitAnders, true);
  P.zurueck(o, M); assert.equal(z().bild, 'Riftbound Summoner Skirmish'); assert.equal(z().zeit, '12:00');
});
test('Ausblenden, verschieben, eigene Zeile, immer so', () => {
  const o = neu(), n = () => x(o).zeilen.filter(y => y.datum === '2027-01-09').map(y => y.key);
  P.schiebe(o, M, 'E:sk', 1); assert.deepEqual(n(), ['S:sa-ygo|2027-01-09', 'E:sk']); P.aendere(o, M, 'E:sk', { aus: true }); assert.doesNotMatch(P.begleittext(x(o)), /Skirmish/);
  P.aendere(o, M, 'n_1', { datum: '2027-01-10', bild: 'Brettspieltag', text: 'Brettspieltag', zeit: '14:00' }); assert.match(P.begleittext(x(o)), /4\. - 10\. Jänner[^]*Sonntag:\n14:00 Brettspieltag$/);
  const z = x(o).zeilen.find(y => y.key.startsWith('S:do-mtg')); P.immerSo(o, z, { ...z, text: 'Magic Donnerstag' }); assert.match(P.begleittext(x(o, '2027-01-11')), /18:30 Magic Donnerstag/);
});
test('Einleitung von Hand bleibt, Hinweis bei neuem Vorschlag', () => {
  const o = neu(), v = P.feld(x(o), 'einl').v; K.setze(o, 'wp', M, { einl: { v: 'Hallo', basis: v } }); assert.deepEqual([P.feld(x(o), 'einl').v, P.feld(x(o), 'einl').neu], ['Hallo', false]);
  K.setze(o, 'events', 'sk', { stand: 'Abgesagt' }); assert.deepEqual([P.feld(x(o), 'einl').v, P.feld(x(o), 'einl').neu], ['Hallo', true]);
});
test('Nach dem Kopieren geänderte Termine werden gemeldet', () => {
  const o = neu(); P.merkeKopie(o, M); assert.deepEqual(P.seither(x(o)), []); K.setze(o, 'events', 'sk', { beginn: '11:00' }); P.merkeKopie(o, M);
  assert.deepEqual(P.seither(x(o)).map(y => y.text), ['Samstag 11:00 Riftbound Summoner Skirmish (bisher Samstag 12:30 Riftbound Summoner Skirmish)']); P.merkeKopie(o, M, true); assert.deepEqual(P.seither(x(o)), []);
});
test('Nicht fixierte Events stehen nicht im Text, Namen werden gekürzt', () => {
  const o = neu(); K.setze(o, 'events', 'sk', { stand: 'Platzhalter' }); assert.doesNotMatch(P.begleittext(x(o)), /Skirmish/); assert.equal(x(o).offen.length, 1);
  assert.equal(P.kurz("Magic: The Gathering Prerelease 'Nauctis - The Sunken Realm'", 'Magic: The Gathering'), "MTG Prerelease 'Nauctis - The Sunken Realm'"); assert.equal(P.kurz('One Piece - Store Treasure Cup Dezember 2026', 'One Piece'), 'One Piece - Store Treasure Cup'); assert.equal(P.kurz('Riftbound | League of Legends Trading Card Game: Legacy Pre-Rift Tournament', 'Riftbound'), 'Riftbound Legacy Pre-Rift Tournament');
});
