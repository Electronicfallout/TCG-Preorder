// Event-Planer (Tommy, 28.12.2026): Oberfläche. Eigene Seite (planer.html), Dropbox-Zugang und Anmeldung der App, eigene Datei event-planer.json. Liest keine Vorbestellungen oder Kundendaten. Aus Etron nur die freien Tickets (planer-etron.js).
// Rechnen: planer-kern.js. Anleitung und FAQ: planer-hilfe.js. Speichern/Zusammenführen: store.js wie in der App.
import { LS, LocalProvider, DropboxProvider, redirectUri } from './storage.js';
import { SyncDoc } from './store.js';
import * as K from './planer-kern.js';
import * as W from './planer-wa.js';
import * as P from './planer-woche.js';
import { freieTickets } from './planer-etron.js';
import { ANLEITUNG, FAQ } from './planer-hilfe.js';
import { APP_VERSION } from './version.js';

const DATEI = 'event-planer.json', BILDER = 'event-bilder', TEST = 'ep.test', ICH = 'ep.ich';
const $ = s => document.querySelector(s), app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { doc: null, prov: null, f: { spiel: '', text: '', wochen: 6, nur: '' }, feed: null, form: null, wo: '', luft: true, urls: {}, umfang: 'serie', wa: { text: {}, gen: {}, gez: {}, offen: {}, wenige: {}, rest: {}, frueh: '', stand: 0, fehler: '', laedt: false } };
const o = () => S.doc.obj;
// Wer sitzt hier? Zuerst gilt, wer in den Vorbestellungen angemeldet ist (vb.staff im Fenster, vb.keep mit PIN). Hier gewählt wird nur für dieses Fenster,
// und nur solange sich in der App niemand anderer anmeldet. An der Anmeldung der App ändert der Planer nichts, sonst ginge die PIN zu umgehen.
const PAUSE = 30 * 60e3, sess = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { return null; } };
const appKuerzel = () => sess('vb.staff') || LS.get('vb.keep') || '';
const lebtPerson = i => i && o()?.personen?.[i] && !o().personen[i].deleted ? i : '';
function ich() {
  if (S.prov?.kind !== 'dropbox') return lebtPerson(S.ich || LS.get(ICH));
  const k = appKuerzel(), w = sess(ICH) || '', i = w.indexOf('|'); if (i >= 0 && w.slice(0, i) === k && lebtPerson(w.slice(i + 1))) return w.slice(i + 1);
  return k ? K.liste(o()?.personen).find(p => p.kuerzel === k)?.id || '' : '';
}
// Wie in der App: nach 30 Minuten ohne Eingabe wird neu gefragt, außer bei Mitarbeitern mit PIN
function pause() { if (Date.now() - (+sess('vb.act') || 0) > PAUSE) { sess('vb.staff', null); sess(ICH, null); return true; } return false; }
const zeit = t => new Date(t).toLocaleString('de-AT', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const pill = (t, a = 'neutral') => `<span class="pill p-${a}">${esc(t)}</span>`;
const opt = (l, v) => l.map(x => { const [w, n] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(w)}"${String(w) === String(v ?? '') ? ' selected' : ''}>${esc(n)}</option>`; }).join('');
const spiele = () => K.liste(o().spiele).map(s => s.name).sort((a, b) => a.localeCompare(b, 'de'));
const namen = l => l.map(id => o().personen[id]?.name).filter(Boolean).join(', ');
function toast(t, ms = 2800) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms); }
async function kopiere(t) { try { await navigator.clipboard.writeText(t); toast('Kopiert'); } catch { dialog(`<h2>Text zum Kopieren</h2><textarea rows="9" readonly>${esc(t)}</textarea><div class="row"><button type="button" class="pri" data-a="zu">Schließen</button></div>`); $('.modal textarea')?.select(); } }
function dialog(html) { $('.modal')?.remove(); const vor = document.activeElement, m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="panel modal-card pl-ok" role="dialog" aria-modal="true">${html}</div>`; m._zu = () => { m.remove(); if (vor?.isConnected) vor.focus(); }; m.addEventListener('click', e => { if (e.target === m) m._zu(); }); document.body.append(m); m.querySelector('button,input,select')?.focus(); }
const zu = () => $('.modal')?._zu();

// ---------- Schreiben: jede Änderung läuft hier durch, damit immer jemand dabeisteht und alle Zuständigen Bescheid bekommen
// Offene Eingaben bleiben stehen, wenn erst beim Speichern nach dem Namen gefragt wird
// Wer in den Vorbestellungen eine PIN hat, meldet sich dort an und ist dann auch hier richtig
const mitPin = p => S.prov.kind === 'dropbox' && !!p?.kuerzel && p.kuerzel !== appKuerzel() && appLeute().some(l => l.k === p.kuerzel && l.p);
function merkeIch(id) { if (mitPin(o().personen[id])) return toast(`${o().personen[id].name} hat eine PIN. Bitte zuerst in den Vorbestellungen anmelden.`, 5000); if (S.prov.kind === 'dropbox') sess(ICH, appKuerzel() + '|' + id); else { S.ich = id; LS.set(ICH, id); } zu(); if (S.dirty) { kopfzeile(); toast('Danke. Jetzt bitte noch einmal speichern.'); } else zeig(); }
function braucheIch() { if (ich()) return true; werBistDu(); return false; }
function schreibe(fn, m) { let id = ''; S.doc.update(d => { fn(d); if (m) id = K.melde(d, { wer: ich(), ...m }); }); return id; }
function werBistDu() {
  const p = K.liste(o().personen).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  dialog(`<h2>Wer bist du?</h2><p class="muted" style="margin:0">So sehen alle, wer etwas geändert hat.</p>
    ${p.length ? `<div class="pickgrid">${p.map(x => `<button type="button" class="pick${x.id === ich() ? ' on' : ''}" data-a="ich" data-id="${esc(x.id)}"><b>${esc(x.name)}${mitPin(x) ? ' 🔒' : ''}</b></button>`).join('')}</div>` : ''}
    <form data-f="ichneu" class="row"><label class="pl-lab" style="flex:1">${p.length ? 'Nicht dabei? Neuer Name' : 'Dein Vorname'}<input name="name" required maxlength="40" autocomplete="off"></label><button class="${p.length ? '' : 'pri'}" style="align-self:end">Anlegen</button></form>`);
}
function gespeichert(id) {
  const l = { id, ...o().log[id] }, an = (l.an || []).filter(x => x !== ich()), mails = an.map(x => o().personen[x]?.mail).filter(Boolean), txt = K.meldeText(o(), l) + '\n\nEvent-Planer: ' + redirectUri();
  const ohne = (l.spiele || []).filter(s => !(K.liste(o().spiele).find(x => x.name === s)?.zust || []).some(p => o().personen[p] && !o().personen[p].deleted));
  dialog(`<h2>Gespeichert</h2><p style="margin:0"><b>${esc(l.titel)}</b>${l.text ? '<br>' + esc(l.text) : ''}</p>${aend(l.was)}
    <p style="margin:0">${an.length ? `<b>${esc(namen(an))}</b> ${an.length > 1 ? 'sehen' : 'sieht'} die Änderung im Planer unter „Änderungen“. Eine E-Mail geht nicht von selbst hinaus.` : 'Außer dir bekommt das derzeit niemand angezeigt.'}</p>
    ${ohne.length ? `<div class="note">Für ${esc(ohne.join(' und '))} ist noch niemand zuständig. Das legst du unter <a href="#einstellungen" data-a="zu">Einstellungen</a> fest.</div>` : ''}
    <div class="row"><button type="button" class="pri" data-a="zu">Fertig</button>${mails.length ? `<a class="btn" style="text-decoration:none" href="mailto:${mails.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent('Event-Planer: ' + l.titel)}&body=${encodeURIComponent(txt)}">E-Mail vorbereiten</a>` : ''}${an.length ? `<button type="button" data-a="kopier" data-t="${esc(txt)}">Text für WhatsApp kopieren</button>` : ''}</div>`);
}
const aend = was => was?.length ? `<ul class="pl-aend">${was.map(x => `<li>${esc(K.FELDER[x.k] || x.k)}: <s>${esc(K.zeigWert(x.k, x.alt))}</s> <b>${esc(K.zeigWert(x.k, x.neu))}</b></li>`).join('')}</ul>` : '';

// ---------- Termine
const standPill = t => t.zu ? pill('Shop geschlossen') : t.weg ? pill('Abgesagt: ' + t.weg) : (K.terminOffen(t) && t.stand !== 'Abgesagt' ? pill('Termin noch offen', 'warn') : '') + (t.stand === 'Fixiert' ? '' : pill(t.stand, t.stand === 'Abgesagt' ? 'neutral' : 'warn'));
function zeile(t) {
  const h = K.hinweise(o(), t), offen = t.art === 'event' && t.datum >= K.heute() ? K.orteVon(o(), t).filter(x => x.offen) : [], ziel = t.art === 'event' ? '#event-' + t.eid : `#serie-${t.sid}|${t.datum}`;
  return `<button type="button" class="pl-z${K.aktiv(t) ? '' : ' aus'}" data-a="geh" data-h="${esc(ziel)}"><span class="n">${esc(t.beginn || 'offen')}</span><b>${esc(t.name)}</b><span class="muted">${esc([K.terminOffen(t) && `${K.dKurz(t.datum)} bis ${K.dKurz(t.bis)}`, t.spiel, K.euro(t.geld)].filter(Boolean).join(', '))}</span><span class="pl-r">${standPill(t)}${t.wv ? pill('verschoben vom ' + K.dKurz(t.wv), 'acc') : ''}${t.eigen?.length ? pill('eigens geändert', 'acc') : ''}${h.some(x => !['serie', 'datum', 'zusage', 'wartet'].includes(x.art)) ? pill('bitte prüfen', 'bad') : ''}${offen.length ? pill(offen.length + ' offen', 'warn') : ''}${t.art === 'serie' ? pill('Serie') : ''}</span></button>`;
}
function vTermine() {
  const tag = K.heute(), bis = K.plus(tag, S.f.wochen * 7), q = S.f.text.toLowerCase();
  const passt = t => (!S.f.spiel || t.spiel === S.f.spiel) && (!S.f.nur || t.art === S.f.nur) && (!q || (t.name + ' ' + t.spiel + ' ' + t.format).toLowerCase().includes(q)), l = K.termine(o(), tag, bis).filter(passt), off = K.offene(o(), tag, bis).filter(passt);
  const tage = [...new Set([...l.map(t => t.datum), ...K.liste(o().zu).map(z => z.id).filter(d => d >= tag && d <= bis && !q && !S.f.spiel)])].sort();
  const spaeter = K.liste(o().events).filter(e => e.datum > bis).length;
  return `<div class="pl-top"><h1>Termine</h1><button type="button" class="pri" data-a="geh" data-h="#neu">Neues Event</button></div>
  ${K.liste(o().personen).some(p => p.immer) && K.liste(o().spiele).some(s => s.zust?.length) ? '' : '<div class="note">Noch einzurichten: festlegen, wer immer informiert wird, und die Zuständigen je Spiel wählen. <a href="#einstellungen">Zu den Einstellungen</a></div>'}
  <div class="pl-f"><select data-fi="spiel" aria-label="Spiel">${opt([['', 'Alle Spiele'], ...spiele()], S.f.spiel)}</select><select data-fi="nur" aria-label="Art">${opt([['', 'Serien und einzelne Events'], ['event', 'Nur einzelne Events'], ['serie', 'Nur Serien']], S.f.nur)}</select><select data-fi="wochen" aria-label="Zeitraum">${opt([[2, 'Nächste 2 Wochen'], [6, 'Nächste 6 Wochen'], [13, 'Nächste 3 Monate'], [26, 'Nächstes halbe Jahr'], [52, 'Nächstes Jahr']], S.f.wochen)}</select><input type="search" data-fi="text" placeholder="Suchen" aria-label="Suchen" value="${esc(S.f.text)}"></div>
  ${off.length ? `<section class="pl-tag"><div class="pl-tagk"><span>Noch ohne fixes Datum</span></div>${off.map(zeile).join('')}</section>` : ''}
  ${tage.length ? tage.map(d => { const z = o().zu[d]; return `<section class="pl-tag"><div class="pl-tagk"><span>${esc(K.dKurz(d))}</span>${z && !z.deleted ? pill('Geschlossen: ' + (z.grund || 'Schließtag')) : ''}</div>${l.filter(t => t.datum === d).map(zeile).join('')}</section>`; }).join('') : '<div class="empty">Keine Termine in diesem Zeitraum. Wähle oben einen längeren Zeitraum oder lege ein neues Event an.</div>'}
  ${spaeter ? `<p class="muted">${spaeter} einzelne Events liegen nach diesem Zeitraum.</p>` : ''}`;
}

// ---------- Formularfelder
const lab = (k, inner, c = '') => `<label class="${c}">${K.FELDER[k] || k}${inner}</label>`;
const inp = (k, v, typ = 'text', x = '') => `<input name="${k}" type="${typ}" value="${esc(v)}" ${x}>`;
const terminFelder = (w, mitInfo = true) => lab('beginn', inp('beginn', w.beginn, 'time')) + lab('einlass', inp('einlass', w.einlass, 'time')) + `<label>Startgeld in € (0 = gratis)${inp('geld', w.geld, 'number', 'min="0" step="0.01" inputmode="decimal"')}</label>` + lab('format', inp('format', w.format)) + lab('anm', `<select name="anm">${opt(K.ANM, w.anm || 'Nein')}</select>`) + lab('max', inp('max', w.max, 'number', 'min="0"')) + lab('preise', inp('preise', w.preise), 'w') + (mitInfo ? lab('info', inp('info', w.info), 'w') : '');
const bisFeld = v => `<label>Zeitraum bis (nur ohne fixes Datum)${inp('bis', v, 'date')}</label>`;
const zusageFeld = v => `<label data-nur="zusage">Wer muss zusagen? (Hersteller)${inp('zusage', v, 'text', 'maxlength="60" placeholder="Zum Beispiel: Bandai"')}</label>`;
const orteFeld = l => `<div class="w"><div class="muted" style="font-weight:600;font-size:13px">Wo muss das Event stehen?</div><div class="pl-ck">${Object.entries(K.ORTE).map(([k, n]) => `<label><input type="checkbox" name="orte" value="${k}"${(l || []).includes(k) ? ' checked' : ''}>${n}</label>`).join('')}</div></div>`;
function lies(f) { const w = {}; for (const el of f.elements) { if (!el.name || el.type === 'checkbox') continue; w[el.name] = String(el.value).trim(); } if (f.querySelector('[name=orte]')) w.orte = [...f.querySelectorAll('[name=orte]:checked')].map(x => x.value); if (w.geld) w.geld = String(+w.geld); return w; }
// Nur Felder schreiben, die in diesem Formular wirklich geändert wurden: Was ein Kollege inzwischen geändert hat, bleibt
const geaendert = (w, b) => Object.fromEntries(Object.entries(w).filter(([k, v]) => k === 'orte' ? [...v].sort().join() !== [...(b.orte || [])].sort().join() : String(b[k] ?? '') !== v));

