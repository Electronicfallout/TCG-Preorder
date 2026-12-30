// Event-Planer (Tommy, 28.12.2026): Rechenkern ohne Oberfläche, ohne Kundendaten und ohne Bezug zur Vorbestell-App.
// Ein Umzug auf eine andere Seite braucht nur einen anderen Speicher-Anbieter (siehe storage.js).
//
// Daten (event-planer.json), jede Sammlung ist { id: Datensatz mit updatedAt/_ft } und wird von store.js je Feld zusammengeführt:
//   events    einzelne Termine            serien    wiederkehrende Turniere (Grundwerte)
//   stufen    "<serie>|<ab>": Werte einer Serie ab einem Stichtag
//   ausnahmen "<serie>|<datum>": ein einzelner Termin ist abgesagt (weg) oder anders
//   vorlagen  Vorlagen für einzelne Events    personen  { name, mail, immer }    spiele  { name, zust:[person], soft, vorlauf }
//   wa, einst WhatsApp-Erinnerungen, siehe planer-wa.js    wp, wpname  Wochenplan, siehe planer-woche.js
//   zu        "<datum>": { grund } Schließtage     haken  "<termin>~<ort>": { snap, von, t }     log

export const FELDER = { name: 'Name', spiel: 'Spiel', datum: 'Datum', bis: 'Zeitraum bis', beginn: 'Beginn', einlass: 'Einlass', geld: 'Startgeld', format: 'Format', preise: 'Preise', anm: 'Voranmeldung', max: 'Teilnehmer max.', stand: 'Stand', zusage: 'Zusage von', info: 'Hinweis', ticket: 'Ticket-Link' };
export const TERMINFELDER = ['beginn', 'einlass', 'geld', 'format', 'preise', 'anm', 'max'];
// Reserviert: Der Tag ist fix, aber der Hersteller hat noch nicht zugesagt (Tommy, 28.12.2026). Hält den Tag frei, ist noch nirgends einzutragen und erinnert ans Nachfragen
export const RESERVIERT = 'Reserviert, wartet auf Zusage', FRAGTAGE = 14;
export const STAND = ['Platzhalter', 'Noch nicht genehmigt', RESERVIERT, 'Fixiert', 'Abgesagt'];
export const ANM = ['Nein', 'Webshop', 'Hersteller-App'];
export const ORTE = { homepage: 'Homepage', asana: 'Asana', webshop: 'Webshop-Artikel', turnier: 'Turnierprogramm', fbv: 'Facebook-Veranstaltung', social: 'Beitrag Facebook und Instagram' };
// Welche Angaben an welchem Ort stehen: nur wenn sich davon etwas ändert, geht der Haken wieder auf.
const ORTFELDER = {
  homepage: ['name', 'spiel', 'datum', 'bis', 'beginn', 'einlass', 'geld', 'format', 'preise', 'anm', 'max', 'stand', 'info'],
  asana: ['name', 'spiel', 'datum', 'bis', 'beginn', 'einlass', 'geld', 'format', 'preise', 'anm', 'max', 'stand', 'info'],
  // Im Webshop steht absichtlich keine Uhrzeit, sie steht auf der Eventseite der Homepage (Connie, 28.12.2026)
  webshop: ['name', 'datum', 'bis', 'geld', 'format', 'preise', 'anm', 'max', 'stand', 'info'],
  turnier: ['name', 'datum', 'bis', 'beginn', 'geld', 'format', 'max', 'stand'],
  fbv: ['name', 'datum', 'bis', 'beginn', 'einlass', 'geld', 'format', 'preise', 'stand', 'info'],
  social: ['name', 'datum', 'bis', 'beginn', 'einlass', 'geld', 'format', 'preise', 'stand'],
};
export const COLL = ['events', 'serien', 'stufen', 'ausnahmen', 'vorlagen', 'personen', 'spiele', 'zu', 'haken', 'log', 'raus', 'wa', 'einst', 'wp', 'wpname'];
export const leer = () => ({ meta: { version: 1, updatedAt: Date.now() }, ...Object.fromEntries(COLL.map(c => [c, {}])) });
export const neueId = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- Datum (alles als JJJJ-MM-TT, in UTC gerechnet, damit die Zeitumstellung nichts verschiebt)
export const istDatum = s => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s;
export const plus = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
export const wtag = s => new Date(Date.parse(s)).getUTCDay();
export const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WTL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const dKurz = s => istDatum(s) ? `${WT[wtag(s)]} ${+s.slice(8)}.${+s.slice(5, 7)}.${s.slice(0, 4)}` : 'ohne Datum';
export const euro = g => g === '' || g == null ? '' : +g === 0 ? 'gratis' : '€ ' + (Number.isInteger(+g) ? +g : (+g).toFixed(2).replace('.', ','));
export const zeigWert = (k, v) => v === '' || v == null ? 'leer' : k === 'datum' || k === 'bis' ? dKurz(v) : k === 'geld' ? euro(v) : k === 'beginn' || k === 'einlass' ? v + ' Uhr' : String(v);

