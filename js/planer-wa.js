// Event-Planer, WhatsApp-Erinnerungen (Tommy, 30.12.2026): was ist wann fällig, und wie lautet die Nachricht?
// Nur Rechnen und Texte. Verschickt wird immer von Hand in WhatsApp, eine Schnittstelle für unsere Gruppen gibt es nicht.
//   wa    "<termin>~<stufe>": { snap, von, t, weg }  verschickt (oder mit weg: ausgelassen), snap = Angaben zu diesem Zeitpunkt
//   einst "wa": { knapp }  ab wie vielen Tickets „nur noch wenige“ dazukommt
import { liste, plus, wtag, WTL, termine, eventTermin, terminOffen, aktiv, istDatum, euro, serienTage, serienTermin, setze, loesche } from './planer-kern.js';

export const VOR = 7, KNAPP0 = 5;
export const WENIGE = 'Nur noch wenige Tickets verfügbar!';
const MON = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const dLang = s => `${WTL[wtag(s)]}, ${+s.slice(8)}. ${MON[+s.slice(5, 7) - 1]}`;
const SNAP = ['name', 'spiel', 'datum', 'bis', 'beginn', 'einlass', 'geld', 'stand', 'ticket'];
export const schnapp = t => Object.fromEntries(SNAP.map(k => [k, t[k] ?? '']));
const tagVon = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const grenze = o => { const n = o.einst?.wa?.knapp; return n === '' || n == null || !(+n >= 0) ? KNAPP0 : +n; };