const hinweisBox = t => { const h = K.hinweise(o(), t); return h.length ? `<div class="note">${h.map(x => `<div class="row spread"><span>${esc(x.text)}</span>${x.art === 'serie' ? `<button type="button" class="sm" data-a="absagen" data-id="${esc(x.sid)}" data-d="${esc(t.datum)}" data-g="${esc(t.name)}">Serie an diesem Tag absagen</button>` : x.art === 'zusage' ? `<button type="button" class="sm" data-a="gefragt" data-id="${esc(t.eid)}">Heute nachgefragt</button>` : ''}</div>`).join('')}</div>` : ''; };
// angaben: Werte für den Kopiertext (bei Serien der heutige Stand); die Haken vergleichen immer mit den Grunddaten
function orteBox(t, angaben = t) {
  const l = K.orteVon(o(), t), soft = K.liste(o().spiele).find(s => s.name === t.spiel)?.soft;
  const seit = x => t.art === 'reihe' && x.offen && x.t ? K.liste(o().log).filter(m => m.key === t.key && m.t > x.t).sort((a, b) => a.t - b.t) : [];
  return `<section class="panel"><div class="row spread"><h2>Wo ist es eingetragen?</h2><button type="button" class="sm" data-a="kopier" data-t="${esc(K.kopiertext(angaben))}">Angaben kopieren</button></div>
  ${t.art === 'event' && t.stand !== 'Fixiert' && t.stand !== 'Abgesagt' ? `<p class="muted" style="margin:0">Solange der Stand „${esc(t.stand)}“ ist, muss noch nichts eingetragen werden.</p>` : ''}
  <div>${l.map(x => `<div class="pl-ort"><input type="checkbox" id="h-${x.ort}" data-a="haken" data-k="${esc(t.key)}" data-o="${x.ort}"${x.offen || x.neu ? '' : ' checked'}><label for="h-${x.ort}">${K.ORTE[x.ort]}${x.ort === 'turnier' && soft ? ` (${esc(soft)})` : ''}</label>${x.offen ? pill(x.neu ? 'offen' : t.stand === 'Abgesagt' ? 'dort absagen' : 'nachziehen', x.neu ? 'warn' : 'bad') : x.neu ? '' : pill('erledigt', 'ok')}
    ${x.ort === 'webshop' ? `<small>Ohne Uhrzeit, die steht auf der Homepage. <button type="button" class="pl-lk" data-a="kopier" data-t="${esc(K.kopiertext(angaben, true))}">Text für den Webshop kopieren</button></small>` : ''}${x.was?.length ? `<small>${aend(x.was)}</small>` : seit(x).length ? `<small>${seit(x).map(m => esc(m.text || m.titel) + aend(m.was)).join('')}</small>` : ''}${x.von && !x.offen ? `<small>${esc(o().personen[x.von]?.name || '')}, ${zeit(x.t)}</small>` : ''}</div>`).join('') || '<p class="muted">Keine Orte ausgewählt.</p>'}</div></section>`;
}
const verlauf = key => { const l = K.liste(o().log).filter(x => x.key === key).sort((a, b) => b.t - a.t).slice(0, 12); return l.length ? `<section class="panel"><h2>Verlauf</h2><div>${l.map(x => logZeile(x, false)).join('')}</div></section>` : ''; };

// ---------- Ein Event
const BILD = { bild_hp: ['Homepage', 'quadratisch, 1080 × 1080', 1, .1], bild_post: ['Beitrag', 'hoch, 1080 × 1350', .8, .06], bild_story: ['Story', 'hoch, 1080 × 1920', .5625, .05] };
function bilderBox(e) {
  return `<section class="panel"><h2>Bilder</h2><p class="muted" style="margin:0">Fertige Bilder aus Canva hier ablegen (JPG oder PNG), je Plattform eines.</p><div class="pl-bilder">${Object.entries(BILD).map(([k, [n, g, soll, tol]]) => { const b = e[k];
    const alt = b ? ['name', 'datum', 'beginn', 'geld'].filter(f => String(b.zu?.[f] ?? '') !== String(e[f] ?? '')) : [];
    return `<div class="pl-bild"><b>${n}</b><span class="muted">${g}</span>${b ? `<img alt="Bild für ${n}" data-bild="${esc(b.pfad)}">${Math.abs(b.w / b.h - soll) > tol ? pill('anderes Seitenverhältnis', 'warn') : ''}${alt.length ? `<span class="note bad">Seit dem Ablegen geändert: ${esc(alt.map(f => K.FELDER[f]).join(', '))}. Bitte das Bild prüfen.</span>` : ''}<div class="row"><button type="button" class="sm" data-a="bildlad" data-k="${k}">Herunterladen</button><button type="button" class="sm" data-a="bildweg" data-k="${k}">Entfernen</button></div>` : ''}<label class="pl-lab">${b ? 'Ersetzen' : 'Bild wählen'}<input type="file" accept="image/jpeg,image/png" data-bildneu="${k}"></label></div>`; }).join('')}</div></section>`;
}
function vEvent(id) {
  const e = o().events[id]; if (!e || e.deleted) return '<div class="empty">Dieses Event gibt es nicht mehr. <a href="#termine">Zu den Terminen</a></div>';
  const t = K.eventTermin({ id, ...e }); S.form = { art: 'event', id, basis: { ...t } };
  return `<div class="pl-top"><div style="margin-right:auto"><a class="back" href="#termine">Alle Termine</a><h1>${esc(t.name)}</h1><p class="sub">${esc(K.wann(t))}, ${esc(t.spiel)}</p></div>${standPill(t)}</div>${hinweisBox(t)}
  <div class="pl-2"><div><form class="panel" data-f="event"><h2>Angaben</h2><div class="pl-form">${lab('name', inp('name', t.name, 'text', 'required maxlength="120"'), 'w')}${lab('datum', inp('datum', t.datum, 'date', 'required'))}${bisFeld(t.bis)}${lab('spiel', `<select name="spiel">${opt([...new Set([...spiele(), t.spiel])], t.spiel)}</select>`)}${lab('stand', `<select name="stand">${opt(K.STAND, t.stand)}</select>`)}${zusageFeld(t.zusage)}${terminFelder(t)}<label class="w">Ticket-Link im Webshop (kommt in die WhatsApp-Nachrichten)${inp('ticket', t.ticket, 'url', 'maxlength="400" placeholder="https://shop.hivegames.at/shop/…"')}</label>${orteFeld(t.orte)}<label class="w">Kalender-Nummer auf der Homepage (für den Abgleich, meist automatisch)${inp('hp', t.hp, 'text', 'inputmode="numeric"')}</label></div>
    <div class="row"><button class="pri">Speichern</button><button type="button" data-a="kopieevent" data-id="${esc(id)}">Kopieren</button><button type="button" data-a="alsvorlage" data-id="${esc(id)}">Als Vorlage speichern</button><button type="button" class="danger" data-a="loeschevent" data-id="${esc(id)}">Löschen</button></div></form>${bilderBox(t)}</div>
  <div>${orteBox(t)}${waBox(t)}${verlauf(t.key)}</div></div>`;
}
function vNeu(arg) {
  const [art, id] = arg ? arg.split(':') : [], q = art === 'v' ? o().vorlagen[id] : art === 'k' ? o().events[id] : null;
  if (!arg) return `<div class="pl-top"><div><a class="back" href="#termine">Alle Termine</a><h1>Neues Event</h1></div></div><p style="margin:0">Mit einer Vorlage sind Uhrzeit, Startgeld und Format schon ausgefüllt.</p>
    <div class="pl-s">${K.liste(o().vorlagen).sort((a, b) => a.spiel.localeCompare(b.spiel, 'de') || a.name.localeCompare(b.name, 'de')).map(v => `<button type="button" class="pl-k" data-a="geh" data-h="#neu-v:${esc(v.id)}"><b>${esc(v.name)}</b><span class="muted">${esc([v.spiel, v.beginn && v.beginn + ' Uhr', K.euro(v.geld)].filter(Boolean).join(', '))}</span></button>`).join('')}<button type="button" class="pl-k" data-a="geh" data-h="#neu-leer"><b>Ohne Vorlage</b><span class="muted">Alles selbst eintragen</span></button><button type="button" class="pl-k" data-a="geh" data-h="#serieneu"><b>Wiederkehrendes Turnier</b><span class="muted">Zum Beispiel jeden Freitag</span></button></div>`;
  const w = q ? K.kopie(q) : { name: '', spiel: spiele()[0], stand: 'Platzhalter', orte: K.orteFuer('Nein') }; S.form = { art: 'neu', basis: {} };
  return `<div class="pl-top"><div><a class="back" href="#neu">Andere Vorlage</a><h1>Neues Event</h1></div></div><form class="panel" data-f="neu" style="max-width:820px"><div class="pl-form">${lab('name', inp('name', w.name, 'text', 'required maxlength="120"'), 'w')}<div class="w pl-lab" id="tage"><label class="pl-lab">Datum<input type="date" name="tag" required></label></div><div class="w"><button type="button" class="sm" data-a="tagdazu">Weiteres Datum mit denselben Angaben</button></div>${bisFeld('')}${lab('spiel', `<select name="spiel">${opt(spiele(), w.spiel)}</select>`)}${lab('stand', `<select name="stand">${opt(K.STAND.filter(x => x !== 'Abgesagt'), w.stand)}</select>`)}${zusageFeld(w.zusage)}${terminFelder(w)}${orteFeld(w.orte)}</div><p class="muted" style="margin:0">Das Datum ist absichtlich leer, damit nie eines aus einer Kopie stehen bleibt.</p><div class="row"><button class="pri">Event anlegen</button></div></form>`;
}