const lebt = r => r && !r.deleted;
export const liste = c => Object.entries(c || {}).filter(([, r]) => lebt(r)).map(([id, r]) => ({ id, ...r }));

// ---------- Schreiben (gleiche Feld-Zeitstempel wie die App, damit gleichzeitige Änderungen zusammenfinden)
export function setze(o, c, id, werte) {
  const alt = (o[c] ||= {})[id], t = Math.max(Date.now(), (alt?.updatedAt || 0) + 1);
  if (!lebt(alt)) { o[c][id] = { ...werte, _ft: { '*': t }, updatedAt: t }; return; }
  const ft = alt._ft ? { ...alt._ft } : { '~': alt.updatedAt || 0 };
  for (const f of Object.keys(werte)) ft[f] = t;
  o[c][id] = { ...alt, ...werte, _ft: ft, updatedAt: t };
}
export function loesche(o, c, id) { const alt = o[c]?.[id]; if (alt) o[c][id] = { deleted: true, updatedAt: Math.max(Date.now(), (alt.updatedAt || 0) + 1) }; }

// ---------- Serien
export const rhythmus = s => s.art === 'monat' ? `jeden ${['ersten', 'zweiten', 'dritten', 'vierten'][(s.n || 1) - 1]} ${WTL[s.tag]} im Monat` : `jeden ${WTL[s.tag]}`;
// Wert eines Feldes an einem Tag: Grundwert, dann alle Stufen bis zu diesem Tag (null in einer Stufe heißt „hier nichts geändert“)
export function serienWerte(o, sid, datum) {
  const s = o.serien[sid] || {}, w = Object.fromEntries(TERMINFELDER.map(k => [k, s[k] ?? '']));
  for (const id of Object.keys(o.stufen || {}).filter(i => i.startsWith(sid + '|') && lebt(o.stufen[i]) && i.slice(sid.length + 1) <= datum).sort())
    for (const k of TERMINFELDER) if (o.stufen[id][k] != null) w[k] = o.stufen[id][k];
  return w;
}
export function serienTage(o, s, von, bis) {
  const a = s.von && s.von > von ? s.von : von, z = s.bis && s.bis < bis ? s.bis : bis, out = [], zu = d => lebt(o.zu?.[d]);
  if (!istDatum(a) || !istDatum(z)) return out;
  // Monatstermine können um eine Woche weiterrücken, deshalb etwas früher anfangen
  for (let d = s.art === 'monat' ? plus(a, -7) : a; d <= z; d = plus(d, 1)) {
    if (wtag(d) !== +s.tag) continue;
    if (s.art === 'monat') {
      if (Math.ceil(+d.slice(8) / 7) !== (+s.n || 1) || (s.von && d < s.von)) continue;
      const n = plus(d, 7);
      if (zu(d) && s.zuRegel === 'woche' && !zu(n)) { if (n >= a && n <= z) out.push({ datum: n, wv: d }); }
      else if (d >= a) out.push({ datum: d, zu: zu(d) });
    } else out.push({ datum: d, zu: zu(d) });
  }
  return out;
}
export function serienTermin(o, s, t) {
  const x = o.ausnahmen?.[s.id + '|' + t.datum], a = lebt(x) ? x : {}, w = serienWerte(o, s.id, t.datum), eigen = [];
  for (const k of [...TERMINFELDER, 'info']) if (a[k] != null) { w[k] = a[k]; eigen.push(k); }
  return { key: 'S:' + s.id + '|' + t.datum, art: 'serie', sid: s.id, datum: t.datum, name: s.name, spiel: s.spiel, orte: s.orte || [], hp: s.hp || '', info: '', ...w, zu: !!t.zu, wv: t.wv || '', weg: a.weg || '', eigen, stand: t.zu || a.weg ? 'Abgesagt' : 'Fixiert' };
}
// Ganze Serie ab einem Tag ändern. Spätere Stufen verlieren dabei nur die geänderten Felder, frühere Termine bleiben gleich.
export function serieAb(o, sid, ab, werte) {
  setze(o, 'stufen', sid + '|' + ab, werte);
  for (const id of Object.keys(o.stufen)) if (id.startsWith(sid + '|') && lebt(o.stufen[id]) && id.slice(sid.length + 1) > ab) {
    const weg = Object.keys(werte).filter(k => o.stufen[id][k] != null);
    if (weg.length) setze(o, 'stufen', id, Object.fromEntries(weg.map(k => [k, null])));
  }
}