// Nur https-Links. Die Zahl am Ende der Shop-Adresse ist die Artikelnummer in Etron, darüber lässt sich der Bestand lesen
export const istLink = s => /^https:\/\/[^\s/]+\.[^\s]+$/i.test(s || '');
export const ticketNr = s => { const m = istLink(s) && String(s).match(/^https:\/\/shop\.hivegames\.at\/(?:[a-z]{2}(?:_[A-Z]{2})?\/)?shop\/(?:product\/)?(?:[^?#/]*-)?(\d+)\/?(?:[?#].*)?$/i); return m ? +m[1] : 0; };

// Einzelne Events und monatliche Serien, wöchentliche Turniere nie
const kommtVor = (o, t) => t.art === 'event' || o.serien?.[t.sid]?.art === 'monat';
export function finde(o, key) {
  if (key.startsWith('E:')) { const e = o.events?.[key.slice(2)]; return e && !e.deleted ? eventTermin({ id: key.slice(2), ...e }) : null; }
  const [sid, d] = key.slice(2).split('|'), s = o.serien?.[sid]; if (!s || s.deleted) return null;
  const x = { id: sid, ...s }, t = serienTage(o, x, d, d)[0]; return t ? serienTermin(o, x, t) : null;
}
const eintraege = (o, key) => liste(o.wa).filter(r => r.id.slice(0, r.id.lastIndexOf('~')) === key).sort((a, b) => b.t - a.t);
// Zuletzt verschickter Stand. Eine ausgelassene Erinnerung hat niemand gelesen, eine ausgelassene Korrektur gilt als geklärt
const letzter = l => l.find(r => !r.weg || r.id.endsWith('~korr'));
const AEND = ['name', 'datum', 'beginn', 'einlass', 'geld'];
const verschoben = t => aktiv(t) && (t.stand !== 'Fixiert' || terminOffen(t));
function korrektur(o, key, l, tag) {
  const r = letzter(l); if (!r?.snap) return null; const alt = r.snap;
  const da = finde(o, key); if (da && !kommtVor(o, da)) return null; const t = da || { ...alt, key, art: key[0] === 'E' ? 'event' : 'serie', stand: 'Abgesagt' };
  if (alt.datum < tag && !(aktiv(t) && t.datum >= tag)) return null; // vorbei
  if (!aktiv(t)) return alt.stand === 'Abgesagt' ? null : { t, alt, was: 'weg' };
  if (verschoben(t)) return verschoben(alt) || alt.stand === 'Abgesagt' ? null : { t, alt, was: 'offen' };
  if (t.datum < tag) return null;
  if (alt.stand === 'Abgesagt' || verschoben(alt)) return { t, alt, was: 'wieder' };
  const diff = AEND.filter(k => String(alt[k] ?? '') !== String(t[k] ?? '')); return diff.length ? { t, alt, was: 'anders', diff } : null;
}

// Fällig: Korrekturen zuerst, dann die Ankündigung ab 7 Tage vorher und die Erinnerung ab dem Vortag. Eine verpasste Ankündigung bleibt stehen, bis die Erinnerung sie ablöst.
export function faellig(o, tag) {
  const out = [], korr = new Set(), nachKey = new Map(); for (const r of liste(o.wa)) { const k = r.id.slice(0, r.id.lastIndexOf('~')); if (!nachKey.has(k)) nachKey.set(k, eintraege(o, k)); }
  for (const [key, l] of nachKey) { const k = korrektur(o, key, l, tag); if (k) { korr.add(key); out.push({ key, stufe: 'korr', ...k }); } }
  for (const t of termine(o, tag, plus(tag, VOR))) {
    if (!kommtVor(o, t) || t.stand !== 'Fixiert' || korr.has(t.key)) continue;
    const stufe = t.datum <= plus(tag, 1) ? 'tag' : 'woche', ab = plus(t.datum, stufe === 'tag' ? -1 : -VOR);
    if (!(nachKey.get(t.key) || []).some(r => r.snap?.datum === t.datum && tagVon(r.t) >= ab)) out.push({ key: t.key, stufe, t });
  }
  return out;
}
// Was danach kommt, mit dem Tag der Ankündigung
export const demnaechst = (o, tag, tage = 42) => termine(o, plus(tag, VOR + 1), plus(tag, tage)).filter(t => kommtVor(o, t) && t.stand === 'Fixiert').map(t => ({ t, ab: plus(t.datum, -VOR), schon: eintraege(o, t.key).some(r => !r.weg && r.snap?.datum === t.datum) }));
export const verschickt = o => liste(o.wa).map(r => ({ ...r, key: r.id.slice(0, r.id.lastIndexOf('~')), stufe: r.id.slice(r.id.lastIndexOf('~') + 1) })).sort((a, b) => b.t - a.t);
export function merke(o, { key, stufe, t }, von, weg) { setze(o, 'wa', `${key}~${stufe}`, { snap: schnapp(t), von, t: Date.now(), weg: !!weg }); }
export const vergiss = (o, id) => loesche(o, 'wa', id);
export function aufraeumenWa(o) { const g = Date.now() - 400 * 864e5; for (const r of liste(o.wa)) if (r.t < g) loesche(o, 'wa', r.id); }

// ---------- Text. *fett* ist die Schreibweise von WhatsApp
const uhr = (t, k) => t[k] ? `${k === 'beginn' ? 'Beginn' : 'Einlass'} ${t[k]} Uhr` : '';
const geldZeile = g => g === '' || g == null ? '' : +g === 0 ? 'Teilnahme gratis' : 'Startgeld ' + euro(g);
const fett = s => `*${String(s || '').replace(/\*/g, '').trim()}*`;
function ticketZeilen(t, { rest = null, knapp = false } = {}) {
  if (rest != null && rest <= 0) return ['Leider ausverkauft, alle Tickets sind vergeben.'];
  const z = knapp ? [WENIGE] : [];
  if (istLink(t.ticket)) z.push('Tickets: ' + t.ticket); else if (t.anm === 'Webshop') z.push('Anmeldung in unserem Webshop'); else if (t.anm === 'Hersteller-App') z.push('Anmeldung in der App des Herstellers');
  return z;
}
const block = (...b) => b.map(z => z.filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
export function nachricht(f, tag, tick = {}) {
  const { t, alt, stufe } = f, wann = [dLang(t.datum), [uhr(t, 'einlass'), uhr(t, 'beginn')].filter(Boolean).join(', ')], gruss = ['Wir freuen uns auf euch!'];
  if (stufe !== 'korr') {
    const vor = t.datum === tag ? 'Heute: ' : t.datum === plus(tag, 1) ? 'Morgen: ' : '';
    return block([fett(vor + t.name), ...wann], stufe === 'tag' ? [] : [geldZeile(t.geld), t.format && 'Format: ' + t.format, t.preise && 'Preise: ' + t.preise], ticketZeilen(t, tick), gruss);
  }
  if (f.was === 'weg') return block([fett('Abgesagt: ' + alt.name)], [`Das Event am ${dLang(alt.datum)} findet leider nicht statt.`, istLink(t.ticket || alt.ticket) && 'Wer schon ein Ticket hat, meldet sich bitte bei uns.']);
  if (f.was === 'offen' && !terminOffen(t) && t.datum === alt.datum) return block([fett('Noch nicht fix: ' + alt.name)], [`Das Event am ${dLang(alt.datum)} ist doch noch nicht bestätigt.`, 'Sobald es fix ist, geben wir es hier bekannt.']);
  if (f.was === 'offen') return block([fett('Verschoben: ' + alt.name)], [`Das Event am ${dLang(alt.datum)} findet nicht an diesem Tag statt.`, 'Den neuen Termin geben wir hier bekannt.']);
  if (f.was === 'wieder') return block([fett('Neuer Stand: ' + t.name)], ['Das Event findet statt:', ...wann], ticketZeilen(t, tick), gruss);
  const statt = { name: () => `Neuer Name, bisher: ${alt.name}`, datum: () => `Neues Datum: ${dLang(t.datum)} (statt ${dLang(alt.datum)})`, geld: () => geldZeile(t.geld) && `Neu: ${geldZeile(t.geld)}${geldZeile(alt.geld) ? ` (statt ${+alt.geld ? euro(alt.geld) : 'gratis'})` : ''}` };
  for (const k of ['beginn', 'einlass']) statt[k] = () => t[k] && `${k === 'beginn' ? 'Neuer Beginn' : 'Neuer Einlass'}: ${t[k]} Uhr${alt[k] ? ` (statt ${alt[k]} Uhr)` : ''}`;
  return block([fett('Änderung: ' + t.name), !f.diff.includes('datum') && dLang(t.datum)], ['datum', 'einlass', 'beginn', 'geld', 'name'].filter(k => f.diff.includes(k)).map(k => statt[k]()), ticketZeilen(t, tick), gruss);
}
// Satz „nur noch wenige“ in einem von Hand geänderten Text ein- oder ausschalten, der Rest bleibt
export function mitWenige(text, an) {
  const z = text.split('\n').filter(x => x.trim() !== WENIGE); if (!an) return z.join('\n').replace(/\n{3,}/g, '\n\n');
  const i = z.findIndex(x => /^(Tickets: |Anmeldung )/.test(x)); if (i < 0) z.push('', WENIGE); else z.splice(i, 0, WENIGE); return z.join('\n');
}
// Ohne Telefonnummer fragt WhatsApp selbst, an welche Chats der Text gehen soll. Am PC mit WhatsApp-App öffnet whatsapp:// sie direkt
export const waLink = (text, app) => (app ? 'whatsapp://send?text=' : 'https://wa.me/?text=') + encodeURIComponent(text);