// ---------- Vorlagen und Serien
function vVorlagen() {
  const tag = K.heute(), s = K.liste(o().serien).sort((a, b) => ((a.tag + 6) % 7) - ((b.tag + 6) % 7) || (a.beginn || '').localeCompare(b.beginn || '')), lauf = s.filter(x => !x.bis || x.bis >= tag), aus = s.filter(x => x.bis && x.bis < tag);
  const karte = x => { const w = K.serienWerte(o(), x.id, tag), n = K.serienTage(o(), x, tag, K.plus(tag, 60)).map(t => K.serienTermin(o(), x, t)).find(K.aktiv); return `<button type="button" class="pl-k" data-a="geh" data-h="#serie-${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(K.rhythmus(x))}${w.beginn ? ', ' + esc(w.beginn) + ' Uhr' : ''}</span><span class="muted">${esc([x.spiel, K.euro(w.geld)].filter(Boolean).join(', '))}</span><span class="muted">${n ? 'Nächster Termin ' + esc(K.dKurz(n.datum)) : 'Kein Termin in den nächsten 60 Tagen'}</span></button>`; };
  return `<div class="pl-top"><h1>Vorlagen und Serien</h1><button type="button" data-a="geh" data-h="#vorlage-neu">Neue Vorlage</button><button type="button" class="pri" data-a="geh" data-h="#serieneu">Neue Serie</button></div>
  <h2>Wiederkehrende Turniere</h2><div class="pl-s">${lauf.map(karte).join('') || '<p class="muted">Noch keine Serie.</p>'}</div>
  <h2>Vorlagen für einzelne Events</h2><div class="pl-s">${K.liste(o().vorlagen).sort((a, b) => a.spiel.localeCompare(b.spiel, 'de') || a.name.localeCompare(b.name, 'de')).map(v => `<button type="button" class="pl-k" data-a="geh" data-h="#vorlage-${esc(v.id)}"><b>${esc(v.name)}</b><span class="muted">${esc([v.spiel, v.beginn && v.beginn + ' Uhr', K.euro(v.geld), v.format].filter(Boolean).join(', '))}</span></button>`).join('') || '<p class="muted">Noch keine Vorlage.</p>'}</div>
  ${aus.length ? `<h2>Beendete Serien</h2><div class="pl-s">${aus.map(karte).join('')}</div>` : ''}`;
}
function vVorlage(id) {
  const v = id === 'neu' ? { name: '', spiel: spiele()[0], orte: K.orteFuer('Nein') } : o().vorlagen[id]; if (!v || v.deleted) return '<div class="empty">Diese Vorlage gibt es nicht mehr. <a href="#vorlagen">Zu den Vorlagen</a></div>';
  S.form = { art: 'vorlage', id, basis: { ...v } };
  return `<div class="pl-top"><div style="margin-right:auto"><a class="back" href="#vorlagen">Vorlagen und Serien</a><h1>${id === 'neu' ? 'Neue Vorlage' : esc(v.name)}</h1></div>${id === 'neu' ? '' : `<button type="button" class="pri" data-a="geh" data-h="#neu-v:${esc(id)}">Event daraus anlegen</button>`}</div>
  <form class="panel" data-f="vorlage" style="max-width:820px"><div class="pl-form">${lab('name', inp('name', v.name, 'text', 'required maxlength="120"'), 'w')}${lab('spiel', `<select name="spiel">${opt([...new Set([...spiele(), v.spiel])], v.spiel)}</select>`)}${terminFelder(v)}${orteFeld(v.orte)}</div><p class="muted" style="margin:0">Änderungen gelten nur für neue Events. Bereits angelegte Events bleiben gleich.</p><div class="row"><button class="pri">Vorlage speichern</button>${id === 'neu' ? '' : `<button type="button" class="danger" data-a="loeschvorlage" data-id="${esc(id)}">Löschen</button>`}</div></form>`;
}
const rhythFeld = s => `<label>Wie oft<select name="art">${opt([['woche', 'Jede Woche'], ['monat', 'Einmal im Monat']], s.art)}</select></label><label>Wochentag<select name="tag">${opt([1, 2, 3, 4, 5, 6, 0].map(i => [i, K.WTL[i]]), s.tag)}</select></label><label data-nur="monat">Welcher im Monat<select name="n">${opt([[1, 'der erste'], [2, 'der zweite'], [3, 'der dritte'], [4, 'der vierte']], s.n || 1)}</select></label>`;
const zuRegelFeld = s => `<label>An Schließtagen<select name="zuRegel">${opt([['aus', 'entfällt der Termin'], ['woche', 'eine Woche später (nur monatlich)']], s.zuRegel || 'aus')}</select></label>`;
function vSerieNeu() {
  S.form = { art: 'serieneu', basis: {} };
  return `<div class="pl-top"><div><a class="back" href="#vorlagen">Vorlagen und Serien</a><h1>Neue Serie</h1></div></div><form class="panel" data-f="serieneu" style="max-width:820px"><div class="pl-form">${lab('name', inp('name', '', 'text', 'required maxlength="120"'), 'w')}${lab('spiel', `<select name="spiel">${opt(spiele())}</select>`)}${rhythFeld({ art: 'woche', tag: 5 })}<label>Erster möglicher Tag${inp('von', K.heute(), 'date', 'required')}</label><label>Endet am (leer = läuft weiter)${inp('bis', '', 'date')}</label>${zuRegelFeld({})}${terminFelder({}, false)}${orteFeld(['homepage', 'turnier'])}</div><div class="row"><button class="pri">Serie anlegen</button></div></form>`;
}
function vSerie(arg) {
  const [id, roh] = arg.split('|'), dat = K.istDatum(roh) ? roh : '', s = o().serien[id]; if (!s || s.deleted) return '<div class="empty">Diese Serie gibt es nicht mehr. <a href="#vorlagen">Zu den Serien</a></div>';
  const x = { id, ...s }, tag = K.heute(), l = K.serienTage(o(), x, tag, K.plus(tag, 182)).map(t => K.serienTermin(o(), x, t)), ok = l.filter(K.aktiv);
  if (S.sid !== arg) { S.sid = arg; S.umfang = dat ? 'einzel' : 'serie'; S.ab = dat || ok[0]?.datum || tag; S.alle = false; }
  if (S.umfang === 'einzel' && !ok.some(t => t.datum === S.ab)) { if (ok.length) S.ab = ok[0].datum; else S.umfang = 'serie'; }
  const einzel = S.umfang === 'einzel', w = einzel ? ok.find(t => t.datum === S.ab) : { ...K.serienWerte(o(), id, S.ab) }; S.form = { art: 'serie', id, basis: { ...w }, stamm: { bis: '', hp: '', zuRegel: 'aus', ...s } };
  const kopf = l.find(t => t.datum === dat);
  const z = t => `<div class="pl-ort" style="grid-template-columns:120px minmax(0,1fr) auto;align-items:center"><b>${esc(K.dKurz(t.datum))}</b><span>${K.aktiv(t) ? esc([t.beginn && t.beginn + ' Uhr', K.euro(t.geld)].filter(Boolean).join(', ')) : t.zu ? 'entfällt, Shop geschlossen' : 'abgesagt: ' + esc(t.weg)} ${t.wv ? pill('verschoben vom ' + K.dKurz(t.wv), 'acc') : ''}${t.eigen.length ? pill('eigens geändert', 'acc') : ''}</span>${t.zu ? '' : t.weg ? `<button type="button" class="sm" data-a="wiederda" data-id="${esc(id)}" data-d="${esc(t.datum)}">Doch spielen</button>` : `<button type="button" class="sm" data-a="absagen" data-id="${esc(id)}" data-d="${esc(t.datum)}">Absagen</button>`}</div>`;
  return `<div class="pl-top"><div style="margin-right:auto"><a class="back" href="#vorlagen">Vorlagen und Serien</a><h1>${esc(s.name)}</h1><p class="sub">${esc(K.rhythmus(s))}, ${esc(s.spiel)}${s.bis ? ', bis ' + esc(K.dKurz(s.bis)) : ''}</p></div></div>
  ${kopf && !K.aktiv(kopf) ? `<div class="note">Am ${esc(K.dKurz(dat))} findet der Termin nicht statt${kopf.zu ? ', weil geschlossen ist' : ': ' + esc(kopf.weg)}.</div>` : ''}
  <div class="pl-2"><div><form class="panel" data-f="serie"><h2>Ändern</h2><div class="pl-form"><label>Was ändern?<select data-um>${opt([['serie', 'Ganze Serie ab einem Tag'], ...(ok.length ? [['einzel', 'Nur einen Termin']] : [])], S.umfang)}</select></label><label>${einzel ? 'Welcher Termin' : 'Gilt ab'}${einzel ? `<select data-ab>${opt(ok.map(t => [t.datum, K.dKurz(t.datum)]), S.ab)}</select>` : `<input type="date" data-ab value="${esc(S.ab)}" min="${tag}" required>`}</label>${terminFelder(w, einzel)}</div><p class="muted" style="margin:0">${einzel ? 'Alle anderen Termine bleiben gleich.' : 'Termine vor diesem Tag bleiben, wie sie waren. Eigens geänderte und abgesagte Termine bleiben ebenfalls.'}</p><div class="row"><button class="pri">${einzel ? 'Diesen Termin ändern' : 'Serie ändern'}</button></div></form>
    <section class="panel"><h2>Nächste Termine</h2><div>${l.slice(0, S.alle ? 99 : 8).map(z).join('') || '<p class="muted">Keine Termine im nächsten halben Jahr.</p>'}</div>${l.length > 8 && !S.alle ? `<div><button type="button" class="sm" data-a="alle">Alle ${l.length} Termine im nächsten halben Jahr zeigen</button></div>` : ''}</section></div>
  <div>${orteBox(K.reihe(x), K.reihe({ ...x, ...K.serienWerte(o(), id, tag) }))}
    <form class="panel" data-f="stamm"><h2>Name, Orte und Ende</h2><div class="pl-form">${lab('name', inp('name', s.name, 'text', 'required maxlength="120"'), 'w')}${lab('spiel', `<select name="spiel">${opt([...new Set([...spiele(), s.spiel])], s.spiel)}</select>`)}<label>Letzter Tag (leer = läuft weiter)${inp('bis', s.bis || '', 'date')}</label>${s.art === 'monat' ? zuRegelFeld(s) : ''}<label>Kalender-Nummer der Homepage${inp('hp', s.hp || '', 'text', 'inputmode="numeric"')}</label>${orteFeld(s.orte)}</div><p class="muted" style="margin:0">Anderer Wochentag? Dann diese Serie beenden und eine neue anlegen, so bleibt die Vergangenheit richtig.</p><div class="row"><button>Speichern</button></div></form>${verlauf('R:' + id)}</div></div>`;
}

// ---------- Zu erledigen
function vAufgaben() {
  const l = K.aufgaben(o()).filter(a => (!S.f.spiel || a.t.spiel === S.f.spiel)), tag = K.heute();
  return `<div class="pl-top"><h1>Zu erledigen</h1><select data-fi="spiel" aria-label="Spiel">${opt([['', 'Alle Spiele'], ...spiele()], S.f.spiel)}</select></div><p style="margin:0">Hier steht, was noch einzutragen oder nach einer Änderung nachzuziehen ist. Erledigtes hakst du beim Event ab.</p>
  ${l.length ? `<div class="pl-liste">${l.map(a => `<button type="button" class="pl-z" data-a="geh" data-h="${a.t.art === 'reihe' ? '#serie-' + esc(a.t.id) : '#event-' + esc(a.t.eid)}"><span class="n">${esc(K.dKurz(a.datum).replace(/\.\d{4}$/, '.'))}</span><b>${esc(a.t.name)}</b><span class="muted">${esc(a.t.art === 'reihe' ? 'Serie, ' + K.rhythmus(a.t) : a.t.spiel)}${a.frist ? `<br>${a.frist < tag ? 'Anmeldefrist war am ' : 'Turnierprogramm bis '}${esc(K.dKurz(a.frist))}` : ''}</span><span class="pl-r">${a.fix ? pill('Datum festlegen', 'warn') : ''}${a.frag ? pill('Zusage erfragen', 'warn') : ''}${a.orte.map(x => pill(K.ORTE[x.ort] + (x.neu ? '' : ' nachziehen'), x.neu ? (x.ort === 'turnier' && a.frist && a.frist < tag ? 'bad' : 'warn') : 'bad')).join('')}</span></button>`).join('')}</div>` : '<div class="empty">Alles erledigt. Neue Aufgaben erscheinen, sobald ein Event auf „Fixiert“ steht, eine Zusage fehlt oder sich etwas ändert.</div>'}`;
}