// ---------- Alle Termine eines Zeitraums
export const eventTermin = e => ({ einlass: '', geld: '', format: '', preise: '', anm: 'Nein', max: '', info: '', beginn: '', bis: '', hp: '', ticket: '', orte: [], ...e, key: 'E:' + e.id, art: 'event', eid: e.id });
// Nur ein Zeitraum statt eines fixen Datums (Tommy, 28.12.2026, Anlass One Piece Nike): datum = frühester, bis = spätester Tag.
// Solche Events stehen gesondert, gelten nirgends als fehlend und erinnern daran, das Datum festzulegen.
export const terminOffen = t => t.art !== 'serie' && t.art !== 'reihe' && istDatum(t.bis) && t.bis > t.datum;
export const wann = t => terminOffen(t) ? `${dKurz(t.datum)} bis ${dKurz(t.bis)}, Termin noch offen` : dKurz(t.datum);
export const offene = (o, von, bis) => liste(o.events).filter(e => terminOffen(e) && e.bis >= von && e.datum <= bis).map(eventTermin).sort((a, b) => a.datum.localeCompare(b.datum));
export function termine(o, von, bis) {
  const out = liste(o.events).filter(e => !terminOffen(e) && e.datum >= von && e.datum <= bis).map(eventTermin);
  for (const s of liste(o.serien)) for (const t of serienTage(o, s, von, bis)) out.push(serienTermin(o, s, t));
  return out.sort((a, b) => a.datum.localeCompare(b.datum) || (a.beginn || '99').localeCompare(b.beginn || '99') || (a.name || '').localeCompare(b.name || '', 'de'));
}
export const aktiv = t => t.stand !== 'Abgesagt';
export const reservierungen = (o, tage) => liste(o.events).filter(e => e.stand === RESERVIERT && !terminOffen(e) && tage.includes(e.datum));
const fragen = (e, tag) => e.stand === RESERVIERT && !(istDatum(e.gefragt) && plus(e.gefragt, FRAGTAGE) > tag);
// Mitarbeiter der Vorbestellungen als Personen übernehmen. Feste Kennung, damit zwei Geräte nicht doppelt anlegen; Entfernte stehen in raus und kommen nicht wieder. true = etwas geändert
export function leute(o, l) {
  let neu = false;
  for (const { k, n } of l || []) {
    if (!k || liste(o.personen).some(p => p.kuerzel === k) || lebt(o.raus?.[k])) continue;
    const gleich = liste(o.personen).find(p => !p.kuerzel && String(p.name).trim().toLowerCase() === String(n || k).trim().toLowerCase());
    setze(o, 'personen', gleich?.id || 'm-' + k, gleich ? { kuerzel: k } : { name: n || k, mail: '', immer: false, kuerzel: k }); neu = true;
  }
  return neu;
}

