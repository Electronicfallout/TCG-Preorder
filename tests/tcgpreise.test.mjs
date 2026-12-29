// Aufruf: node --test tests/tcgpreise.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import * as M from '../js/tcgpreise.js';
const d = (price, power = true, country = 'AT') => ({ seller: 'h' + price, price, power, country });

test('Vergleichsgruppe: Powerseller AT vor Händlern AT vor Deutschland', () => {
  assert.equal(M.refGroup([d(9, false), d(10), d(11)]).base, 10); assert.equal(M.refGroup([d(9, false), d(10), d(11)]).src, 'Powerseller AT');
  assert.equal(M.refGroup([d(9, false), d(10)]).base, 9); assert.equal(M.refGroup([d(9, false), d(10)]).src, 'Händler AT');
  const g = M.refGroup([d(12)], [d(10, true, 'DE'), d(13, true, 'DE')]); assert.equal(g.base, 10); assert.equal(g.src, 'AT + DE');
  assert.equal(M.refGroup([], [d(10, true, 'DE')]).src, 'nur DE'); assert.equal(M.refGroup([], []).base, null);
});
test('Einzelner Ausreißer nach unten zählt nicht', () => { const g = M.refGroup([d(5), d(10), d(11)]); assert.equal(g.base, 10); assert.equal(g.odd.price, 5); assert.equal(M.refGroup([d(8), d(10)]).base, 8); });
test('Ladenhüter: auch unter EK, mit Minus; nie unter den Markt; schon günstig → kein Vorschlag', () => {
  const g = M.refGroup([d(11.9), d(12.5)]); assert.deepEqual(M.verdict(17, 19.8, g, 'alt'), { st: 'high', price: 11.5, minus: 8.3 });
  assert.deepEqual(M.verdict(11.5, 5, g, 'alt'), { st: 'cheap', price: null, minus: 0 }); assert.equal(M.verdict(5, 5, M.refGroup([]), 'alt').st, 'none');
});
test('Set: zu günstig hinauf, über Markt hinunter, dazwischen passt; übernommener Preis passt danach', () => {
  const g = M.refGroup([d(64.95), d(70)]); assert.equal(M.verdict(50, 30, g, 'set').price, 64.5); assert.equal(M.verdict(64.5, 30, g, 'set').st, 'ok'); assert.equal(M.verdict(70, 30, g, 'set').st, 'ok');
  assert.equal(M.verdict(80, 30, g, 'set').price, 64.5); assert.equal(M.verdict(50, 30, M.refGroup([d(50), d(51)]), 'set').st, 'ok');
});
test('Freie Menge', () => {
  assert.deepEqual(M.freeOf({ qty: 0, inc: 70, out: 18 }), { total: 70, sold: 18, free: 52, hand: false, known: true });
  assert.equal(M.freeOf({ qty: 0, inc: 0, out: 2, app: 3, fix: 25 }).free, 20); assert.equal(M.freeOf({ qty: 10, inc: 0, out: 2, fix: 25 }).free, 8); // Ware da → fixe Menge zählt nicht doppelt
  assert.equal(M.freeOf({ qty: 0, inc: 0, out: 2 }).known, false);
});
test('Zuordnung: Art muss stimmen, Codes über Einzelkarten, Unsicheres nicht als eindeutig', () => {
  const P = ['Radiance Booster', 'Radiance Booster Box', 'Radiance Case (6x Booster Box)', 'Origins Booster Box'].map((name, i) => ({ id: i, name, exp: 1 }));
  const s = M.suggest('Riftbound - Radiance Booster Display (24 Packs) - EN', P)[0]; assert.equal(s.p.name, 'Radiance Booster Box'); assert.ok(s.sure);
  assert.equal(M.suggest('Riftbound - Legacy Booster - EN', P).length, 0);
  const O = [{ id: 1, name: "The Azure Sea's Seven Booster Box", exp: 6432 }, { id: 2, name: "The Azure Sea's Seven Booster Box (Asia Region Legal)", exp: 6411 }, { id: 3, name: 'The Time of Battle Booster Box', exp: 6457 }], C = [['OP14', 6432, 149], ['OP14', 6411, 149], ['OP14', 6457, 2]];
  const o = M.suggest('One Piece Card Game Booster Display OP-14 (24 Packs) - EN', O, 1, C)[0]; assert.equal(o.p.id, 1); assert.ok(o.sure);
});
test('Hersteller-Link: passt / fehlt / falsch', () => {
  const p = { name: 'Radiance Booster Box' }, n = 'Riftbound - Radiance Booster Display - EN', c = (l, q = p, nm = n) => M.linkCheck(l, nm, q, x => x === p.name).st;
  assert.equal(c('Radiance Booster Box;EN'), 'ok'); assert.equal(c(''), 'fehlt'); assert.equal(c('https://www.blackfire.eu/x'), 'falsch'); assert.equal(c('Radiance Booster Box'), 'falsch'); assert.equal(c('Radiance Booster Box;DE'), 'falsch'); assert.equal(c('Radiance Display;EN'), 'falsch');
  const z = { name: 'Gamegenic Bastion 100+ XL (Blue)', acc: true, exp: 0 }; assert.equal(c(z.name, z, 'Gamegenic - Bastion'), 'ok'); assert.equal(c('', { ...z, exp: 5 }, 'x'), 'motiv'); assert.equal(c('abc', { ...z, exp: 5 }, 'x'), 'falsch');
  assert.equal(M.linkCheck('', n, p).want, 'Radiance Booster Box;EN'); assert.equal(M.linkCheck('', 'x', { ...z, exp: 5 }).want, '');
});
test('Sprache auch mitten im Namen, Suche zeigt sonst ähnliche Namen', () => {
  assert.equal(M.artLang('FaB Blitz Deck - EN Heavy Hitters'), 'EN'); assert.equal(M.artLang('MTG - Nauctis Booster - DE'), 'DE'); assert.equal(M.artLang('Lorcana Portfolio B Stitch'), '');
  const P = [{ name: 'Portfolio "Stitch"' }, { name: 'Booster Box' }]; assert.equal(M.search('portfolio b stitch', P)[0].name, 'Portfolio "Stitch"'); assert.equal(M.search('xyz', P).length, 0);
});
test('Günstigerer Händler ohne Powerseller-Status wird gezeigt, zählt aber nicht; Sealed ohne Sprache ohne Link-Vorschlag', () => {
  const g = M.refGroup([d(9, false), d(14), d(15)]); assert.equal(g.base, 14); assert.equal(g.other.price, 9); assert.equal(M.refGroup([d(9, false), d(14)]).other, null);
  assert.equal(M.linkCheck('', 'Radiance Booster Display', { name: 'Radiance Booster Box' }).want, '');
});