// ---------- WhatsApp-Erinnerungen (Tommy, 30.12.2026). Vorbereitet wird hier, gesendet immer von Hand in WhatsApp
const STUFE = { woche: 'Ankündigung', tag: 'Erinnerung', korr: 'Korrektur', frueh: 'Vorab' }, HANDY = /Android|iPhone|iPad/i.test(navigator.userAgent);
const waId = f => f.key + '~' + f.stufe, dTag = d => K.dKurz(d).replace(/\.\d{4}$/, '.');
function waListe() {
  const l = W.faellig(o(), K.heute()), k = S.wa.frueh; if (k && !l.some(f => f.key === k)) { const t = W.finde(o(), k); if (t && K.aktiv(t) && t.stand === 'Fixiert' && t.datum >= K.heute()) l.push({ key: k, stufe: 'frueh', t }); else S.wa.frueh = ''; }
  // In WhatsApp geöffnet, aber noch nicht abgehakt, und inzwischen gilt das Event nicht mehr: stehen lassen, sonst fehlt nach dem Verschicken die Korrektur
  for (const [id, f] of Object.entries(S.wa.offen)) if (!l.some(x => x.key === f.key)) { if (f.t.datum < K.heute() || o().wa?.[id]?.t > f.um) delete S.wa.offen[id]; else l.push({ ...f, ueberholt: true }); }
  return S.f.spiel ? l.filter(f => f.t.spiel === S.f.spiel) : l;
}
// Zahl der freien Tickets laut Etron, null = nicht bekannt (dann Haken von Hand). Im Testmodus erfundene Zahlen
const WAFRISCH = 5 * 60e3;
const waNummern = () => [...new Set([...W.faellig(o(), K.heute()), ...W.demnaechst(o(), K.heute())].map(x => W.ticketNr(x.t.ticket)).filter(Boolean))];
async function waLies(neu) {
  const w = S.wa, nr = waNummern(); if (S.prov.kind !== 'dropbox' || w.laedt || !nr.length || (!neu && Date.now() - w.stand < WAFRISCH && nr.every(n => w.gefragt?.includes(n)))) return;
  w.laedt = true; waStatus(); try { w.rest = await freieTickets(S.prov, nr); w.fehler = ''; } catch (e) { w.rest = {}; w.fehler = e.message || 'Etron ist nicht erreichbar.'; }
  w.laedt = false; w.stand = Date.now(); w.gefragt = nr; if (hash() !== 'whatsapp') return;
  if ($('.modal') || (app.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA')) { S.wartet = true; return waStatus(); } const y = scrollY; zeig(); scrollTo(0, y);
}
function waStatusText() {
  const w = S.wa; if (S.prov.kind !== 'dropbox' || !waNummern().length) return ''; if (w.laedt) return 'Die freien Tickets werden aus Etron gelesen.';
  return (w.fehler ? `Ticketzahlen nicht verfügbar: ${esc(w.fehler)} Den Satz zu den wenigen Tickets bitte selbst anhaken.` : w.stand ? `Freie Tickets laut Etron, Stand ${new Date(w.stand).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })} Uhr.` : '') + ' <button type="button" class="pl-lk" data-a="walies">Neu lesen</button>';
}
const waStatus = () => { const e = $('#wa-stand'); if (e) e.innerHTML = waStatusText(); };
const waRest = t => S.wa.rest[W.ticketNr(t.ticket)] ?? null;
const waWenige = f => { const n = waRest(f.t); return S.wa.wenige[waId(f)] ?? (n != null && n > 0 && n <= W.grenze(o())); };
const waNeu = f => W.nachricht(f, K.heute(), { rest: waRest(f.t), knapp: waWenige(f) });
// Ein von Hand geänderter Text gilt nur, solange sich die Angaben dahinter nicht ändern
const waText = f => { if (f.ueberholt) return f.text; const e = S.wa.text[waId(f)]; return e && e.basis === waNeu(f) ? e.v : waNeu(f); };
const waAnders = (a, b) => JSON.stringify(W.schnapp(a)) !== JSON.stringify(W.schnapp(b));
// Merken, was beim Öffnen oder Kopieren wirklich dastand: Ändert ein Kollege danach etwas, braucht es eine Korrektur
function waRaus(id, text) { const f = S.wa.gez[id]; if (f) S.wa.offen[id] = { ...f, text, um: Date.now() }; }
const waApp = () => S.prov.kind === 'dropbox' && !HANDY && (LS.get('vb.wamode3') || 'app') === 'app';
const waZiel = t => t.art === 'event' ? '#event-' + t.eid : `#serie-${t.sid}|${t.datum}`;
function waKarte(f) {
  const id = waId(f), verworfen = !f.ueberholt && S.wa.text[id] && S.wa.text[id].basis !== waNeu(f); if (verworfen) delete S.wa.text[id]; S.wa.gez[id] = f; S.wa.gen[id] = f.ueberholt ? f.text : waNeu(f);
  const { t } = f, anders = f.ueberholt || (S.wa.offen[id] && waAnders(S.wa.offen[id].t, t)), e = t.art === 'event' ? o().events[t.eid] : null, tick = f.stufe !== 'korr' || !['weg', 'offen'].includes(f.was), n = tick ? waRest(t) : null, gr = K.liste(o().spiele).find(s => s.name === t.spiel)?.wa, da = !!e && !e.deleted;
  const wo = t.datum === K.heute() ? 'heute' : t.datum === K.plus(K.heute(), 1) ? 'morgen' : 'am ' + dTag(t.datum), bild = da && f.stufe !== 'korr' && ['bild_post', 'bild_story', 'bild_hp'].map(k => e[k]).find(Boolean), zuTag = o().zu?.[t.datum], knopf = `data-k="${esc(id)}"`;
  return `<section class="panel pl-wa" data-wa="${esc(id)}"><div class="row spread"><h2>${da || t.art === 'serie' ? `<a href="${esc(waZiel(t))}">${esc(t.name)}</a>` : esc(t.name)}</h2><span class="pl-r">${pill(STUFE[f.stufe], f.stufe === 'korr' ? 'bad' : 'neutral')}</span></div>
  <p class="muted" style="margin:0">${esc(t.spiel)}, ${wo}${n == null ? '' : n > 0 ? `, noch ${n} ${n === 1 ? 'Ticket' : 'Tickets'} frei` : ', ausverkauft'}</p>
  ${anders ? '<div class="note bad">Das Event wurde geändert, nachdem du WhatsApp geöffnet oder den Text kopiert hast. Hast du die alte Nachricht schon verschickt? Dann hake sie ab, danach kommt die Korrektur.</div>' : ''}${verworfen ? '<div class="note">Die Angaben haben sich geändert, deshalb wurde der Text neu erstellt. Deine Änderungen am Text bitte noch einmal machen.</div>' : ''}
  ${K.aktiv(t) && zuTag && !zuTag.deleted ? `<div class="note bad">An diesem Tag ist geschlossen (${esc(zuTag.grund || 'Schließtag')}). Bitte zuerst das Event prüfen.</div>` : ''}
  ${tick && da && t.anm === 'Webshop' && !W.istLink(t.ticket) ? `<div class="note">Der Ticket-Link fehlt noch. <a href="${esc(waZiel(t))}">Beim Event eintragen</a></div>` : ''}
  <div class="pl-wa2${bild ? ' mit' : ''}"><label class="pl-lab">Nachricht<textarea rows="${Math.min(14, waText(f).split('\n').length + 1)}" data-watext ${knopf}>${esc(waText(f))}</textarea></label>${bild ? `<div class="pl-bild"><img alt="Bild zum Event" data-bild="${esc(bild.pfad)}"><button type="button" class="sm" data-a="wabild" data-p="${esc(bild.pfad)}">Bild kopieren</button></div>` : ''}</div>
  ${!f.ueberholt && tick && (t.ticket || t.anm === 'Webshop') && !(n != null && n <= 0) ? `<label class="pl-wah"><input type="checkbox" data-wawenige ${knopf}${waWenige(f) ? ' checked' : ''}>Satz „${W.WENIGE}“</label>` : ''}
  <p style="margin:0"><span class="muted">Gruppen:</span> ${gr ? `<b>${esc(gr)}</b>` : `noch nicht hinterlegt, <a href="#einstellungen">in den Einstellungen eintragen</a>`}</p>
  <div class="row"><a class="btn pri" data-waauf href="${esc(W.waLink(waText(f), waApp()))}"${waApp() ? '' : ' target="_blank" rel="noopener"'}>WhatsApp öffnen</a><button type="button" data-a="waok" ${knopf}>Verschickt, abhaken</button><button type="button" data-a="wakopier" ${knopf}>Text kopieren</button><button type="button" data-a="waaus" ${knopf}>${f.stufe === 'frueh' ? 'Doch nicht' : 'Auslassen'}</button></div></section>`;
}
function vWhatsapp() {
  const l = waListe(), dem = W.demnaechst(o(), K.heute()).filter(x => x.t.key !== S.wa.frueh && (!S.f.spiel || x.t.spiel === S.f.spiel)), weg = W.verschickt(o()).filter(r => !S.f.spiel || r.snap?.spiel === S.f.spiel).slice(0, 12);
  return `<div class="pl-top"><h1>WhatsApp</h1><select data-fi="spiel" aria-label="Spiel">${opt([['', 'Alle Spiele'], ...spiele()], S.f.spiel)}</select></div>
  <p style="margin:0;max-width:75ch">Einzelne und monatliche Events, eine Woche vorher und noch einmal am Vortag. WhatsApp öffnen, die Gruppen auswählen, senden und danach hier abhaken.</p>
  ${S.prov.kind === 'local' ? '<div class="note">Testversion: Events, Bestände und Ticket-Links sind erfunden. Zum Ausprobieren die Nachricht am besten an dich selbst schicken.</div>' : ''}
  <p class="muted" id="wa-stand" role="status" style="margin:0">${waStatusText()}</p>
  <h2>Jetzt fällig</h2>${l.length ? l.map(waKarte).join('') : '<div class="empty">Gerade ist nichts zu verschicken.</div>'}
  <h2>Demnächst</h2>${dem.length ? `<div class="pl-liste">${dem.map(({ t, ab, schon }) => `<div class="pl-ort pl-wad"><span class="n">${esc(dTag(t.datum))}</span><span><b><a href="${esc(waZiel(t))}">${esc(t.name)}</a></b><br><span class="muted">${esc(t.spiel)}, Ankündigung ab ${esc(dTag(ab))}${schon ? ', vorab schon verschickt' : ''}</span></span><button type="button" class="sm" data-a="wafrueh" data-k="${esc(t.key)}">Schon jetzt</button></div>`).join('')}</div>` : '<p class="muted" style="margin:0">In den nächsten sechs Wochen ist kein weiteres fixiertes Event eingetragen.</p>'}
  ${weg.length ? `<h2>Zuletzt erledigt</h2><div class="pl-liste">${weg.map(r => `<div class="pl-ort pl-wad"><span class="n">${esc(dTag(r.snap?.datum))}</span><span><b>${esc(r.snap?.name)}</b><br><span class="muted">${esc(STUFE[r.stufe] || '')} ${r.weg ? 'ausgelassen' : 'verschickt'}, ${esc(o().personen[r.von]?.name || 'unbekannt')}, ${zeit(r.t)}</span></span><button type="button" class="sm" data-a="wazurueck" data-id="${esc(r.id)}">Zurücknehmen</button></div>`).join('')}</div>` : ''}`;
}
function waBox(t) {
  const l = W.verschickt(o()).filter(r => r.key === t.key), f = W.faellig(o(), K.heute()).find(x => x.key === t.key); if (!l.length && !(K.aktiv(t) && t.stand === 'Fixiert' && !K.terminOffen(t) && t.datum >= K.heute())) return '';
  return `<section class="panel"><div class="row spread"><h2>WhatsApp</h2><a href="#whatsapp">Zu den Nachrichten</a></div>${f ? `<div class="note">${STUFE[f.stufe]} ist fällig.</div>` : l.length ? '' : `<p class="muted" style="margin:0">Ankündigung ab ${esc(dTag(K.plus(t.datum, -W.VOR)))}, Erinnerung am ${esc(dTag(K.plus(t.datum, -1)))}</p>`}${l.map(r => `<span>${STUFE[r.stufe] || ''} ${r.weg ? 'ausgelassen' : 'verschickt'}, <span class="muted">${esc(o().personen[r.von]?.name || 'unbekannt')}, ${zeit(r.t)}</span></span>`).join('')}</section>`;
}
const waFind = id => waListe().find(f => waId(f) === id);
function waFertig(b, weg) {
  const f = waFind(b.dataset.k); if (!f) return zeig(); if (weg && f.stufe === 'frueh') { S.wa.frueh = ''; return zeig(); }
  const raus = S.wa.offen[b.dataset.k]; if (weg && f.ueberholt) { delete S.wa.offen[b.dataset.k]; return zeig(); }
  S.doc.update(d => W.merke(d, raus && !weg ? { ...f, t: raus.t } : f, ich(), weg)); delete S.wa.offen[b.dataset.k]; delete S.wa.text[b.dataset.k]; delete S.wa.wenige[b.dataset.k]; if (S.wa.frueh === f.key) S.wa.frueh = ''; const y = scrollY; zeig(); scrollTo(0, y); toast(weg ? 'Ausgelassen' : 'Abgehakt');
}
async function waBild(p) {
  try {
    const png = (async () => { const b = await createImageBitmap(await S.prov.readBin(p)), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error('leer')), 'image/png')); })();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); toast('Bild kopiert. In WhatsApp mit Strg + V einfügen.', 4000);
  } catch { toast('Das Kopieren hat nicht geklappt. Bitte mit der rechten Maustaste auf das Bild klicken und „Bild kopieren“ wählen.', 6000); }
}

// ---------- Wochenplan: Text für Canva und Begleittext
const woMo = () => S.wo ||= P.naechste(K.heute()), woX = () => P.woche(o(), woMo());
const woBis = m => `${+m.slice(8)}.${+m.slice(5, 7)}. bis ${dTag(K.plus(m, 5)).replace(/^\S+ /, '')}`;
function woZeile(z, i, l) {
  const k = `data-k="${esc(z.key)}"`, tz = l.filter(y => y.datum === z.datum), j = tz.indexOf(z);
  return `<div class="pl-woz${z.aus ? ' aus' : ''}"><span class="n">${esc(z.zeit ? (z.ab ? 'ab ' : '') + z.zeit : 'offen')}</span><span><b>${esc(z.bild)}</b>${z.text !== z.bild || z.emoji ? `<br><span class="muted">Begleittext: ${esc((z.emoji ? z.emoji + ' ' : '') + z.text)}</span>` : ''}<span class="pl-r" style="justify-content:flex-start">${z.farbig ? pill('farbig', 'acc') : ''}${z.eigen ? pill('eigene Zeile') : z.geaendert ? pill('geändert') : ''}${z.zeit ? '' : pill('Uhrzeit fehlt', 'warn')}${z.zeitAnders ? pill(`im Planer jetzt ${z.plan || 'ohne Uhrzeit'}`, 'bad') : ''}</span></span>
  <span class="row"><button type="button" class="sm" data-a="wozeile" ${k}>Ändern</button><button type="button" class="sm" data-a="woaus" ${k}>${z.aus ? 'Einblenden' : 'Ausblenden'}</button><button type="button" class="sm" data-a="wohoch" ${k} aria-label="${esc(z.bild)} nach oben"${j ? '' : ' disabled'}>↑</button><button type="button" class="sm" data-a="worunter" ${k} aria-label="${esc(z.bild)} nach unten"${j < tz.length - 1 ? '' : ' disabled'}>↓</button></span></div>`;
}
function vWoche() {
  const x = woX(), m = x.m, titel = P.feld(x, 'titel'), einl = P.feld(x, 'einl'), neu = P.seither(x), tage = [...new Set([...x.zeilen.map(z => z.datum), ...x.zu.map(z => z.datum)])].sort(), bild = P.bildZeilen(x, S.luft);
  const alt = f => f.neu ? '<div class="note">Der Planer schlägt inzwischen etwas anderes vor. Dein Text bleibt stehen, bis du ihn zurücksetzt.</div>' : '', reset = (f, k) => f.hand ? `<button type="button" class="sm" data-a="woreset" data-k="${k}">Vorschlag verwenden</button>` : '';
  return `<div class="pl-top"><h1>Wochenplan</h1><div class="row"><button type="button" data-a="wowoche" data-n="-7" aria-label="Woche davor">←</button><b>${esc(woBis(m))}</b><button type="button" data-a="wowoche" data-n="7" aria-label="Woche danach">→</button></div></div>
  <p style="margin:0;max-width:75ch">Prüfen, ändern, kopieren. Alle Änderungen hier gelten nur für diese Woche, die Termine selbst bleiben gleich.</p>
  ${neu.length ? `<div class="note bad"><b>Seit dem Kopieren geändert</b><ul style="margin:6px 0;padding-left:18px">${neu.map(n => `<li>${esc(n.text)}</li>`).join('')}</ul><button type="button" class="sm" data-a="wonach">In Canva nachgezogen</button></div>` : ''}
  ${x.offen.length ? `<div class="note">Noch nicht fixiert, deshalb nicht im Text: ${x.offen.map(t => `<a href="#event-${esc(t.eid)}">${esc(t.name)}</a> (${esc(t.stand)})`).join(', ')}</div>` : ''}
  <div class="pl-2 pl-wo"><div><section class="panel"><div class="row spread"><h2>Zeilen</h2><button type="button" class="sm" data-a="wozeile" data-k="">Zeile ergänzen</button></div>
    ${tage.map(d => `<div class="pl-wot"><b>${esc(dTag(d))}</b>${x.zu.filter(z => z.datum === d).map(z => `<p class="muted" style="margin:6px 0">Geschlossen${z.grund ? ': ' + esc(z.grund) : ''}</p>`).join('')}${x.zeilen.filter(z => z.datum === d).map((z, i) => woZeile(z, i, x.zeilen)).join('')}</div>`).join('') || '<p class="muted">In dieser Woche ist nichts eingetragen.</p>'}
    ${Object.keys(x.w).some(k => /^(z_|n_|titel$|einl$)/.test(k) && x.w[k]) ? '<div><button type="button" class="sm" data-a="woalles">Alle Änderungen dieser Woche verwerfen</button></div>' : ''}</section></div>
  <div><section class="panel"><h2>Text für das Bild</h2><label class="pl-lab">Titel<input data-wofeld="titel" value="${esc(titel.v)}"></label>${alt(titel)}<div class="row"><button type="button" class="pri" data-a="wokopier" data-k="titel">Titel kopieren</button>${reset(titel, 'titel')}</div>
    <div class="pl-wob" role="img" aria-label="Vorschau der drei Spalten">${bild.map(z => `<span class="t">${esc(z.tag) || '&nbsp;'}</span><span class="${z.farbig ? 'f' : ''}">${esc(z.bild) || '&nbsp;'}</span><span class="z${z.farbig ? ' f' : ''}">${esc(z.zeit) || '&nbsp;'}</span>`).join('')}</div>
    <div class="row"><button type="button" class="pri" data-a="wokopier" data-k="tag">Tage kopieren</button><button type="button" class="pri" data-a="wokopier" data-k="bild">Events kopieren</button><button type="button" class="pri" data-a="wokopier" data-k="zeit">Uhrzeiten kopieren</button></div>
    <label class="pl-wah"><input type="checkbox" data-woluft${S.luft ? ' checked' : ''}>Leerzeile zwischen den Tagen</label></section>
  <section class="panel"><h2>Begleittext</h2><label class="pl-lab">Einleitung<textarea rows="7" data-wofeld="einl">${esc(einl.v)}</textarea></label>${alt(einl)}${einl.hand ? `<div>${reset(einl, 'einl')}</div>` : ''}<div class="pl-lab">So sieht der ganze Text aus</div><pre class="pl-wop" id="wo-text">${esc(P.begleittext(x))}</pre><div><button type="button" class="pri" data-a="wokopier" data-k="text">Begleittext kopieren</button></div></section></div></div>`;
}
function woDialog(key) {
  const x = woX(), z = x.zeilen.find(y => y.key === key), w = z || { bild: '', text: '', emoji: '', zeit: '', ab: false, farbig: true };
  dialog(`<h2>${z ? 'Zeile ändern' : 'Zeile ergänzen'}</h2><form data-f="wozeile" data-k="${esc(key)}" class="pl-form">${z ? '' : `<label class="w">Tag<select name="datum">${opt([0, 1, 2, 3, 4, 5, 6].map(i => K.plus(x.m, i)).map(d => [d, dTag(d)]), K.plus(x.m, 5))}</select></label>`}<label class="w">Name im Bild<input name="bild" value="${esc(w.bild)}" required maxlength="120"></label><label class="w">Name im Begleittext${z ? '' : ' (leer = gleich)'}<input name="text" value="${esc(w.text)}" maxlength="160"></label><label>Uhrzeit<input type="time" name="zeit" value="${esc(w.zeit)}"></label><label>Emoji im Begleittext<input name="emoji" value="${esc(w.emoji)}" maxlength="12"></label>
    <div class="w pl-ck"><label><input type="checkbox" name="ab"${w.ab ? ' checked' : ''}>„ab“ vor der Uhrzeit</label><label><input type="checkbox" name="farbig"${w.farbig ? ' checked' : ''}>Besonderes Event, im Bild farbig</label>${z?.t ? `<label><input type="checkbox" name="immer">Namen, Emoji und „ab“ künftig immer so</label>` : ''}</div>
    <div class="w row"><button class="pri">Übernehmen</button><button type="button" data-a="zu">Abbrechen</button>${z?.eigen ? `<button type="button" class="danger" data-a="woweg" data-k="${esc(key)}">Zeile löschen</button>` : ''}</div></form>`);
}
// Titel und Einleitung: erst kurz nach dem Verlassen speichern und neu zeichnen, sonst wäre der Knopf weg, der gerade gedrückt wird
function woSichern() { const p = S.woTipp; if (!p) return; S.woTipp = null; clearTimeout(p.uhr); S.doc.update(d => K.setze(d, 'wp', p.m, { [p.k]: p.v.trim() && p.v !== p.basis ? { v: p.v, basis: p.basis } : null })); }
const woSchreib = fn => { woSichern(); const y = scrollY, m = woMo(); S.doc.update(d => fn(d, m)); zeig(); scrollTo(0, y); };