// Hinweise, die beim Eintragen auffallen sollen
export function hinweise(o, t, tag = heute()) {
  const h = [];
  if (!istDatum(t.datum)) return h;
  if (t.stand === RESERVIERT && (terminOffen(t) ? t.bis : t.datum) >= tag) h.push({ art: fragen(t, tag) ? 'zusage' : 'wartet', text: `Der Termin ist reserviert, die Zusage${t.zusage ? ' von ' + t.zusage : ''} fehlt noch.${t.gefragt ? ` Zuletzt nachgefragt am ${dKurz(t.gefragt)}.` : ' Bitte nachfragen.'}` });
  if (terminOffen(t)) { if (aktiv(t)) h.push({ art: 'datum', text: t.bis < tag ? 'Der Zeitraum ist vorbei, es wurde kein Datum festgelegt.' : 'Es gibt erst einen Zeitraum. Sobald das Datum feststeht: Datum eintragen und „Zeitraum bis“ leeren.' }); return h; }
  if (t.art === 'event' && t.datum < tag) h.push({ art: 'alt', text: 'Das Datum liegt in der Vergangenheit.' });
  if (aktiv(t) && lebt(o.zu?.[t.datum])) h.push({ art: 'zu', text: `An diesem Tag ist geschlossen (${o.zu[t.datum].grund || 'Schließtag'}).` });
  const j = String(t.name || '').match(/\b20\d\d\b/g)?.filter(y => y !== t.datum.slice(0, 4));
  if (j?.length) h.push({ art: 'jahr', text: `Im Namen steht ${j[0]}, das Datum ist ${t.datum.slice(0, 4)}.` });
  if (t.einlass && t.beginn && t.einlass > t.beginn) h.push({ art: 'einlass', text: 'Der Einlass ist später als der Beginn.' });
  if (t.stand === 'Fixiert') { const f = ['beginn', 'geld'].filter(k => t[k] === '' || t[k] == null); if (f.length) h.push({ art: 'fehlt', text: 'Es fehlt noch: ' + f.map(k => FELDER[k]).join(' und ') + '.' }); }
  if (t.art === 'event' && aktiv(t)) for (const e of reservierungen(o, [t.datum])) if (e.id !== t.eid) h.push({ art: 'reserviert', text: `Dieser Tag ist reserviert für „${e.name}“${e.zusage ? ' (wartet auf Zusage von ' + e.zusage + ')' : ''}.` });
  if (t.art === 'event' && aktiv(t)) for (const s of liste(o.serien).filter(s => s.spiel === t.spiel))
    for (const x of serienTage(o, s, t.datum, t.datum)) { const st = serienTermin(o, s, x); if (aktiv(st)) h.push({ art: 'serie', sid: s.id, text: `Am selben Tag läuft auch „${s.name}“${st.beginn ? ' um ' + st.beginn + ' Uhr' : ''}.` }); }
  return h;
}

// ---------- Haken je Ort
const schnapp = (t, ort) => Object.fromEntries(ORTFELDER[ort].map(k => [k, t[k] ?? '']));
// Bei Serien zählt die ganze Serie: Grundwerte, alle Stufen, alle Ausnahmen und Schließtage an ihrem Wochentag
export function serienBild(o, s, ort) {
  const F = ORTFELDER[ort].filter(k => TERMINFELDER.includes(k) || k === 'info'), nimm = r => Object.fromEntries(F.filter(k => r[k] != null && r[k] !== '').map(k => [k, r[k]]));
  const teil = c => Object.keys(o[c] || {}).filter(i => i.startsWith(s.id + '|') && lebt(o[c][i])).sort().map(i => [i.slice(s.id.length + 1), { ...nimm(o[c][i]), ...(o[c][i].weg ? { weg: 1 } : {}) }]).filter(([, r]) => Object.keys(r).length);
  const zu = Object.keys(o.zu || {}).filter(d => lebt(o.zu[d]) && wtag(d) === +s.tag && (!s.von || d >= s.von) && (!s.bis || d <= s.bis)).sort();
  return JSON.stringify([s.name, s.spiel, s.art, s.tag, s.n || 0, s.bis || '', s.art === 'monat' ? s.zuRegel || 'aus' : '', nimm(s), teil('stufen'), teil('ausnahmen'), zu]);
}
// Zustand je Ort: { ort, offen, neu, was:[{k,alt,neu}], von, t }
export function orteVon(o, t) {
  const serie = t.art === 'reihe', key = t.key, da = liste(o.haken).filter(h => h.id.startsWith(key + '~')), alle = new Set([...(t.orte || []), ...da.map(h => h.id.slice(key.length + 1))]);
  return Object.keys(ORTE).filter(x => alle.has(x)).map(ort => {
    const h = da.find(x => x.id === key + '~' + ort);
    if (!h) return { ort, offen: serie || (t.stand === 'Fixiert' && !terminOffen(t)), neu: true, was: [] };
    if (serie) return { ort, offen: h.snap !== serienBild(o, t, ort), was: [], von: h.von, t: h.t };
    const jetzt = schnapp(t, ort), was = ORTFELDER[ort].filter(k => String(h.snap?.[k] ?? '') !== String(jetzt[k])).map(k => ({ k, alt: h.snap?.[k] ?? '', neu: jetzt[k] }));
    return { ort, offen: was.length > 0, was, von: h.von, t: h.t };
  }).filter(x => !x.neu || (t.orte || []).includes(x.ort));
}
export const reihe = s => ({ ...s, key: 'R:' + s.id, art: 'reihe' });
export function hake(o, t, ort, von) { setze(o, 'haken', t.key + '~' + ort, { snap: t.art === 'reihe' ? serienBild(o, t, ort) : schnapp(t, ort), von, t: Date.now(), offen: null }); }
export function enthake(o, t, ort) { loesche(o, 'haken', t.key + '~' + ort); }

