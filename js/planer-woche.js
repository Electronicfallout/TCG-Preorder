// Event-Planer, Wochenplan (Tommy, 30.12.2026): Text für das Wochenbild in Canva und Begleittext für Instagram und Facebook.
// Nur Rechnen und Texte, verschickt oder gepostet wird nichts.
//   wp      "<Montag>": titel/einl { v, basis } von Hand geändert    "z_<termin>": Abweichung einer Zeile { bild, text, emoji, zeit, ab, farbig, aus, ord, plan }
//           "n_<id>": eigene Zeile { datum, … }    kop { t, z } was beim Kopieren dastand
//   wpname  "<termin ohne Datum>": { bild, text, emoji, ab } so heißt es künftig immer
import { liste, plus, wtag, WTL, termine, terminOffen, aktiv, setze } from './planer-kern.js';

const MON = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MKZ = ['Jän.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
const tg = d => +d.slice(8), mo = d => +d.slice(5, 7) - 1, jr = d => d.slice(0, 4);
export const montag = d => plus(d, -((wtag(d) + 6) % 7));
// Gepostet wird meist am Sonntag: ab Dienstag gilt die kommende Woche
export const naechste = d => wtag(d) === 1 ? d : plus(montag(d), 7);
const spanne = (a, b, m) => mo(a) === mo(b) ? `${tg(a)}. - ${tg(b)}. ${MON[mo(b)]} ${jr(b)}` : `${tg(a)}. ${m[mo(a)]}${jr(a) === jr(b) ? '' : ' ' + jr(a)} - ${tg(b)}. ${m[mo(b)]} ${jr(b)}`;

// ---------- Namen, wie sie in den bisherigen Posts stehen
const S0 = {
  'mi-cmd': { bild: 'MTG Commander Night - casual play', ab: true }, 'mi-pre': { bild: 'MTG Premodern Turnier' }, 'mi-op': { bild: 'One Piece Store Tournament' }, 'do-op': { bild: 'One Piece Store Tournament' }, 'do-mtg': { bild: 'MTG Turnier' },
  'fr-ygo': { bild: 'Yu-Gi-Oh! | Advanced', text: 'Yu-Gi-Oh! Turnier | Advanced' }, 'sa-ygo': { bild: 'Yu-Gi-Oh! | Advanced', text: 'Yu-Gi-Oh! Turnier | Advanced' }, 'fr-pkm': { bild: 'Pokémon TCG Turnier | Standard', text: 'Pokémon Turnier | Standard' }, 'fr-rb': { bild: 'Riftbound Turnier' } };
const VOR = { 'Magic: The Gathering': 'MTG', 'Yu-Gi-Oh!': 'Yu-Gi-Oh!', 'Pokémon': 'Pokémon', 'One Piece': 'One Piece', 'Riftbound': 'Riftbound', 'Flesh and Blood': 'Flesh and Blood', 'Lorcana': 'Lorcana' };
export function kurz(name, spiel) {
  const n = String(name || '').replace(/ONE PIECE( TCG)?/i, 'One Piece').replace(/Magic:? The Gathering|^Magic\b/i, 'MTG').replace(/Riftbound\s*\|\s*League of Legends(\s*(TCG|Trading Card Game))?:?/i, 'Riftbound')
    .replace(new RegExp(`\\s+(${MON.join('|')})\\s+20\\d\\d\\s*$`), '').replace(/\s+/g, ' ').trim(), v = VOR[spiel];
  return v && !n.toLowerCase().includes(v.toLowerCase()) ? `${v} ${n}` : n;
}
// Besondere Events: Emoji und Satz für die Einleitung. am = „Am Samstag“, n = Name im Begleittext mit Emoji
const REGEL = [
  [/tausch/i, '🔴', am => `${am} treffen sich unsere 🔴 Pokémon Sammler für einen Tausch-Nachmittag.`],
  [/pauper/i, '', am => `${am} treffen sich wieder unsere MTG Pauper Spieler für ein freundschaftliches Turnier.`],
  [/lig[ae].?cup/i, '🥇', am => `${am} gibt es beim 🥇 Pokémon Liga Cup für unsere Pokémon Trainer wieder wertvolle Championship Points zu erspielen.`],
  [/league.?challenge|liga.?herausforderung/i, '👑'], [/treasure.?cup/i, '🏴‍☠️'],
  [/academy/i, '🎓', am => `${am} könnt ihr bei der 🎓 MTG Academy wieder bei uns Magic: The Gathering lernen oder euch Deckbau-Tipps holen.`]];
const regel = t => REGEL.find(([r]) => r.test(t.name)) || [];
export const nameKey = t => t.art === 'serie' ? 'S:' + t.sid : 'N:' + String(t.name || '').toLowerCase().trim();
const lebt = r => r && !r.deleted;
export function grund(o, t) {
  const g = (t.art === 'serie' && S0[t.sid]) || {}, w = o.wpname?.[nameKey(t)], m = lebt(w) ? w : {}, bild = m.bild || g.bild || kurz(t.name, t.spiel), sonder = t.art === 'event' || o.serien?.[t.sid]?.art === 'monat';
  return { bild, text: m.text || g.text || (m.bild ? m.bild : bild), emoji: m.emoji ?? regel(t)[1] ?? '', ab: m.ab ?? g.ab ?? /tausch|academy|commander/i.test(t.name), zeit: t.beginn || '', farbig: sonder, aus: false };
}

// ---------- Die Woche: alle Zeilen mit den Änderungen von Hand
export const FELD = ['bild', 'text', 'emoji', 'zeit', 'ab', 'farbig', 'aus'];
export function woche(o, m) {
  const w = lebt(o.wp?.[m]) ? o.wp[m] : {}, so = plus(m, 6), alle = termine(o, m, so).filter(t => aktiv(t) && !terminOffen(t));
  const zeilen = alle.filter(t => t.stand === 'Fixiert').map(t => { const g = grund(o, t), a = w['z_' + t.key] || {}; return { ...g, ...Object.fromEntries(FELD.filter(k => a[k] != null).map(k => [k, a[k]])), ord: a.ord, key: t.key, datum: t.datum, t, plan: g.zeit, geaendert: FELD.some(k => k !== 'aus' && a[k] != null), zeitAnders: a.zeit != null && a.plan != null && a.plan !== g.zeit }; });
  for (const [k, a] of Object.entries(w)) if (k.startsWith('n_') && a) zeilen.push({ text: a.bild, emoji: '', zeit: '', ab: false, farbig: false, aus: false, ...a, key: k, eigen: true });
  zeilen.sort((a, b) => a.datum.localeCompare(b.datum) || (a.ord != null && b.ord != null ? a.ord - b.ord : 0) || (a.zeit || '99').localeCompare(b.zeit || '99') || a.bild.localeCompare(b.bild, 'de'));
  const zu = liste(o.zu).filter(z => z.id >= m && z.id <= so && wtag(z.id) !== 0).map(z => ({ datum: z.id, grund: z.grund || '' })).sort((a, b) => a.datum.localeCompare(b.datum));
  const ende = zeilen.some(z => z.datum === so && !z.aus) ? so : plus(m, 5);
  return { m, ende, zeilen, zu, offen: alle.filter(t => t.stand !== 'Fixiert'), w };
}
const sichtbar = x => x.zeilen.filter(z => !z.aus);
export const titelVorschlag = x => `VERANSTALTUNGEN ${spanne(x.m, x.ende, MKZ).toUpperCase()}`;

const und = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' und ' + l[l.length - 1];
const mitEmoji = z => (z.emoji ? z.emoji + ' ' : '') + z.text;
export function einlVorschlag(x) {
  const s = [], schon = new Set();
  if (x.zu.length) { // „laut Homepage“ und „Schließtag“ sind keine Gründe, die man postet
    const g = x.zu.map(z => WTL[wtag(z.datum)] + (z.grund && !/homepage|schließtag/i.test(z.grund) ? ` (${z.grund})` : '')); s.push(`🌟 Diese Woche ist unser Shop am ${und(g)} geschlossen!`, '');
  }
  for (const z of sichtbar(x)) {
    if (!z.t || !z.farbig || schon.has(z.text)) continue; schon.add(z.text);
    const am = 'Am ' + und([...new Set(sichtbar(x).filter(y => y.text === z.text).map(y => WTL[wtag(y.datum)]))]), r = regel(z.t)[2];
    s.push(r ? r(am) : `${am} bei uns: ${mitEmoji(z)}`);
  }
  if (s.length && s[s.length - 1] !== '') s.push('');
  s.push('ℹ️ weitere Infos über unsere Veranstaltungen auf unserer Webseite unter "Events"'); return s.join('\n');
}
// Von Hand geändert bleibt, auch wenn der Vorschlag inzwischen anders lautet (dann neu: true)
export function feld(x, k) { const v = k === 'titel' ? titelVorschlag(x) : einlVorschlag(x), a = x.w[k]; return a && a.v != null && a.v !== v ? { v: a.v, hand: true, neu: a.basis !== v, vorschlag: v } : { v, hand: false, neu: false, vorschlag: v }; }

const zeitText = z => z.zeit ? (z.ab ? 'ab ' : '') + z.zeit : '';
// Zeilen im Bild, Tag nur in der ersten Zeile. zwischen = Leerzeile vor jedem neuen Tag, in allen Spalten gleich, damit sie nebeneinander passen
export function bildZeilen(x, zwischen = true) {
  const tage = [...new Set([...sichtbar(x).map(z => z.datum), ...x.zu.map(z => z.datum)])].sort(), out = [];
  tage.forEach((d, i) => {
    if (i && zwischen) out.push({ leer: true, tag: '', bild: '', zeit: '' });
    const l = sichtbar(x).filter(z => z.datum === d).map(z => ({ bild: z.bild, zeit: zeitText(z), farbig: z.farbig })); if (x.zu.some(z => z.datum === d)) l.unshift({ bild: 'GESCHLOSSEN', zeit: '', farbig: true, zu: true });
    l.forEach((z, j) => out.push({ ...z, tag: j ? '' : WTL[wtag(d)] }));
  });
  return out;
}
export const spalte = (x, k, zwischen) => bildZeilen(x, zwischen).map(z => z[k]).join('\n');
export function begleittext(x) {
  const tage = [...new Set(sichtbar(x).map(z => z.datum))], kopf = `📆 Unser Programm für die Woche vom ${spanne(x.m, x.ende, MON)}`;
  return [feld(x, 'einl').v.trim(), kopf, ...tage.map(d => [WTL[wtag(d)] + ':', ...sichtbar(x).filter(z => z.datum === d).map(z => [zeitText(z), mitEmoji(z)].filter(Boolean).join(' '))].join('\n'))].filter(Boolean).join('\n\n');
}

// ---------- Schreiben
export function aendere(o, m, key, werte) { const f = key.startsWith('n_') ? key : 'z_' + key, alt = (lebt(o.wp?.[m]) && o.wp[m][f]) || {}; setze(o, 'wp', m, { [f]: { ...alt, ...werte } }); }
// Nur speichern, was vom Planer abweicht. So kommen spätere Änderungen im Planer bei allem anderen weiter an
export function zeileSetzen(o, m, z, w) {
  if (z.eigen) return aendere(o, m, z.key, w);
  const g = grund(o, z.t), alt = o.wp?.[m]?.['z_' + z.key] || {}, neu = {}; if (alt.ord != null) neu.ord = alt.ord; if (alt.aus != null) neu.aus = alt.aus;
  for (const k of ['bild', 'text', 'emoji', 'zeit', 'ab', 'farbig']) if (w[k] !== g[k]) neu[k] = w[k]; if (neu.zeit != null) neu.plan = g.zeit;
  setze(o, 'wp', m, { ['z_' + z.key]: neu });
}
export const immerSo = (o, z, w) => setze(o, 'wpname', nameKey(z.t), { bild: w.bild, text: w.text, emoji: w.emoji, ab: w.ab });
export function schiebe(o, m, key, um) {
  const x = woche(o, m), z = x.zeilen.find(y => y.key === key), l = x.zeilen.filter(y => y.datum === z?.datum), i = l.indexOf(z), j = i + um; if (!z || j < 0 || j >= l.length) return;
  l.splice(i, 1); l.splice(j, 0, z); l.forEach((y, n) => aendere(o, m, y.key, { ord: n }));
}
export const zurueck = (o, m) => setze(o, 'wp', m, Object.fromEntries(Object.keys(o.wp?.[m] || {}).filter(k => /^(z_|n_|titel$|einl$)/.test(k)).map(k => [k, null])));

// ---------- Was hat sich geändert, seit der Text nach Canva kopiert wurde?
const stand = x => ({ ...Object.fromEntries(sichtbar(x).map(z => [z.key, [z.datum, zeitText(z), z.bild]])), ...Object.fromEntries(x.zu.map(z => ['zu|' + z.datum, [z.datum, '', 'GESCHLOSSEN']])) });
const les = ([d, z, b]) => `${WTL[wtag(d)]}${z ? ' ' + z : ''} ${b}`;
export function seither(x) {
  const a = x.w.kop?.z, b = stand(x); if (!a) return [];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => String(a[k]) !== String(b[k])).map(k => ({ key: k, text: !b[k] ? `Entfällt: ${les(a[k])}` : !a[k] ? `Neu: ${les(b[k])}` : `${les(b[k])} (bisher ${les(a[k])})` }));
}
export function merkeKopie(o, m, neu) { const x = woche(o, m); if (neu || !seither(x).length) setze(o, 'wp', m, { kop: { t: Date.now(), z: stand(x) } }); }