// ---------- Änderungen
function logZeile(l, ziel = true) {
  const an = (l.an || []).filter(p => o().personen[p] && !o().personen[p].deleted && p !== l.wer), neu = an.includes(ich()) && !l['g_' + ich()];
  const h = l.key?.startsWith('E:') ? '#event-' + l.key.slice(2) : l.key?.startsWith('R:') ? '#serie-' + l.key.slice(2) : '';
  return `<div class="pl-log${neu && ziel ? ' neu' : ''}"><div class="row spread"><b>${ziel && h ? `<a href="${esc(h)}">${esc(l.titel)}</a>` : esc(l.titel)}</b><span class="muted">${esc(o().personen[l.wer]?.name || 'unbekannt')}, ${zeit(l.t)}</span></div>${l.text ? `<span>${esc(l.text)}</span>` : ''}${aend(l.was)}${an.length ? `<span class="muted">${an.map(p => `${esc(o().personen[p].name)} ${K.gesehen(o(), l, p) ? 'hat es gelesen' : 'hat es noch nicht gelesen'}`).join(', ')}</span>` : ''}</div>`;
}
function vLog() {
  const neu = ich() ? K.ungelesen(o(), ich()) : [], l = K.liste(o().log).sort((a, b) => b.t - a.t).slice(0, 150);
  return `<div class="pl-top"><h1>Änderungen</h1>${neu.length ? '<button type="button" class="pri" data-a="gelesen">Alle als gelesen markieren</button>' : ''}</div>${ich() ? `<p style="margin:0">${neu.length ? `<b>${neu.length} neu für dich.</b>` : 'Du hast alles gelesen.'}</p>` : '<div class="note">Wähle oben rechts deinen Namen, dann siehst du, was für dich neu ist.</div>'}${l.length ? `<div class="pl-liste">${l.map(x => logZeile(x)).join('')}</div>` : '<div class="empty">Noch keine Änderungen.</div>'}`;
}

// ---------- Abgleich mit der Homepage
const hpLink = i => `https://hivegames.at/wp-admin/admin-ajax.php?action=wcs_get_events_json&start=${K.plus(K.heute(), i * 28)}&end=${K.plus(K.heute(), i * 28 + 27)}`;
function vAbgleich() {
  const r = S.feed ? K.vergleiche(o(), S.feed, S.bereiche) : null;
  return `<div class="pl-top"><h1>Homepage-Abgleich</h1></div><p style="margin:0;max-width:75ch">Der Planer vergleicht seine Termine mit dem Kalender auf hivegames.at. Er liest nur und ändert dort nichts.</p>
  <section class="panel" style="max-width:900px"><ol style="margin:0;padding-left:20px;display:grid;gap:8px"><li>Einen Zeitraum öffnen: ${[0, 1, 2, 3].map(i => `<a href="${esc(hpLink(i))}" target="_blank" rel="noopener">${esc(K.dKurz(K.plus(K.heute(), i * 28)).replace(/\.\d{4}$/, '.'))} bis ${esc(K.dKurz(K.plus(K.heute(), i * 28 + 27)).replace(/\.\d{4}$/, '.'))}</a>`).join(', ')}</li><li>Auf der Seite mit dem vielen Text alles markieren (Strg + A) und kopieren (Strg + C).</li><li>Hier einfügen (Strg + V) und vergleichen. Weitere Zeiträume einfach danach einfügen, sie kommen dazu.</li></ol>
  <form data-f="feed" style="display:grid;gap:10px"><label class="pl-lab">Kopierter Text<textarea name="roh" rows="3" required></textarea></label><div class="row"><button class="pri">Vergleichen</button>${S.feed ? '<button type="button" data-a="feedweg">Neu beginnen</button>' : ''}</div></form></section>
  ${r ? `<h2>${r.funde.length ? `${r.funde.length} ${r.funde.length === 1 ? 'Abweichung' : 'Abweichungen'}` : 'Keine Abweichungen'} vom ${esc(K.dKurz(r.von))} bis ${esc(K.dKurz(r.bis))}</h2><p class="muted" style="margin:0">${r.gleich} Termine stimmen überein. Verglichen werden Datum, Beginn, Absagen und Startgeld, soweit es auf der Homepage im Kurztext steht.</p>
  ${r.zuTage.length ? `<div class="note"><p style="margin:0 0 8px">An diesen Tagen ist auf der Homepage alles abgesagt. Ist da geschlossen?</p><div class="row">${r.zuTage.map(d => `<button type="button" class="sm" data-a="zutag" data-d="${esc(d)}">${esc(K.dKurz(d))} als Schließtag eintragen</button>`).join('')}</div></div>` : ''}
  ${r.funde.length ? `<div class="pl-liste">${r.funde.map(x => `<div class="pl-log"><div class="row spread"><b><a href="${x.t.art === 'event' ? '#event-' + esc(x.t.eid) : '#serie-' + esc(x.t.sid + '|' + x.t.datum)}">${esc(K.dKurz(x.t.datum))}: ${esc(x.t.name)}</a></b>${x.f?.link ? `<a href="${esc(x.f.link)}" target="_blank" rel="noopener">Auf der Homepage ansehen</a>` : ''}</div><span>${esc(x.text)}</span>${x.art === 'abgesagt' && x.t.art === 'serie' ? `<div><button type="button" class="sm" data-a="absagen" data-id="${esc(x.t.sid)}" data-d="${esc(x.t.datum)}" data-g="laut Homepage">Im Planer auch absagen</button></div>` : ''}</div>`).join('')}</div>` : ''}
  ${r.neu.length ? `<h2>Nur auf der Homepage</h2><p style="margin:0">Hake an, was als neues Event in den Planer soll.</p><form data-f="uebernehmen" class="panel"><div class="tablebox"><table><thead><tr><th>Übernehmen</th><th>Datum</th><th>Name</th><th>Beginn</th><th>Startgeld</th><th>Spiel</th></tr></thead><tbody>${r.neu.map((f, i) => `<tr><td><input type="checkbox" name="i" value="${i}"${S.wahl?.[wahlKey(f)]?.[0] ? ' checked' : ''} aria-label="${esc(f.name)} übernehmen"></td><td>${esc(K.dKurz(f.datum))}</td><td>${esc(f.name)}</td><td>${esc(f.beginn)}</td><td>${esc(K.euro(f.geld))}</td><td><select data-sp="${i}" aria-label="Spiel">${opt(spiele(), S.wahl?.[wahlKey(f)]?.[1] || rateSpiel(f.name))}</select></td></tr>`).join('')}</tbody></table></div><div class="row"><button class="pri">Ausgewählte in den Planer übernehmen</button></div></form>` : ''}
  ${r.zu.length ? `<h2>Schließtage von der Homepage</h2><div class="panel"><span>${r.zu.map(f => esc(K.dKurz(f.datum))).join(', ')}</span><div><button type="button" data-a="zuweg">Als Schließtage übernehmen</button></div></div>` : ''}` : ''}`;
}
const rateSpiel = n => spiele().includes(K.spielVon(n)) ? K.spielVon(n) : 'Sonstiges';

// ---------- Einstellungen
function vEinst() {
  const p = K.liste(o().personen).sort((a, b) => a.name.localeCompare(b.name, 'de')), tag = K.heute();
  return `<h1>Einstellungen</h1>
  <section class="panel"><h2>Personen</h2><p class="muted" style="margin:0">„Immer informieren“ gilt für alle Spiele, zum Beispiel für die Person, die Homepage und Social Media macht. Die E-Mail-Adresse wird nur für „E-Mail vorbereiten“ gebraucht.</p>${p.length ? `<div class="tablebox"><table><thead><tr><th>Name</th><th>E-Mail</th><th>Immer informieren</th><th></th></tr></thead><tbody>${p.map(x => `<tr><td><input class="c" data-p="${esc(x.id)}" data-pf="name" value="${esc(x.name)}" aria-label="Name"></td><td><input class="c" type="email" data-p="${esc(x.id)}" data-pf="mail" value="${esc(x.mail || '')}" aria-label="E-Mail von ${esc(x.name)}"></td><td><input type="checkbox" data-p="${esc(x.id)}" data-pf="immer"${x.immer ? ' checked' : ''} aria-label="${esc(x.name)} immer informieren"></td><td><button type="button" class="sm danger" data-a="loeschperson" data-id="${esc(x.id)}">Entfernen</button></td></tr>`).join('')}</tbody></table></div>` : ''}<form data-f="person" class="row"><label class="pl-lab">Name<input name="name" required maxlength="40"></label><label class="pl-lab">E-Mail (freiwillig)<input name="mail" type="email"></label><button style="align-self:end">Person anlegen</button></form></section>
  <section class="panel"><h2>Spiele und Zuständige</h2><p class="muted" style="margin:0">Die Zuständigen sehen jede Änderung an ihrem Spiel, egal wer sie macht. Die Vorlaufzeit sagt, wie viele Tage vor einem einzelnen Event es im Turnierprogramm stehen soll.</p><div class="tablebox"><table><thead><tr><th>Spiel</th><th>Zuständig</th><th>Turnierprogramm</th><th>Vorlauf in Tagen</th></tr></thead><tbody>${K.liste(o().spiele).sort((a, b) => a.name.localeCompare(b.name, 'de')).map(s => `<tr><td><b>${esc(s.name)}</b></td><td><div class="pl-ck">${p.map(x => `<label><input type="checkbox" data-zust="${esc(s.id)}" value="${esc(x.id)}"${(s.zust || []).includes(x.id) ? ' checked' : ''}>${esc(x.name)}</label>`).join('') || '<span class="muted">Zuerst oben Personen anlegen</span>'}</div></td><td><input class="c" data-sp0="${esc(s.id)}" data-sf="soft" value="${esc(s.soft || '')}" aria-label="Turnierprogramm für ${esc(s.name)}"></td><td><input type="number" min="0" data-sp0="${esc(s.id)}" data-sf="vorlauf" value="${esc(s.vorlauf || 0)}" aria-label="Vorlauf für ${esc(s.name)}"></td></tr>`).join('')}</tbody></table></div><form data-f="spiel" class="row"><label class="pl-lab">Weiteres Spiel<input name="name" required maxlength="40"></label><button style="align-self:end">Spiel anlegen</button></form></section>
  <section class="panel"><h2>WhatsApp</h2><p class="muted" style="margin:0">Welche Gruppen gehören zu welchem Spiel? Der Planer zeigt sie bei der Nachricht an, ausgewählt werden sie in WhatsApp.</p><div class="pl-form">${K.liste(o().spiele).sort((a, b) => a.name.localeCompare(b.name, 'de')).map(s => `<label>${esc(s.name)}<input data-sp0="${esc(s.id)}" data-sf="wa" value="${esc(s.wa || '')}" placeholder="Name der Gruppe"></label>`).join('')}</div><label class="pl-lab" style="max-width:340px">„Nur noch wenige Tickets“ ab so vielen freien Tickets<input type="number" min="0" data-waknapp value="${W.grenze(o())}"></label></section>
  <section class="panel"><h2>Schließtage</h2><p class="muted" style="margin:0">An diesen Tagen entfallen alle Serien von selbst.</p><form data-f="zu" class="row"><label class="pl-lab">Datum<input type="date" name="datum" min="${tag}" required></label><label class="pl-lab">Grund<input name="grund" placeholder="Feiertag"></label><button style="align-self:end">Schließtag eintragen</button></form><div class="pl-zu">${K.liste(o().zu).filter(z => z.id >= tag).sort((a, b) => a.id.localeCompare(b.id)).map(z => `<div><b>${esc(K.dKurz(z.id))}</b><span>${esc(z.grund || '')}</span><button type="button" class="sm" data-a="zuloesch" data-d="${esc(z.id)}" aria-label="${esc(K.dKurz(z.id))} entfernen">Entfernen</button></div>`).join('') || '<p class="muted" style="margin:0">Noch keine eingetragen.</p>'}</div></section>
  <section class="panel"><h2>Weitere Geräte und Sicherung</h2><p style="margin:0">${S.prov.kind === 'dropbox' ? 'Der Planer läuft auf jedem Gerät, auf dem die Vorbestellungen verbunden sind. Ein neues Gerät verbindest du in den Vorbestellungen unter „Einstellungen“ mit dem Einladungscode. Wer diesen Code hat, sieht auch die Vorbestellungen und Kundendaten.' : 'Im Testmodus bleiben die Daten nur in diesem Browser.'}</p><div class="row"><button type="button" data-a="sichern">Sicherung herunterladen</button>${S.prov.kind === 'dropbox' || appZugang() ? '' : '<button type="button" class="danger" data-a="trennen">Testmodus beenden</button>'}</div></section><p class="muted">Version ${esc(APP_VERSION)}</p>`;
}
const vHilfe = () => `<div class="pl-hilfe"><h1>Anleitung und FAQ</h1>${ANLEITUNG.map(([t, x], i) => `<details${i ? '' : ' open'}><summary>${esc(t)}</summary><div>${x}</div></details>`).join('')}<h2>Häufige Fragen</h2>${FAQ.map(([t, x]) => `<details><summary>${esc(t)}</summary><div>${x}</div></details>`).join('')}</div>`;