// Was ist wo noch zu tun? Serien stehen einmal da, nicht jede Woche.
export function aufgaben(o, tag = heute()) {
  const out = [];
  for (const e of liste(o.events).filter(e => (terminOffen(e) ? e.bis : e.datum) >= tag).map(eventTermin)) { const l = orteVon(o, e).filter(x => x.offen), fix = terminOffen(e) && aktiv(e), frag = fragen(e, tag); if (l.length || fix || frag) out.push({ t: e, orte: l, datum: e.datum, fix, frag }); }
  for (const s of liste(o.serien).filter(s => !s.bis || s.bis >= tag)) {
    const r = reihe(s), l = orteVon(o, r).filter(x => x.offen); if (!l.length) continue;
    out.push({ t: r, orte: l, datum: serienTage(o, s, tag, plus(tag, 60)).map(x => x.datum)[0] || tag });
  }
  for (const a of out) { const sp = liste(o.spiele).find(x => x.name === a.t.spiel), v = +sp?.vorlauf || 0; if (v && a.t.art === 'event' && a.orte.some(x => x.ort === 'turnier')) a.frist = plus(a.datum, -v); }
  return out.sort((a, b) => (a.frist || a.datum).localeCompare(b.frist || b.datum) || (a.t.name || '').localeCompare(b.t.name || '', 'de'));
}

// ---------- Wer wird informiert. Gelesen wird je Meldung vermerkt (g_<person>), damit auch spät eintreffende Meldungen als neu gelten
export function empfaenger(o, spiele) {
  const p = new Set(liste(o.personen).filter(x => x.immer).map(x => x.id));
  for (const s of liste(o.spiele)) if (spiele.includes(s.name)) for (const id of s.zust || []) if (lebt(o.personen[id])) p.add(id);
  return [...p];
}
export const unterschiede = (alt, neu, felder) => felder.filter(k => String(alt[k] ?? '') !== String(neu[k] ?? '')).map(k => ({ k, alt: alt[k] ?? '', neu: neu[k] ?? '' }));
export function melde(o, { key, wer, titel, was, spiele, text, datum }) {
  const id = neueId('l'); setze(o, 'log', id, { t: Date.now(), key: key || '', wer, titel, was: was || [], spiele: spiele || [], text: text || '', datum: datum || '', an: empfaenger(o, spiele || []) }); return id;
}
export const ungelesen = (o, ich) => liste(o.log).filter(l => l.wer !== ich && (l.an || []).includes(ich) && !l['g_' + ich]).sort((a, b) => b.t - a.t);
export const gesehen = (o, l, pid) => pid === l.wer || !!l['g_' + pid];
export function lies(o, ids, ich) { for (const id of ids) if (lebt(o.log[id])) setze(o, 'log', id, { ['g_' + ich]: Date.now() }); }
export function meldeText(o, l) {
  const w = l.was.map(x => `- ${FELDER[x.k] || x.k}: ${zeigWert(x.k, x.alt)} wird ${zeigWert(x.k, x.neu)}`);
  return [l.titel, l.text, ...w, '', 'Geändert von ' + (o.personen[l.wer]?.name || 'unbekannt') + '.'].filter((x, i) => x || i > 1).join('\n');
}

// Angaben zum Einfügen in Homepage, Asana oder Turnierprogramm
// ohneZeit = Webshop-Ticket: nie eine Uhrzeit, auch nicht aus einem Freitext (Tommy und Connie, 28.12.2026)
const UHR = /\b\d{1,2}([:.]\d{2})?\s*Uhr\b|\b\d{1,2}:\d{2}\b|\b\d{1,2}\s*h\s*\d{2}\b/i, UHRPUNKT = /(?<!€\s*)\b([01]?\d|2[0-3])\.[0-5]\d\b(?!\.|\s*€)/;
export function kopiertext(t, ohneZeit) {
  const z = [ohneZeit ? String(t.name).replace(/\s*(\bab\s+|\bum\s+)?\b\d{1,2}([:.]\d{2})?(\s*[-–]\s*\d{1,2}([:.]\d{2})?)?\s*Uhr\b/gi, '').trim() : t.name, `Spiel: ${t.spiel}`];
  if (t.art === 'reihe') z.push('Termin: ' + rhythmus(t)); else z.push('Datum: ' + (terminOffen(t) ? `noch offen, zwischen ${dKurz(t.datum)} und ${dKurz(t.bis)}` : dKurz(t.datum)));
  for (const k of ['einlass', 'beginn', 'geld', 'format', 'preise', 'max', 'anm', 'info']) if (t[k] !== '' && t[k] != null && !(ohneZeit && (k === 'einlass' || k === 'beginn' || UHR.test(String(t[k])) || (k === 'info' && UHRPUNKT.test(String(t[k]))))) && !(k === 'anm' && t[k] === 'Nein')) z.push(`${FELDER[k]}: ${zeigWert(k, t[k])}`);
  return z.join('\n');
}
// Kopie eines Events: Datum bleibt leer, Jahreszahlen im Namen fallen weg, Stand beginnt bei Platzhalter
export const kopie = e => { const n = { name: String(e.name || '').replace(/\s*\(?\b20\d\d\b\)?/g, '').trim(), spiel: e.spiel, datum: '', stand: 'Platzhalter', orte: [...(e.orte || [])], hp: '' }; for (const k of [...TERMINFELDER, 'info', 'zusage']) n[k] = e[k] ?? ''; return n; };

