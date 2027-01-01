// GW-Woche (Tommy, 29.12.): Rechenkern ohne Oberfläche, damit er sich mit „node --test“ prüfen lässt.
// Vergleich der neuen GW-Liste mit der Vorwoche und Erkennung „Neue Auflage?“ (alte Schachtel noch lagernd).
export const GW_MAX_DAYS = 7;
const T = v => String(v ?? "").trim();
export const gwAge = (at, now = Date.now()) => at > 0 ? Math.floor((now - at) / 864e5) : null;
export const gwOld = (at, now = Date.now()) => !(at > 0) || now - at > GW_MAX_DAYS * 864e5;

// Zeilen der gelesenen Liste → schlanke Fassung für die Dropbox
export const gwSnap = rows => rows.map(r => ({ ss: T(r.ss), pc: T(r.pcode), n: T(r.name), ean: T(r.qty > 1 ? r.eanVE : r.ean), q: +r.qty || 1, m: T(r.mod), ek: r.pr?.EUD ?? null, vk: r.pr?.GMR ?? null }));
export const gwSame = (a, b) => !!a && !!b && a.length === b.length && JSON.stringify(a) === JSON.stringify(b);
const nk = s => T(s).toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
export const ssBase = s => T(s).toUpperCase().replace(/\s+(DE|EN)$/, "").replace(/\s+/g, "");

// Paare alte/neue Zeile. Verglichen wird nur, was auf beiden Seiten eindeutig ist; nur über den Namen gefunden = Vermutung.
export function gwPairs(old, neu) {
  const P = [], uo = new Set(old.keys()), un = new Set(neu.keys());
  const pass = [[r => r.ss && r.ean && r.ss + "|" + r.ean + "|" + r.pc], [r => r.ss && r.ean && r.ss + "|" + r.ean], [r => r.ss && r.pc && r.ss + "|" + r.pc], [r => r.ean], [r => r.pc], [r => r.ss], [r => nk(r.n), true]];
  for (const [key, guess] of pass) {
    const ix = (A, U) => { const M = new Map(); for (const i of U) { const k = key(A[i]); if (k) M.set(k, M.has(k) ? -1 : i); } return M; }, A = ix(old, uo), B = ix(neu, un);
    for (const [k, i] of A) { const j = B.get(k); if (i < 0 || j == null || j < 0) continue; P.push({ i, j, guess: !!guess }); uo.delete(i); un.delete(j); }
  }
  return { P, gone: [...uo], add: [...un] };
}

// modOn(modul) → zählt das Modul als „immer lagernd“?
export function gwDiff(old, neu, modOn) {
  const { P, gone, add } = gwPairs(old, neu), on = r => !!r.m && modOn(r.m), D = { modNeu: [], modWeg: [], num: [], neu: [], weg: [], pc: {} };
  for (const { i, j, guess } of P) { const a = old[i], b = neu[j], f = [];
    if (on(b) && !on(a)) D.modNeu.push({ r: b, j, von: a.m }); if (on(a) && !on(b)) D.modWeg.push({ r: b, j, von: a.m });
    if (a.ss !== b.ss) f.push(["SS-Code", a.ss, b.ss]); if (a.ean !== b.ean && !(a.q > 1 || b.q > 1)) f.push(["EAN", a.ean, b.ean]); /* Packungs-Barcode bei Farben: keine Meldung */ if (a.pc !== b.pc) f.push(["Artikelnummer", a.pc, b.pc]);
    if (f.length) { D.num.push({ r: b, j, f, guess }); if (a.pc !== b.pc) D.pc[j] = a.pc; } }
  for (const j of add) { D.neu.push({ r: neu[j], j }); if (on(neu[j])) D.modNeu.push({ r: neu[j], j, ganz: true }); }
  for (const i of gone) { D.weg.push({ r: old[i] }); if (on(old[i])) D.modWeg.push({ r: old[i], von: old[i].m, ganz: true }); }
  return D;
}

// Hat GW die Nummern eines vorhandenen Artikels geändert, während die alte Schachtel noch im Lager liegt? → nachfragen statt überschreiben.
// p = Vorschau aus etron (ch, oldEan, newEan, oldCode, newCode, stock), packEan = Barcode der Packung (Farben: Umstellung auf Einzel-EAN ist keine neue Auflage)
export function gwEdition(p, packEan, oldPc) {
  if (!p || !(p.stock > 0)) return null; const f = [], ch = p.ch || [];
  if (ch.includes("EAN") && T(p.oldEan) && T(p.oldEan) !== T(packEan)) f.push(["EAN", p.oldEan, p.newEan]);
  if (ch.includes("Lief.-Nr.") && T(p.oldCode) && ssBase(p.oldCode) !== ssBase(p.newCode)) f.push(["SS-Code", p.oldCode, p.newCode]);
  else if (ch.includes("Herstellercode") && T(p.oldHerst) && ssBase(p.oldHerst) !== ssBase(p.newHerst)) f.push(["SS-Code", p.oldHerst, p.newHerst]);
  if (oldPc) f.push(["Artikelnummer", oldPc[0], oldPc[1]]);
  return f.length ? f : null;
}

// Suchfeld bei „Neue Artikel“: SS-Code von vorne (mit oder ohne Bindestrich), EAN von vorne oder Wörter aus dem Namen
export function gwFind(q, r, name = r.name) { const t = T(q).toUpperCase(), code = ssBase(r.ss), flat = x => x.replace(/[^A-Z0-9]/g, ""); if (!t) return true;
  if (/^[\d\s-]+(\s(DE|EN))?$/.test(t)) { const k = t.replace(/\s+/g, " "), full = T(r.ss).toUpperCase(); if (k.includes("-") ? full.startsWith(k) || code.startsWith(k.replace(/ /g, "")) : flat(code).startsWith(flat(k))) return true; const d = k.replace(/\D/g, ""); return d.length > 5 && [r.ean, r.eanVE].some(e => T(e).startsWith(d)); }
  const low = (T(name) + " " + T(r.name) + " " + T(r.ss)).toLowerCase(); return t.toLowerCase().split(/\s+/).every(w => low.includes(w)); }

// Ausgeschlossene neue Artikel („Nicht aufnehmen“): kein etron-Artikel vorhanden, deshalb nach SS-Code bzw. EAN
export const gwSkipKey = r => T(r.ss).toUpperCase() || T(r.ean || r.eanVE);
export function gwSkipped(map, r) { const M = map || {}, k = gwSkipKey(r); if (M[k]) return k; const e = T(r.ean || r.eanVE); return e ? Object.keys(M).find(x => M[x].ean === e) || "" : ""; }

// Bestellmenge bei „Nicht mehr nachbestellen“: nur was Kunden bestellt haben und weder im Lager noch frisch unterwegs ist
export const gwStopNeed = e => Math.max(0, (e.cust || 0) - Math.max(0, e.stock || 0) - Math.max(0, (e.backAll || 0) - (e.back || 0)));