// ---------- Start ohne Verbindung
function vStart(fehler = '') {
  $('#nav').innerHTML = ''; $('#wer').hidden = $('#sync').hidden = true;
  const app0 = appZugang()?.appKey;
  app.innerHTML = `<div class="pl-start"><h1>Event-Planer</h1>${fehler ? `<div class="note bad">${esc(fehler)}</div>` : ''}<div class="panel">${app0 ? '<h2>Noch einmal versuchen</h2><p style="margin:0">Der Planer verwendet den Zugang der Vorbestellungen auf diesem Gerät.</p><div class="row"><button type="button" class="pri" data-a="neuladen">Noch einmal versuchen</button><a href="./">Zu den Vorbestellungen</a></div>' : '<h2>Zuerst die Vorbestellungen verbinden</h2><p style="margin:0">Der Planer verwendet denselben Zugang wie die Vorbestellungen. Auf diesem Gerät ist die App noch nicht verbunden. Öffne sie, gib dort den Einladungscode ein und klick danach im Menü „Mehr“ auf „Event-Planer“.</p><div><a href="./">Vorbestellungen öffnen</a></div>'}</div>
  ${app0 ? '' : '<div class="panel"><h2>Nur ausprobieren</h2><p style="margin:0">Mit Beispielen, gespeichert nur in diesem Browser.</p><div><button type="button" data-a="test">Ausprobieren</button></div></div>'}</div>`;
}

// ---------- Anzeigen
const NAV = [['termine', 'Termine'], ['aufgaben', 'Zu erledigen'], ['whatsapp', 'WhatsApp'], ['woche', 'Wochenplan'], ['vorlagen', 'Vorlagen und Serien'], ['aenderungen', 'Änderungen'], ['abgleich', 'Homepage-Abgleich'], ['einstellungen', 'Einstellungen'], ['hilfe', 'Anleitung']];
const hash = () => { try { return decodeURIComponent(location.hash.slice(1)) || 'termine'; } catch { return 'termine'; } };
function kopfzeile() {
  if (!S.doc?.obj) return; $('#gesperrt').hidden = !(S.doc.status === 'error' && /ungültig oder widerrufen|^auth$/.test(S.doc.error || ''));
  const h = hash(), an = /^(event|neu)/.test(h) ? 'termine' : /^(serie|vorlage)/.test(h) ? 'vorlagen' : h, neu = ich() ? K.ungelesen(o(), ich()).length : 0, offen = K.aufgaben(o()).length, wa = W.faellig(o(), K.heute()).length;
  $('#nav').innerHTML = NAV.map(([k, n]) => `<a href="#${k}" class="${k === an ? 'on' : ''}"${k === an ? ' aria-current="page"' : ''}>${n}${k === 'aenderungen' && neu ? `<span class="pl-num">${neu}</span>` : k === 'aufgaben' && offen ? ` (${offen})` : k === 'whatsapp' && wa ? ` (${wa})` : ''}</a>`).join('');
  document.title = (neu ? `(${neu}) ` : '') + 'Event-Planer';
  $('#wer').hidden = false; $('#wer').textContent = ich() ? o().personen[ich()].name : 'Wer bist du?';
  const s = $('#sync'), T = { idle: 'Bereit', syncing: 'Speichert', ok: 'Gespeichert', offline: 'Offline, wird später gespeichert', error: 'Fehler beim Speichern' }; s.hidden = false; s.className = 'sync ' + S.doc.status; s.title = S.doc.error || ''; s.lastElementChild.textContent = S.prov.kind === 'local' ? 'Testmodus' : T[S.doc.status] || '';
}
function zeig(oben) {
  if (!S.doc?.obj) return;
  const h = hash(), i = h.indexOf('-'), a = i < 0 ? h : h.slice(0, i), r = i < 0 ? '' : h.slice(i + 1); S.form = null; S.dirty = false; S.wartet = false; if (a !== 'serie') S.sid = null;
  const V = { termine: vTermine, aufgaben: vAufgaben, whatsapp: vWhatsapp, woche: vWoche, vorlagen: vVorlagen, aenderungen: vLog, abgleich: vAbgleich, einstellungen: vEinst, hilfe: vHilfe, event: vEvent, neu: vNeu, serie: vSerie, serieneu: vSerieNeu, vorlage: vVorlage };
  app.innerHTML = (V[a] || vTermine)(r); kopfzeile(); if (oben) scrollTo(0, 0); ladeBilder(); monatFeld(); if (a === 'whatsapp') waLies();
}
function monatFeld() {
  document.querySelectorAll('[data-nur=monat]').forEach(x => { x.hidden = x.closest('form').elements.art?.value !== 'monat'; });
  document.querySelectorAll('[data-nur=zusage]').forEach(x => { x.hidden = x.closest('form').elements.stand?.value !== K.RESERVIERT; });
}
// Neuer Stand von einem anderen Gerät: nicht neu zeichnen, solange jemand tippt, sonst wäre die Eingabe weg
function stand() { kopfzeile(); if (S.chg === S.doc.chg + '|' + S.doc.ver) return; S.chg = S.doc.chg + '|' + S.doc.ver; if (S.dirty || $('.modal') || (app.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName))) { S.wartet = true; return; } const y = scrollY; zeig(); scrollTo(0, y); }