// ---------- Homepage (Kalender-Daten von hivegames.at, nur lesen)
const text = h => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&#8364;|&euro;/g, '€').replace(/&nbsp;|&#160;/g, ' ').replace(/&#8211;|&ndash;/g, '–').replace(/&amp;|&#038;/g, '&').replace(/&#8216;|&#8217;|&#8218;|&#039;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&#8220;|&#8222;|&#8221;/g, '"').replace(/\s+/g, ' ').trim();
export function liesHomepage(roh) {
  let j; try { j = JSON.parse(String(roh).trim()); } catch { throw new Error('Das ist nicht der vollständige Text der Kalenderseite. Bitte dort alles markieren (Strg + A), kopieren (Strg + C) und hier einfügen.'); }
  if (!Array.isArray(j) || (j.length && (!j[0]?.start || !('id' in j[0])))) throw new Error('Diese Daten sind kein Kalender von der Homepage.');
  return j.filter(e => istDatum(String(e?.start).slice(0, 10))).map(e => { const tx = text(e.excerpt), m = tx.match(/Startgeld\s*:?\s*€\s*(\d+(?:[.,]\d+)?)(\s*(?:[-–]|bis)\s*€?\s*\d)?/i); return { hp: String(e.id), datum: String(e.start).slice(0, 10), beginn: String(e.start).slice(11, 16), name: text(e.title), weg: e.visible === false, geld: m && !m[2] ? m[1].replace(',', '.') : '', link: /^https:\/\/(www\.)?hivegames\.at\//.test(e.permalink || '') ? e.permalink : '' }; });
}
const SPIELWORT = [[/pok[eé]mon|pkmn/i, 'Pokémon'], [/yu-?gi|ygo/i, 'Yu-Gi-Oh!'], [/one ?piece/i, 'One Piece'], [/riftbound/i, 'Riftbound'], [/flesh/i, 'Flesh and Blood'], [/lorcana/i, 'Lorcana'], [/magic|mtg/i, 'Magic: The Gathering']];
export const spielVon = name => SPIELWORT.find(([r]) => r.test(name))?.[1] || '';
// Ein im Planer angelegtes Event hat noch keine Kalender-Nummer. Zugeordnet wird nur, was eindeutig passt: gleicher Tag, kein anderes Spiel
// und gleicher Name, zwei gemeinsame Wörter oder ein gemeinsames Wort bei gleichem Beginn. Die besten Paare zuerst.
const FUELL = new Set(['turnier', 'event', 'tcg', 'mtg', 'the', 'und', 'der', 'die', 'das', 'magic', 'gathering', 'pokémon', 'piece', 'one', 'oh', 'yu', 'gi', 'ygo', 'riftbound', 'lorcana', 'flesh', 'and', 'blood']);
const woerter = n => new Set(String(n || '').toLowerCase().split(/[^\p{L}\d]+/u).filter(w => w.length > 2 && !FUELL.has(w) && !/^20\d\d$/.test(w)));
function passtNamen(t, f) {
  const sp = spielVon(f.name); if (sp && t.spiel !== 'Sonstiges' && sp !== t.spiel) return 0;
  const w = woerter(t.name), n = [...woerter(f.name)].filter(x => w.has(x)).length, z = !!t.beginn && f.beginn === t.beginn;
  if (String(f.name).toLowerCase() === String(t.name).toLowerCase()) return 20 + z; return n > 1 || (n && z) ? n * 2 + z : 0;
}
function paare(T, F) {
  const l = [], m = new Map(), weg = new Set();
  for (const t of T) for (const f of F) if (f.datum === t.datum) { const n = passtNamen(t, f); if (n) l.push({ t, f, n }); }
  for (const { t, f } of l.sort((a, b) => b.n - a.n)) if (!m.has(t) && !weg.has(f)) { m.set(t, f); weg.add(f); }
  return m;
}
export const istZu = f => /geschlossen/i.test(f.name);
// bereiche: eingefügte Zeiträume [von, bis]; Termine in einer Lücke dazwischen gelten nicht als fehlend
export function vergleiche(o, feed, bereiche, tag = heute()) {
  const F = feed.filter(f => f.datum >= tag), out = []; if (!F.length) return { funde: out, von: '', bis: '', gleich: 0, erkannt: [], neu: [], zu: [], zuTage: [] };
  const tage = F.map(f => f.datum).sort(), von = tage[0], bis = tage[tage.length - 1], T = termine(o, von, bis).filter(t => !bereiche || bereiche.some(([a, z]) => t.datum >= a && t.datum <= z)), benutzt = new Set(), erkannt = []; let gleich = 0;
  const nummern = new Set(T.map(t => String(t.hp || '')).filter(Boolean));
  const F2 = F.filter(f => !istZu(f)), zu = F.filter(istZu).filter(f => !lebt(o.zu?.[f.datum]));
  const ohneNr = paare(T.filter(t => t.art === 'event' && !t.hp), F2.filter(f => !nummern.has(f.hp)));
  for (const t of T) {
    const passt = F2.filter(f => t.hp && f.hp === String(t.hp) && f.datum === t.datum && !benutzt.has(f)), f = passt.find(x => x.beginn === t.beginn) || passt[0] || ohneNr.get(t);
    if (f && !t.hp) erkannt.push({ eid: t.eid, hp: f.hp });
    if (f) benutzt.add(f);
    const an = aktiv(t), dort = f && !f.weg;
    if (!an) { if (dort) out.push({ t, f, art: 'weg', text: t.zu ? 'Steht auf der Homepage, obwohl geschlossen ist.' : 'Steht auf der Homepage, ist im Planer aber abgesagt.' }); continue; }
    if (t.stand !== 'Fixiert') { if (dort) out.push({ t, f, art: 'stand', text: `Steht schon auf der Homepage, im Planer aber als „${t.stand}“.` }); continue; }
    if (!f) { if ((t.orte || []).includes('homepage') || t.hp) out.push({ t, art: 'fehlt', text: 'Fehlt auf der Homepage.' }); continue; }
    if (f.weg) { out.push({ t, f, art: 'abgesagt', text: 'Ist auf der Homepage abgesagt, im Planer nicht.' }); continue; }
    const d = [];
    if (t.beginn && f.beginn !== t.beginn) d.push(`Beginn auf der Homepage ${f.beginn} Uhr, im Planer ${t.beginn} Uhr`);
    if (t.geld !== '' && f.geld !== '' && +t.geld !== +f.geld) d.push(`Startgeld auf der Homepage ${euro(f.geld)}, im Planer ${euro(t.geld)}`);
    if (d.length) out.push({ t, f, art: 'anders', text: d.join('. ') + '.' }); else gleich++;
  }
  // Events mit Zeitraum stehen nicht in T: ihr Eintrag auf der Homepage soll trotzdem nicht als neues Event angeboten werden
  const off = offene(o, von, bis), istOffen = f => off.some(t => f.datum >= t.datum && f.datum <= t.bis && (t.hp ? String(t.hp) === f.hp : passtNamen(t, f)));
  return { funde: out, von, bis, gleich, erkannt, neu: F2.filter(f => !benutzt.has(f) && !f.weg && !istOffen(f)), zu,
    // Tage, an denen auf der Homepage alles abgesagt ist: vermutlich Schließtage
    zuTage: [...new Set(out.filter(x => x.art === 'abgesagt').map(x => x.t.datum))].filter(d => !F2.some(f => f.datum === d && !f.weg)) };
}

// ---------- Startwerte: nur, was ohnehin öffentlich auf der Homepage steht
export const SPIELE0 = [['Pokémon', 'Play! Pokémon', 21], ['Yu-Gi-Oh!', 'Konami (KCGN)', 0], ['Magic: The Gathering', 'EventLink', 0], ['One Piece', 'Bandai TCG+', 0], ['Riftbound', 'Riftbound Gaming Network', 0], ['Flesh and Blood', 'GEM', 0], ['Lorcana', '', 0], ['Brettspiele', '', 0], ['Sonstiges', '', 0]];
const S0 = [
  ['mi-cmd', 'Magic: The Gathering', 'MTG Commander Abend', 3, '18:00', '0', 'Commander', '', '11095'],
  ['mi-pre', 'Magic: The Gathering', 'MTG Premodern Turnier', 3, '18:30', '7', 'Premodern', 'Booster', '97867'],
  ['mi-op', 'One Piece', 'ONE PIECE TCG Turnier', 3, '19:00', '6', 'Constructed', '1 Booster pro Spieler im Preispool', '97962'],
  ['do-fab', 'Flesh and Blood', 'Flesh and Blood Armory Event', 4, '18:00', '', 'nach Abstimmung', '2 Booster pro Spieler im Preispool', '25343'],
  ['do-mtg', 'Magic: The Gathering', 'Magic: The Gathering Turnier', 4, '18:30', '', 'nach Abstimmung', '', '98635'],
  ['do-op', 'One Piece', 'ONE PIECE TCG Turnier', 4, '19:00', '6', 'Constructed', '1 Booster pro Spieler im Preispool', '68573'],
  ['fr-ygo', 'Yu-Gi-Oh!', 'Yu-Gi-Oh! Turnier | Advanced', 5, '15:00', '7', 'Advanced Constructed', 'Booster', '11198'],
  ['fr-pkm', 'Pokémon', 'Pokémon TCG Turnier | Standard', 5, '17:00', '5', 'Standard', '', '82937'],
  ['fr-rb', 'Riftbound', 'Riftbound Turnier (Nexus Night)', 5, '19:00', '7', 'Constructed', 'Booster oder Store Credit', '95253'],
  ['sa-ygo', 'Yu-Gi-Oh!', 'Yu-Gi-Oh! Turnier | Advanced', 6, '13:30', '7', 'Advanced Constructed', 'Booster', '11201']];
const V0 = [
  ['Prerelease', 'Magic: The Gathering', '18:30', '', '35', 'Sealed', 'Webshop'], ['Release-Boosterdraft', 'Magic: The Gathering', '18:30', '', '20', 'Boosterdraft', 'Nein'], ['Commander Party', 'Magic: The Gathering', '18:00', '', '0', 'Commander', 'Nein'], ['Pauper Turnier', 'Magic: The Gathering', '12:30', '', '7', 'Pauper', 'Nein'],
  ['Summoner Skirmish', 'Riftbound', '12:30', '12:00', '15', 'Constructed', 'Webshop'], ['Pre-Rift Event', 'Riftbound', '19:00', '', '35', 'Sealed', 'Webshop'], ['Liga-Cup', 'Pokémon', '11:00', '', '15', 'Standard', 'Webshop'], ['Tausch-Nachmittag', 'Pokémon', '13:00', '', '0', 'Tauschen', 'Nein']];
export const orteFuer = anm => ['homepage', 'asana', ...(anm === 'Webshop' ? ['webshop'] : []), 'turnier', 'fbv', 'social'];
export function startwerte(o, tag = heute()) {
  const da = new Set(liste(o.spiele).map(s => s.name));
  SPIELE0.forEach(([name, soft, vorlauf], i) => { if (!da.has(name)) setze(o, 'spiele', 'sp-' + i, { name, soft, vorlauf, zust: [] }); });
  if (!liste(o.serien).length) for (const [id, spiel, name, t, beginn, geld, format, preise, hp] of S0) setze(o, 'serien', id, { name, spiel, art: 'woche', tag: t, von: tag, bis: '', beginn, einlass: '', geld, format, preise, anm: 'Nein', max: '', orte: ['homepage', 'turnier'], hp, zuRegel: 'aus' });
  // Diese Serien stammen aus dem Kalender der Homepage, dort ist also nichts mehr einzutragen
  for (const [id] of S0) if (o.serien[id] && !o.haken[`R:${id}~homepage`]) hake(o, reihe({ id, ...o.serien[id] }), 'homepage', '');
  if (!liste(o.vorlagen).length) V0.forEach(([name, spiel, beginn, einlass, geld, format, anm], i) => setze(o, 'vorlagen', 'v-' + i, { name, spiel, beginn, einlass, geld, format, preise: '', anm, max: '', info: '', orte: orteFuer(anm) }));
}
// Haken und Protokoll, die niemand mehr braucht, nach gut einem Jahr entfernen
export function aufraeumen(o) {
  const g = Date.now() - 400 * 864e5; let n = 0;
  for (const l of liste(o.log)) if (l.t < g) { loesche(o, 'log', l.id); n++; }
  return n;
}