// ---------- Bilder (eigene Dateien im Ordner event-bilder)
async function ladeBilder() { for (const im of app.querySelectorAll('[data-bild]')) { const p = im.dataset.bild; try { if (!S.urls[p]) S.urls[p] = URL.createObjectURL(await S.prov.readBin(p)); im.src = S.urls[p]; } catch { im.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: 'Bild ist nicht abrufbar.' })); } } }
// Hat ein Kollege den Eintrag inzwischen gelöscht, darf Speichern ihn nicht halb leer zurückholen
function weg(c, id) { if (o()[c][id] && !o()[c][id].deleted) return false; toast('Dieser Eintrag wurde inzwischen gelöscht, deine Änderung wurde nicht gespeichert.', 6000); return true; }
async function bildNeu(k, file) {
  if (!file || !braucheIch()) return; if (S.dirty) return toast('Bitte zuerst deine Eingaben speichern, dann das Bild wählen.'); const id = S.form?.id; if (!id) return;
  if (!/^image\/(jpeg|png)$/.test(file.type)) return toast('Bitte ein JPG oder PNG wählen.'); if (file.size > 20e6) return toast('Das Bild ist größer als 20 MB.');
  try { const b = await createImageBitmap(file), pfad = await S.prov.writeBin(`${BILDER}/${id}-${k}-${Date.now()}.${file.type === 'image/png' ? 'png' : 'jpg'}`, file), e = o().events[id], alt = e?.[k]?.pfad; if (weg('events', id)) return S.prov.remove?.(pfad.replace(/^\//, ''))?.catch(() => { });
    const m = schreibe(d => K.setze(d, 'events', id, { [k]: { pfad: pfad.replace(/^\//, ''), w: b.width, h: b.height, zu: { name: e.name, datum: e.datum, beginn: e.beginn || '', geld: e.geld ?? '' } } }), { key: 'E:' + id, titel: e.name, text: `Bild für ${BILD[k][0]} abgelegt.`, spiele: [e.spiel], datum: e.datum }); if (alt) S.prov.remove?.(alt)?.catch(() => { }); if (!S.dirty && S.form?.id === id) zeig(); if (m) toast('Bild gespeichert'); }
  catch (x) { toast('Das Bild konnte nicht gespeichert werden: ' + (x.message || x), 5000); }
}

// Auswahl beim Übernehmen merken, damit sie ein Neuzeichnen übersteht
const wahlKey = f => f.hp + '|' + f.datum + '|' + f.beginn;
function merkeWahl(f) { const r = K.vergleiche(o(), S.feed, S.bereiche); S.wahl = {}; r.neu.forEach((x, i) => { const c = f.querySelector(`[name=i][value="${i}"]`), sp = f.querySelector(`[data-sp="${i}"]`); if (c) S.wahl[wahlKey(x)] = [c.checked, sp.value]; }); }

// ---------- Formulare
// Zeitraum statt Datum: Ende nach dem Anfang, und fixiert ist ein Event erst mit einem Datum
function falscherZeitraum(w) { const t = !w.bis ? '' : w.bis <= w.datum ? 'Der Zeitraum muss nach dem ersten Datum enden.' : w.stand === 'Fixiert' || w.stand === K.RESERVIERT ? `Mit einem Zeitraum kann das Event noch nicht „${w.stand}“ sein. Bitte „Platzhalter“ wählen oder „Zeitraum bis“ leeren.` : ''; if (t) toast(t, 6000); return !!t; }
// Reservierter Tag: vor dem Speichern nachfragen. true = noch nicht bestätigt
function belegt(tage, id, f, knopf) {
  const k = tage.join(), l = f._ok === k ? [] : K.reservierungen(o(), tage).filter(e => e.id !== id); if (!l.length) return false;
  frage('An diesem Tag ist schon reserviert', l.map(e => `${K.dKurz(e.datum)}: ${e.name}${e.zusage ? ', wartet auf Zusage von ' + e.zusage : ''}`).join('. ') + '.', knopf, () => { f._ok = k; f.requestSubmit(); }); return true;
}
const FORM = {
  ichneu(w) { const id = K.neueId('p'); S.doc.update(d => K.setze(d, 'personen', id, { name: w.name, mail: '', immer: false })); merkeIch(id); },
  event(w, f) {
    const { id, basis } = S.form, neu = geaendert(w, basis); if (weg('events', id)) return; if (!Object.keys(neu).length) return toast('Es hat sich nichts geändert.');
    if (!K.istDatum(w.datum)) return toast('Bitte ein gültiges Datum wählen.'); if (falscherZeitraum(w)) return; if (w.ticket && !W.istLink(w.ticket)) return toast('Der Ticket-Link muss mit https:// beginnen.');
    if ('datum' in neu && !w.bis && w.stand !== 'Abgesagt' && belegt([w.datum], id, f, 'Trotzdem speichern')) return;
    if (neu.anm === 'Webshop' && !w.orte.includes('webshop')) neu.orte = [...w.orte, 'webshop'];
    const was = K.unterschiede(basis, { ...basis, ...neu }, Object.keys(K.FELDER)), text = neu.orte ? 'Auswahl der Orte geändert.' : '';
    const m = schreibe(d => K.setze(d, 'events', id, neu), was.length || text ? { key: 'E:' + id, titel: w.name + ', ' + K.wann(w), was, text, spiele: [...new Set([basis.spiel, w.spiel])], datum: w.datum } : null); zeig(); if (was.length) gespeichert(m); else toast('Gespeichert');
  },
  neu(w, f) {
    const tage = [...new Set([...f.querySelectorAll('[name=tag]')].map(x => x.value).filter(Boolean))].sort(); if (!tage.length || !tage.every(K.istDatum)) return toast('Bitte ein gültiges Datum wählen.');
    if (w.bis && tage.length > 1) return toast('Ein Zeitraum geht nur mit einem einzigen Datum.'); if (falscherZeitraum({ ...w, datum: tage[0] })) return;
    if (!w.bis && belegt(tage, '', f, 'Trotzdem anlegen')) return;
    delete w.tag; if (w.anm === 'Webshop' && !w.orte.includes('webshop')) w.orte.push('webshop'); const ids = tage.map(() => K.neueId('e'));
    const m = schreibe(d => tage.forEach((t, i) => K.setze(d, 'events', ids[i], { ...w, datum: t, hp: '' })), { key: 'E:' + ids[0], titel: w.name, text: 'Neu angelegt für ' + (w.bis ? K.wann({ datum: tage[0], bis: w.bis }) : tage.map(K.dKurz).join(', ')) + `, Stand ${w.stand}.`, spiele: [w.spiel], datum: tage[0] }); S.dirty = false; location.hash = '#event-' + ids[0]; gespeichert(m);
  },
  vorlage(w) { const id = S.form.id === 'neu' ? K.neueId('v') : S.form.id, neu = S.form.id === 'neu' ? w : geaendert(w, S.form.basis); if (!Object.keys(neu).length) return toast('Es hat sich nichts geändert.'); S.doc.update(d => K.setze(d, 'vorlagen', id, neu)); S.dirty = false; toast('Vorlage gespeichert'); if (S.form.id === 'neu') location.hash = '#vorlage-' + id; else zeig(); },
  serieneu(w) {
    if (w.bis && w.bis < w.von) return toast('Das Ende liegt vor dem Beginn.'); const id = K.neueId('s'); w.tag = +w.tag; w.n = +w.n; if (w.art === 'woche') w.zuRegel = 'aus';
    const m = schreibe(d => K.setze(d, 'serien', id, { ...w, hp: '' }), { key: 'R:' + id, titel: w.name, text: `Neue Serie, ${K.rhythmus(w)} ab ${K.dKurz(w.von)}.`, spiele: [w.spiel], datum: w.von }); S.dirty = false; location.hash = '#serie-' + id; gespeichert(m);
  },
  serie(w, f) {
    const { id, basis } = S.form, neu = geaendert(w, basis), s = o().serien[id], einzel = S.umfang === 'einzel', ab = f.querySelector('[data-ab]').value; if (!Object.keys(neu).length) return toast('Es hat sich nichts geändert.');
    if (!K.istDatum(ab) || ab < K.heute()) return toast('Bitte einen Tag ab heute wählen.');
    const m = schreibe(d => einzel ? K.setze(d, 'ausnahmen', id + '|' + ab, neu) : K.serieAb(d, id, ab, neu), { key: 'R:' + id, titel: s.name, was: K.unterschiede(basis, { ...basis, ...neu }, Object.keys(neu)), text: einzel ? `Nur am ${K.dKurz(ab)}.` : `Ganze Serie ab ${K.dKurz(ab)}.`, spiele: [s.spiel], datum: ab }); zeig(); gespeichert(m);
  },
  stamm(w) {
    const id = S.form.id, s = S.form.stamm; if (weg('serien', id)) return; const neu = geaendert(w, s); if (!Object.keys(neu).length) return toast('Es hat sich nichts geändert.');
    if (w.bis && s.von && w.bis < s.von) return toast('Das Ende liegt vor dem Beginn der Serie.');
    const was = K.unterschiede(s, { ...s, ...neu }, ['name', 'spiel']), text = 'bis' in neu ? (w.bis ? `Letzter Tag ist ${K.dKurz(w.bis)}.` : 'Läuft ohne Ende weiter.') : neu.zuRegel ? (w.zuRegel === 'woche' ? 'An Schließtagen wird eine Woche später gespielt.' : 'An Schließtagen entfällt der Termin.') : neu.orte ? 'Auswahl der Orte geändert.' : '';
    const wichtig = was.length || 'bis' in neu || 'zuRegel' in neu, m = schreibe(d => K.setze(d, 'serien', id, neu), wichtig || neu.orte ? { key: 'R:' + id, titel: w.name, was, text, spiele: [...new Set([s.spiel, w.spiel])] } : null); zeig(); if (wichtig) gespeichert(m); else toast('Gespeichert');
  },
  feed(w) { try { const f = K.liesHomepage(w.roh), t = f.map(x => x.datum).sort(); if (!f.length) return toast('In diesem Zeitraum steht nichts im Kalender.');
    S.bereiche = [...(S.bereiche || []), [t[0], t[t.length - 1]]]; S.feed = [...(S.feed || []).filter(x => x.datum < t[0] || x.datum > t[t.length - 1]), ...f];
    const hp = K.vergleiche(o(), S.feed, S.bereiche).erkannt; if (hp.length) S.doc.update(d => hp.forEach(x => K.setze(d, 'events', x.eid, { hp: x.hp }))); zeig(); } catch (e) { toast(e.message, 7000); } },
  uebernehmen(w, f) {
    const r = K.vergleiche(o(), S.feed, S.bereiche), l = [...f.querySelectorAll('[name=i]:checked')].map(x => ({ ...r.neu[+x.value], spiel: f.querySelector(`[data-sp="${x.value}"]`).value })); if (!l.length) return toast('Nichts ausgewählt.');
    schreibe(d => { for (const x of l) { const id = K.neueId('e'); K.setze(d, 'events', id, { name: x.name, spiel: x.spiel, datum: x.datum, beginn: x.beginn, einlass: '', geld: x.geld === '' ? '' : String(+x.geld), format: '', preise: '', anm: 'Nein', max: '', info: '', stand: 'Fixiert', orte: ['homepage', 'turnier'], hp: x.hp }); K.hake(d, K.eventTermin({ id, ...d.events[id] }), 'homepage', ich()); } }, { titel: 'Termine von der Homepage übernommen', text: l.map(x => `${K.dKurz(x.datum)} ${x.name}`).join(', '), spiele: [...new Set(l.map(x => x.spiel))] }); zeig(); toast(l.length + ' Termine übernommen');
  },
  person(w) { S.doc.update(d => K.setze(d, 'personen', K.neueId('p'), { name: w.name, mail: w.mail, immer: false })); zeig(); },
  spiel(w) { if (spiele().some(s => s.toLowerCase() === w.name.toLowerCase())) return toast('Dieses Spiel gibt es schon.'); S.doc.update(d => K.setze(d, 'spiele', K.neueId('sp'), { name: w.name, soft: '', vorlauf: 0, zust: [] })); zeig(); },
  zu(w) { schreibe(d => K.setze(d, 'zu', w.datum, { grund: w.grund || 'Schließtag' }), { titel: 'Schließtag ' + K.wann(w), text: w.grund, spiele: spiele(), datum: w.datum }); zeig(); toast('Schließtag eingetragen'); },
};

// ---------- Knöpfe
const AKT = {
  zu, geh(b) { location.hash = b.dataset.h; }, kopier(b) { kopiere(b.dataset.t); }, alle() { S.alle = true; zeig(); },
  ich(b) { merkeIch(b.dataset.id); },
  tagdazu() { const l = document.createElement('label'); l.className = 'pl-lab'; l.innerHTML = 'Weiteres Datum<input type="date" name="tag">'; $('#tage').append(l); l.lastChild.focus(); },
  haken(b) {
    if (!ich()) { b.checked = !b.checked; return werBistDu(); } const k = b.dataset.k, id = k.slice(2), t = k[0] === 'E' ? K.eventTermin({ id, ...o().events[id] }) : K.reihe({ id, ...o().serien[id] });
    S.doc.update(d => b.checked ? K.hake(d, t, b.dataset.o, ich()) : K.enthake(d, t, b.dataset.o)); if (S.dirty) toast(b.checked ? 'Abgehakt' : 'Wieder offen'); else { const y = scrollY; zeig(); scrollTo(0, y); $('#h-' + b.dataset.o)?.focus(); }
  },
  absagen(b) { const { id, d, g } = b.dataset; dialog(`<h2>${esc(o().serien[id].name)} am ${esc(K.dKurz(d))} absagen</h2><form data-f="weg" data-id="${esc(id)}" data-d="${esc(d)}" style="display:grid;gap:12px"><label class="pl-lab">Grund<input name="grund" value="${esc(g || '')}" placeholder="Zum Beispiel: anderes Event" maxlength="80"></label><div class="row"><button class="pri">Termin absagen</button><button type="button" data-a="zu">Abbrechen</button></div></form>`); },
  wiederda(b) { const { id, d } = b.dataset, s = o().serien[id], m = schreibe(x => K.setze(x, 'ausnahmen', id + '|' + d, { weg: '' }), { key: 'R:' + id, titel: s.name, text: `Findet am ${K.dKurz(d)} doch statt.`, spiele: [s.spiel], datum: d }); zeig(); gespeichert(m); },
  kopieevent(b) { location.hash = '#neu-k:' + b.dataset.id; },
  gefragt(b) { const id = b.dataset.id, e = o().events[id]; if (weg('events', id)) return; schreibe(d => K.setze(d, 'events', id, { gefragt: K.heute() }), { key: 'E:' + id, titel: e.name, text: `Bei ${e.zusage || 'dem Hersteller'} wegen der Zusage nachgefragt.`, spiele: [e.spiel], datum: e.datum }); zeig(); toast(`Notiert. In ${K.FRAGTAGE} Tagen erinnert der Planer wieder.`, 4000); },
  alsvorlage(b) { const w = K.kopie(o().events[b.dataset.id]), id = K.neueId('v'); delete w.datum; delete w.stand; delete w.hp; delete w.zusage; S.doc.update(d => K.setze(d, 'vorlagen', id, w)); toast('Als Vorlage gespeichert'); location.hash = '#vorlage-' + id; },
  loeschevent(b) { const id = b.dataset.id, e = o().events[id]; frage(`${e.name} löschen?`, 'Das Event verschwindet aus dem Planer. Steht es schon irgendwo, setze lieber den Stand auf „Abgesagt“, dann erinnert der Planer an die Absage.', 'Löschen', () => { schreibe(d => { K.loesche(d, 'events', id); for (const h of K.liste(d.haken)) if (h.id.startsWith(`E:${id}~`)) K.loesche(d, 'haken', h.id); }, { titel: e.name + ', ' + K.wann(e), text: 'Aus dem Planer gelöscht.', spiele: [e.spiel], datum: e.datum }); S.dirty = false; location.hash = '#termine'; }); },
  loeschvorlage(b) { frage('Vorlage löschen?', 'Bereits angelegte Events bleiben.', 'Löschen', () => { S.doc.update(d => K.loesche(d, 'vorlagen', b.dataset.id)); S.dirty = false; location.hash = '#vorlagen'; }); },
  loeschperson(b) { const x = o().personen[b.dataset.id]; frage(`${x.name} entfernen?`, 'Die Person bekommt keine Änderungen mehr angezeigt und ist für kein Spiel mehr zuständig.', 'Entfernen', () => { S.doc.update(d => { K.loesche(d, 'personen', b.dataset.id); if (x.kuerzel) K.setze(d, 'raus', x.kuerzel, { name: x.name }); for (const s of K.liste(d.spiele)) if ((s.zust || []).includes(b.dataset.id)) K.setze(d, 'spiele', s.id, { zust: s.zust.filter(p => p !== b.dataset.id) }); }); zeig(); }); },
  zuloesch(b) { const d = b.dataset.d; schreibe(x => K.loesche(x, 'zu', d), { titel: 'Schließtag ' + K.dKurz(d), text: 'Entfernt, an diesem Tag ist doch geöffnet.', spiele: spiele(), datum: d }); zeig(); },
  zuweg() { const l = K.vergleiche(o(), S.feed, S.bereiche).zu; schreibe(d => l.forEach(f => K.setze(d, 'zu', f.datum, { grund: 'laut Homepage' })), { titel: 'Schließtage übernommen', text: l.map(f => K.dKurz(f.datum)).join(', '), spiele: spiele() }); zeig(); toast('Übernommen'); },
  zutag(b) { FORM.zu({ datum: b.dataset.d, grund: 'laut Homepage' }); },
  feedweg() { S.feed = S.bereiche = null; zeig(); },
  gelesen() { S.doc.update(d => K.lies(d, K.ungelesen(d, ich()).map(l => l.id), ich())); zeig(); },
  bildweg(b) { const { id } = S.form, k = b.dataset.k, e = o().events[id], p = e?.[k]?.pfad; if (weg('events', id)) return; schreibe(d => K.setze(d, 'events', id, { [k]: null }), { key: 'E:' + id, titel: e.name, text: `Bild für ${BILD[k][0]} entfernt.`, spiele: [e.spiel], datum: e.datum }); zeig(); if (p) S.prov.remove?.(p)?.catch(() => { }); },
  bildlad(b) { const x = o().events[S.form.id], p = x[b.dataset.k].pfad; if (!S.urls[p]) return toast('Das Bild wird noch geladen.'); Object.assign(document.createElement('a'), { href: S.urls[p], download: `${x.datum} ${x.name} ${BILD[b.dataset.k][0]}.${p.split('.').pop()}`.replace(/[\\/:*?"<>|]/g, '') }).click(); },
  sichern() { const u = URL.createObjectURL(new Blob([JSON.stringify(o(), null, 1)], { type: 'application/json' })); Object.assign(document.createElement('a'), { href: u, download: `event-planer-${K.heute()}.json` }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); },
  trennen() { frage('Testmodus beenden?', 'Die Beispieldaten in diesem Browser werden gelöscht.', 'Beenden', () => { for (const k of [TEST, ICH, 'vb.file:' + DATEI]) LS.del(k); S.doc = null; clearInterval(S.takt); location.hash = ''; location.reload(); }); },
  walies() { waLies(true); }, waok(b) { waFertig(b); }, waaus(b) { waFertig(b, true); }, wabild(b) { waBild(b.dataset.p); },
  wakopier(b) { const x = b.closest('[data-wa]').querySelector('textarea').value; waRaus(b.dataset.k, x); kopiere(x); }, wafrueh(b) { S.wa.frueh = b.dataset.k; zeig(); [...document.querySelectorAll('[data-wa]')].pop()?.scrollIntoView({ block: 'center' }); },
  wazurueck(b) { S.doc.update(d => W.vergiss(d, b.dataset.id)); const y = scrollY; zeig(); scrollTo(0, y); toast('Zurückgenommen'); },
  wowoche(b) { woSichern(); S.wo = K.plus(woMo(), +b.dataset.n); zeig(); }, wozeile(b) { woDialog(b.dataset.k); },
  woaus(b) { const z = woX().zeilen.find(y => y.key === b.dataset.k); if (z) woSchreib((d, m) => P.aendere(d, m, z.key, { aus: !z.aus })); },
  wohoch(b) { woSchreib((d, m) => P.schiebe(d, m, b.dataset.k, -1)); }, worunter(b) { woSchreib((d, m) => P.schiebe(d, m, b.dataset.k, 1)); },
  woweg(b) { zu(); woSchreib((d, m) => K.setze(d, 'wp', m, { [b.dataset.k]: null })); }, woreset(b) { woSchreib((d, m) => K.setze(d, 'wp', m, { [b.dataset.k]: null })); },
  woalles() { frage('Änderungen verwerfen?', 'Titel, Einleitung und alle Zeilen dieser Woche stehen danach wieder so da, wie der Planer sie vorschlägt.', 'Verwerfen', () => woSchreib((d, m) => P.zurueck(d, m))); },
  wonach() { woSchreib((d, m) => P.merkeKopie(d, m, true)); },
  async wokopier(b) { woSichern(); const x = woX(), k = b.dataset.k; await kopiere(k === 'titel' ? P.feld(x, 'titel').v : k === 'text' ? P.begleittext(x) : P.spalte(x, k, S.luft)); S.doc.update(d => P.merkeKopie(d, x.m)); },
  neuladen() { location.reload(); },
  async test() { LS.set(TEST, '1'); await oeffne(new LocalProvider(), true); },
};
FORM.weg = (w, f) => { const { id, d } = f.dataset, s = o().serien[id]; const m = schreibe(x => K.setze(x, 'ausnahmen', id + '|' + d, { weg: w.grund || 'abgesagt' }), { key: 'R:' + id, titel: s.name, text: `Am ${K.dKurz(d)} abgesagt${w.grund ? ': ' + w.grund : ''}.`, spiele: [s.spiel], datum: d }); zeig(); gespeichert(m); };
FORM.wozeile = (w, f) => {
  const key = f.dataset.k, e = f.elements, n = { bild: w.bild, text: w.text || w.bild, emoji: w.emoji, zeit: w.zeit, ab: e.ab.checked, farbig: e.farbig.checked }, z = key && woX().zeilen.find(y => y.key === key), immer = !!e.immer?.checked; zu(); if (key && !z) return zeig();
  woSchreib((d, m) => { if (!z) return P.aendere(d, m, 'n_' + K.neueId('w'), { ...n, datum: w.datum }); if (immer) P.immerSo(d, z, n); P.zeileSetzen(d, m, z, n); }); toast(immer ? 'Gilt ab jetzt für alle Wochen' : 'Geändert für diese Woche');
};
function frage(t, x, k, fn) { dialog(`<h2>${esc(t)}</h2><p style="margin:0">${esc(x)}</p><div class="row"><button type="button" data-a="zu">Abbrechen</button><button type="button" class="danger" data-a="jafrage">${esc(k)}</button></div>`); AKT.jafrage = () => { zu(); fn(); }; }

const OHNE = new Set(['zu', 'geh', 'kopier', 'alle', 'ich', 'tagdazu', 'haken', 'kopieevent', 'feedweg', 'bildlad', 'neuladen', 'sichern', 'trennen', 'test', 'jafrage', 'wabild', 'wakopier', 'wafrueh', 'walies', 'wowoche', 'wokopier']), FREI = new Set(['ichneu', 'feed']), ZEICHNET = new Set(['absagen', 'wiederda', 'bildweg', 'alle', 'gefragt']);
// auch Mittelklick zählt als Öffnen
for (const n of ['click', 'auxclick']) document.addEventListener(n, e => { const a = e.target.closest?.('[data-waauf]'), c = a?.closest('[data-wa]'); if (c) waRaus(c.dataset.wa, c.querySelector('textarea').value); });
document.addEventListener('click', e => { if (e.target.closest('#wer')) return werBistDu(); const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a; if (!OHNE.has(a) && !braucheIch()) return; if (S.dirty && ZEICHNET.has(a)) return toast('Bitte zuerst deine Eingaben speichern.'); AKT[a]?.(b); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') zu(); });
document.addEventListener('submit', e => { const f = e.target; if (!f.dataset.f) return; e.preventDefault(); if (!FREI.has(f.dataset.f) && !braucheIch()) return; FORM[f.dataset.f]?.(lies(f), f); });
document.addEventListener('input', e => { const t = e.target; if (t.dataset.fi === 'text') { S.f.text = t.value; clearTimeout(S.tt); S.tt = setTimeout(() => { const p = t.selectionStart; zeig(); const n = $('[data-fi=text]'); if (n) { n.focus(); n.setSelectionRange(p, p); } }, 250); } else if (S.form && t.closest('form') && t.name && app.contains(t)) S.dirty = true;
  if (t.closest('[data-f=uebernehmen]')) merkeWahl(t.closest('form'));
  if ('watext' in t.dataset) { S.wa.text[t.dataset.k] = { v: t.value, basis: S.wa.gen[t.dataset.k] }; t.closest('[data-wa]').querySelector('[data-waauf]').href = W.waLink(t.value, waApp()); } });
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (d.wofeld) { const k = d.wofeld, b = P.feld(woX(), k).vorschlag, v = t.value; woSichern(); S.woTipp = { m: woMo(), k, v, basis: b, uhr: setTimeout(() => { woSichern(); const y = scrollY; if (hash() === 'woche' && !$('.modal') && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) { zeig(); scrollTo(0, y); } }, 400) }; }
  else if ('woluft' in d) { S.luft = t.checked; const y = scrollY; zeig(); scrollTo(0, y); }
  else if (d.fi && d.fi !== 'text') { S.f[d.fi] = d.fi === 'wochen' ? +t.value : t.value; zeig(); }
  else if ('um' in d || ('ab' in d && t.tagName === 'SELECT')) { // Umfang oder Tag gewechselt: schon Eingetipptes mitnehmen
    const w = geaendert(lies(t.form), S.form.basis); if ('um' in d) S.umfang = t.value; else S.ab = t.value;
    neuMit(w);
  }
  else if (t.name === 'art' || t.name === 'stand') monatFeld();
  else if ('wawenige' in d) { const k = d.k, tx = S.wa.text[k]; S.wa.wenige[k] = t.checked; const f = waFind(k); if (tx && f) S.wa.text[k] = { v: W.mitWenige(tx.v, t.checked), basis: waNeu(f) }; if (f) S.wa.gen[k] = waNeu(f); const c = t.closest('[data-wa]'); if (f) { c.querySelector('textarea').value = waText(f); c.querySelector('[data-waauf]').href = W.waLink(waText(f), waApp()); } }
  else if ('waknapp' in d) { if (!braucheIch()) return zeig(); S.doc.update(x => K.setze(x, 'einst', 'wa', { knapp: t.value.trim() })); toast('Gespeichert'); }
  else if (d.bildneu) bildNeu(d.bildneu, t.files[0]);
  else if (d.p || d.zust || d.sp0) {
    if (!braucheIch()) return zeig();
    if (d.p) { const v = d.pf === 'immer' ? t.checked : t.value.trim(); if (d.pf === 'name' && !v) return zeig(); if (!t.checkValidity()) return toast('Diese E-Mail-Adresse ist nicht vollständig.'); S.doc.update(x => K.setze(x, 'personen', d.p, { [d.pf]: v })); }
    else if (d.zust) S.doc.update(x => { const l = new Set(x.spiele[d.zust]?.zust || []); if (t.checked) l.add(t.value); else l.delete(t.value); K.setze(x, 'spiele', d.zust, { zust: [...l] }); });
    else S.doc.update(x => K.setze(x, 'spiele', d.sp0, { [d.sf]: d.sf === 'vorlauf' ? +t.value || 0 : t.value.trim() }));
    toast('Gespeichert'); kopfzeile();
  }
});
// Serienformular mit anderem Umfang oder Tag neu zeichnen, schon Eingetipptes bleibt
function neuMit(w) {
  const alt = $('[data-f=stamm]'), st = alt && Object.keys(geaendert(lies(alt), S.form.stamm)).length ? [...alt.elements].map(e => [e.value, e.checked]) : null;
  zeig(); const f = $('[data-f=serie]'); for (const [k, v] of Object.entries(w)) if (f?.elements[k]) { f.elements[k].value = v; S.dirty = true; }
  if (st) { [...$('[data-f=stamm]').elements].forEach((e, i) => { if (e.type === 'checkbox') e.checked = st[i][1]; else e.value = st[i][0]; }); S.dirty = true; }
}
// Das Datumsfeld meldet beim Tippen schon halbe Eingaben, deshalb erst beim Verlassen übernehmen
document.addEventListener('focusout', e => { const t = e.target; if (!('ab' in (t.dataset || {})) || t.tagName !== 'INPUT' || t.value === S.ab || !K.istDatum(t.value) || t.value < K.heute()) return;
  const w = geaendert(lies(t.form), S.form.basis), ziel = e.relatedTarget?.name, form = e.relatedTarget?.form?.dataset.f, knopf = e.relatedTarget?.closest?.('button,a'); S.ab = t.value; if (knopf) return; neuMit(w); if (ziel && form) $(`[data-f=${form}]`)?.elements[ziel]?.focus?.(); });
document.addEventListener('focusout', () => setTimeout(() => { if (S.wartet && !S.dirty) { S.chg = ''; stand(); } }, 100));
let vorher = location.hash;
addEventListener('hashchange', () => {
  if (S.dirty && S.form && location.hash !== vorher) { const ziel = location.hash; history.replaceState(null, '', vorher || '#termine'); return frage('Eingaben verwerfen?', 'Du hast etwas geändert, aber noch nicht gespeichert.', 'Verwerfen', () => { S.dirty = false; location.hash = ziel; }); }
  vorher = location.hash; zeig(true);
});
addEventListener('beforeunload', e => { if (S.dirty && S.form) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (!S.doc) return; if (document.hidden) S.doc.saveCache(); else S.doc.sync(); });
for (const n of ['pointerdown', 'keydown']) document.addEventListener(n, () => { if (S.doc && S.prov.kind === 'dropbox') { const w = pause(); sess('vb.act', String(Date.now())); if (w) kopfzeile(); } }, { passive: true, capture: true });
addEventListener('online', () => S.doc?.sync());

// ---------- Verbinden
async function oeffne(p, test) {
  if (!test) pause();
  if (test) { const m = new Map(); p.writeBin = async (n, b) => { m.set(n, b); return n; }; p.readBin = async n => { if (!m.has(n)) throw new Error('weg'); return m.get(n); }; p.remove = async n => { m.delete(n); }; }
  S.prov = p; const d = new SyncDoc(p, DATEI, null, test ? null : 'ep.cache'); await d.loadCache(); await d.sync();
  if (!d.obj) { // Datei gibt es noch nicht (erster Aufruf). Bei einem Fehler nichts anlegen, sonst entstünde ein leerer zweiter Stand
    if (d.status !== 'ok') return vStart(d.status === 'offline' ? 'Dropbox ist gerade nicht erreichbar. Bitte noch einmal versuchen.' : 'Die Daten konnten nicht geladen werden: ' + (d.error || ''));
    d.obj = K.leer(); K.startwerte(d.obj); if (test) beispiele(d.obj); d.dirty = true; await d.sync();
  }
  S.doc = d; if (!test && d.status === 'ok') { if (K.leute(structuredClone(d.obj), appLeute())) d.update(x => K.leute(x, appLeute())); }
  if (K.liste(d.obj.log).some(l => l.t < Date.now() - 400 * 864e5)) d.update(x => K.aufraeumen(x)); if (K.liste(d.obj.wa).some(l => l.t < Date.now() - 400 * 864e5)) d.update(x => W.aufraeumenWa(x));
  if (test) await waBeispiele(d, p);
  S.chg = d.chg + '|' + d.ver; d.on(stand); clearInterval(S.takt); S.takt = setInterval(() => { if (!document.hidden || S.doc.dirty) S.doc.sync(); }, 30000); zeig(true); if (!ich()) werBistDu();
}
// Mitarbeiterliste der Vorbestellungen: die App legt Kürzel und Namen dafür in diesem Browser ab (js/app.js, leuteMerken)
const appLeute = () => { try { return JSON.parse(LS.get('vb.leute') || '[]'); } catch { return []; } };
// Erfundene Beispiele für den Testmodus
function beispiele(d) {
  const t = K.heute(), sa = n => { let x = K.plus(t, n); while (K.wtag(x) !== 6) x = K.plus(x, 1); return x; };
  for (const [id, name, immer] of [['p-a', 'Anna (PR)', true], ['p-b', 'Ben', false], ['p-c', 'Clara', false]]) K.setze(d, 'personen', id, { name, mail: '', immer });
  for (const [sp, p] of [['sp-0', 'p-b'], ['sp-2', 'p-c']]) K.setze(d, 'spiele', sp, { zust: [p] });
  const b = { einlass: '', preise: '', max: '', info: '', hp: '' };
  K.setze(d, 'events', 'e-1', { ...b, name: 'Beispiel: Liga-Cup', spiel: 'Pokémon', datum: sa(20), beginn: '11:00', geld: '15', format: 'Standard', anm: 'Webshop', stand: 'Fixiert', orte: K.orteFuer('Webshop') });
  K.setze(d, 'events', 'e-2', { ...b, name: 'Beispiel: Prerelease', spiel: 'Magic: The Gathering', datum: sa(27), beginn: '18:30', geld: '35', format: 'Sealed', anm: 'Webshop', stand: 'Noch nicht genehmigt', orte: K.orteFuer('Webshop') });
  K.setze(d, 'events', 'e-3', { ...b, name: 'Beispiel: Sonderturnier', spiel: 'One Piece', datum: K.plus(t, 40), bis: K.plus(t, 110), beginn: '', geld: '7', format: 'Constructed', anm: 'Nein', stand: 'Platzhalter', orte: K.orteFuer('Nein') });
  K.setze(d, 'events', 'e-4', { ...b, name: 'Beispiel: Herstellerturnier', spiel: 'One Piece', datum: sa(48), beginn: '', geld: '', format: 'Constructed', anm: 'Nein', stand: K.RESERVIERT, zusage: 'Hersteller X', orte: K.orteFuer('Nein') });
  for (const x of ['homepage', 'webshop']) K.hake(d, K.eventTermin({ id: 'e-1', ...d.events['e-1'] }), x, 'p-a');
  K.setze(d, 'events', 'e-1', { beginn: '12:00' }); K.melde(d, { key: 'E:e-1', wer: 'p-b', titel: 'Beispiel: Liga-Cup, ' + K.dKurz(sa(20)), was: [{ k: 'beginn', alt: '11:00', neu: '12:00' }], spiele: ['Pokémon'], datum: sa(20) });
}
// Beispiele für WhatsApp: rund um den heutigen Tag, an einem neuen Tag frisch gesetzt. Links und Bestände sind erfunden
async function waBeispiele(doc, p) {
  const t = K.heute(), nr = { 90001: 14, 90002: 3, 90003: 0, 90004: 22 }, link = (n, i) => `https://shop.hivegames.at/shop/beispiel-${n}-${i}`; S.wa.rest = nr;
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1080; c.height = 1350; g.fillStyle = '#23262b'; g.fillRect(0, 0, 1080, 1350); g.fillStyle = '#e8e6e1'; g.textAlign = 'center'; g.font = '700 100px sans-serif'; g.fillText('Summoner', 540, 580); g.fillText('Skirmish', 540, 700); g.font = '400 48px sans-serif'; g.fillText('Beispielbild', 540, 810);
  const bild = `${BILDER}/beispiel.png`; await p.writeBin(bild, await new Promise(r => c.toBlob(r, 'image/png')));
  if (doc.obj.einst?.probe?.tag === t && !doc.obj.einst.probe.deleted) return;
  const b = { einlass: '', preise: '', max: '', info: '', hp: '', bis: '', ticket: '', anm: 'Webshop', stand: 'Fixiert', orte: [] };
  doc.update(d => {
    for (const r of K.liste(d.wa)) if (r.id.startsWith('E:wa-')) K.loesche(d, 'wa', r.id);
    K.setze(d, 'events', 'wa-1', { ...b, name: 'Magic Prerelease', spiel: 'Magic: The Gathering', datum: K.plus(t, 1), beginn: '18:30', geld: '35', format: 'Sealed', ticket: link('prerelease', 90002) });
    K.setze(d, 'events', 'wa-2', { ...b, name: 'Riftbound Summoner Skirmish', spiel: 'Riftbound', datum: K.plus(t, 6), einlass: '12:00', beginn: '12:30', geld: '15', format: 'Constructed', ticket: link('skirmish', 90001), bild_post: { pfad: bild, w: 1080, h: 1350, zu: { name: 'Riftbound Summoner Skirmish', datum: K.plus(t, 6), beginn: '12:30', geld: '15' } } });
    K.setze(d, 'events', 'wa-3', { ...b, name: 'Pokémon Liga-Cup', spiel: 'Pokémon', datum: K.plus(t, 5), beginn: '11:00', geld: '15', format: 'Standard', ticket: link('liga-cup', 90003) });
    K.setze(d, 'events', 'wa-4', { ...b, name: 'Yu-Gi-Oh! Premiere Event', spiel: 'Yu-Gi-Oh!', datum: K.plus(t, 4), beginn: '13:30', geld: '25', format: 'Sealed', ticket: link('premiere', 90004) });
    W.merke(d, { key: 'E:wa-4', stufe: 'woche', t: W.finde(d, 'E:wa-4') }, 'p-a'); K.setze(d, 'wa', 'E:wa-4~woche', { t: Date.now() - 2 * 864e5 }); K.setze(d, 'events', 'wa-4', { beginn: '14:00' });
    K.setze(d, 'events', 'wa-5', { ...b, name: 'Commander Party', spiel: 'Magic: The Gathering', datum: K.plus(t, 16), beginn: '18:00', geld: '0', format: 'Commander', anm: 'Nein' });
    for (const [i, n] of [['sp-0', 'Pokémon Community'], ['sp-1', 'Yu-Gi-Oh! Community'], ['sp-2', 'Magic Community'], ['sp-4', 'Riftbound Community']]) if (d.spiele[i] && !d.spiele[i].wa) K.setze(d, 'spiele', i, { wa: n });
    K.setze(d, 'einst', 'probe', { tag: t });
  });
}
// Zugang der Vorbestellungen auf diesem Gerät (wird hier nur gelesen, verbinden und trennen geht nur in der App)
const appZugang = () => { try { return JSON.parse(LS.get('vb.cred') || 'null'); } catch { return null; } };
async function los() {
  const c = appZugang(); $('#zurueck').hidden = !c;
  if (LS.get('ep.cred')) { LS.del('ep.cred'); LS.del('ep.cache'); } // vb-v390 hatte noch eine eigene Verbindung
  if (c?.appKey) return oeffne(new DropboxProvider(c)); if (c?.kind === 'local' || LS.get(TEST)) return oeffne(new LocalProvider(), true); vStart();
}
if ('serviceWorker' in navigator && location.protocol === 'https:' && location.hostname.endsWith('github.io')) navigator.serviceWorker.register('sw.js').catch(() => { });
los();
