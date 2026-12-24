// Stock-Analyse (Tommy, 24.12.): Rechenkern ohne Oberfläche, aus dem Python-Programm „cardmarket_analyse.py“ übernommen.
// Läuft auch im Worker (js/stockworker.js) und in Node (Vergleich mit dem alten Programm).
//
// Speicherform (Dropbox, Ordner stock-analyse/):
//  Stand   st = { v, snaps:[{n,d,t,s}], offers:[[pid,idSprache,zustand,flags]], langs, prods:{pid:[name,edition,idEdition,kürzel,nr,seltenheit,sealed,meta]}, cur:{o,q,p} }
//  Verlauf je Stand ein Block { n, prev, o, qb, qa, pb, pa }: nur Angebote, deren Menge oder Preis sich geändert hat (vorher/nachher).
//  Aus dem aktuellen Stand und den Blöcken lässt sich jeder frühere Stand zurückrechnen. Menge 0 = Angebot gibt es nicht. Preise in 1/10000 €.

export const P = 10000;
const FOIL = 1, SIGNED = 2, ALTERED = 4;
export const DEFAULTS = { bulk: 0.5, bulkMode: "getrennt", ziel: 4, proz: 50, minEur: 1, basis: "trend", aufschlag: "auto", ignore: {} };
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
// Sortieren nach mehreren Schlüsseln wie in Python (Liste von Werten je Eintrag)
export function sortBy(list, key) { const K = list.map((x, i) => [key(x), i, x]); K.sort((A, B) => { const a = A[0], b = B[0]; for (let i = 0; i < a.length; i++) { const c = cmp(a[i], b[i]); if (c) return c; } return A[1] - B[1]; }); return K.map(k => k[2]); }
const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);

export const baseName = n => String(n || "").replace(/\s*\((?:V\.\d+|Version \d+)\)\s*$/i, "").trim();
const SEALED_RULES = [["prerelease", "Prerelease Pack"], ["collector booster box", "Collector Booster Box"], ["collector booster display", "Collector Booster Box"], ["set booster box", "Set Booster Box"], ["set booster display", "Set Booster Box"],
  ["play booster box", "Play Booster Box"], ["play booster display", "Play Booster Box"], ["booster box", "Draft Booster Box"], ["booster display", "Draft Booster Box"], ["display", "Draft Booster Box"], ["commander deck", "Commander Deck"],
  ["bundle", "Bundle"], ["starter", "Starter Kit / Deck"], ["secret lair", "Secret Lair"], ["booster", "Booster Pack"], ["deck", "Deck (sonstige)"]];
export function sealedType(n) { const t = String(n || "").toLowerCase(); for (const [k, l] of SEALED_RULES) if (t.includes(k)) return l; return "Sonstige Sealed-Produkte"; }

// ---------- Stockfile (JSON) → verdichtet
export function parseStock(data) {
  const arts = Array.isArray(data) ? data : data && Array.isArray(data.article) ? data.article : data && data.article ? [data.article] : null;
  if (!arts) throw new Error("Das ist keine Cardmarket-Stock-Datei.");
  const map = new Map(), prods = {}, langs = {};
  for (const a of arts) {
    const p = a.product || {}, l = a.language || {}, pid = +a.idProduct; if (!pid) continue;
    const idl = +l.idLanguage || 0, cond = String(a.condition || ""), fl = (a.isFoil ? FOIL : 0) | (a.isSigned ? SIGNED : 0) | (a.isAltered ? ALTERED : 0);
    if (l.languageName) langs[idl] = String(l.languageName);
    const cnt = parseInt(a.count, 10) || 0, price = Math.round((parseFloat(a.price) || 0) * P), k = pid + "|" + idl + "|" + cond + "|" + fl, r = map.get(k);
    if (r) { const t = r.q + cnt; if (t) r.p = Math.round((r.p * r.q + price * cnt) / t); r.q = t; } else map.set(k, { off: [pid, idl, cond, fl], q: cnt, p: price });
    if (!prods[pid]) { const exp = p.expansion || p.expansionName || "", ide = p.idExpansion ?? null, sealed = !exp && !ide;
      prods[pid] = [String(p.enName || p.locName || "?"), String(exp), ide, String(p.abbreviation || ""), String(p.nr || ""), String(p.rarity || ""), sealed ? 1 : 0, +(p.idMetaproduct || p.idMetacard || p.idMeta || a.idMetaproduct || a.idMetacard) || 0]; }
  }
  fillExp(prods);
  const rows = [...map.values()].filter(r => r.q > 0); let t = 0, s = 0;
  for (const r of rows) { t += r.q; if (!prods[r.off[0]][6]) s += r.q; }
  return { rows, prods, langs, total: t, singles: s };
}
// Fehlende Editionsnamen: über die Edition-ID, dann über das Kürzel
function fillExp(prods) {
  const byId = {}, byAb = {}; for (const p of Object.values(prods)) if (p[1]) { if (p[2] != null) byId[p[2]] = p[1]; if (p[3]) byAb[p[3]] = p[1]; }
  for (const p of Object.values(prods)) if (!p[1]) p[1] = p[6] ? "Sealed-Produkte" : byId[p[2]] || byAb[p[3]] || (p[3] ? "Edition " + p[3] : p[2] != null ? "Edition #" + p[2] : "Unbekannte Edition");
}
export const median = v => { const a = [...v].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
// Kaputte Dateien (Tommy, 24.12.: oft nur ein paar KB statt 45 MB): keine Einzelkarten oder unter 20 % der üblichen Stückzahl
export function badReason(total, singles, ref) {
  if (!singles) return "keine Einzelkarten enthalten";
  if (ref && total < ref * 0.2) return `nur ${total.toLocaleString("de-AT")} Stück statt üblich ca. ${ref.toLocaleString("de-AT")}`;
  return "";
}

// ---------- Stand + Verlauf
export const emptyState = () => ({ v: 1, snaps: [], offers: [], langs: {}, prods: {}, cur: { o: [], q: [], p: [] } });
const offKey = o => o[0] + "|" + o[1] + "|" + o[2] + "|" + o[3];
// Neuen Stand anhängen. snap = {n,d}, f = parseStock(). Gibt { st, block } zurück, ändert st nicht.
export function addSnap(st, snap, f) {
  const offers = st.offers.slice(), idx = new Map(offers.map((o, i) => [offKey(o), i])), old = new Map(); st.cur.o.forEach((o, i) => old.set(o, i));
  const B = { n: snap.n, prev: st.snaps.length ? st.snaps[st.snaps.length - 1].n : "", o: [], qb: [], qa: [], pb: [], pa: [] }, cur = { o: [], q: [], p: [] };
  const first = !st.snaps.length;
  for (const r of f.rows) {
    const k = offKey(r.off); let i = idx.get(k); if (i === undefined) { i = offers.length; offers.push(r.off); idx.set(k, i); }
    cur.o.push(i); cur.q.push(r.q); cur.p.push(r.p); if (first) continue;
    const j = old.get(i); if (j === undefined) { B.o.push(i); B.qb.push(0); B.qa.push(r.q); B.pb.push(0); B.pa.push(r.p); continue; }
    old.delete(i); const q0 = st.cur.q[j], p0 = st.cur.p[j]; if (q0 !== r.q || p0 !== r.p) { B.o.push(i); B.qb.push(q0); B.qa.push(r.q); B.pb.push(p0); B.pa.push(r.p); }
  }
  if (!first) for (const [i, j] of old) { B.o.push(i); B.qb.push(st.cur.q[j]); B.qa.push(0); B.pb.push(st.cur.p[j]); B.pa.push(0); }
  return { st: { v: 1, snaps: [...st.snaps, { n: snap.n, d: snap.d, t: f.total, s: f.singles }], offers, langs: { ...st.langs, ...f.langs }, prods: { ...st.prods, ...f.prods }, cur }, block: B };
}
// Zeilen eines Standes platzsparend halten und erst beim Lesen ausschreiben (viele Stände mit je ~90.000 Angeboten)
const packed = (offers, O, Q, Z, more) => ({ ...more, get rows() { const L = Array(O.length); for (let i = 0; i < O.length; i++) L[i] = { off: offers[O[i]], q: Q[i], p: Z[i] }; return L; } });
// Alle Stände als vollständige Zeilenlisten (ältester zuerst), zum Zusammenführen mit einem importierten Verlauf
export function* walkForward(st, blocks) {
  if (!st.snaps.length) return; const by = new Map(blocks.map(b => [b.n, b])), m = new Map(); st.cur.o.forEach((o, i) => m.set(o, [st.cur.q[i], st.cur.p[i]]));
  for (let s = st.snaps.length - 1; s > 0; s--) back(m, by.get(st.snaps[s].n));
  for (let s = 0; s < st.snaps.length; s++) { if (s) fwd(m, by.get(st.snaps[s].n));
    const O = new Int32Array(m.size), Q = new Int32Array(m.size), Z = new Float64Array(m.size); let i = 0; for (const [o, [q, p]] of m) { O[i] = o; Q[i] = q; Z[i++] = p; }
    yield { snap: st.snaps[s], f: packed(st.offers, O, Q, Z, { prods: s ? {} : st.prods, langs: st.langs, total: st.snaps[s].t, singles: st.snaps[s].s }) }; }
}
const back = (m, b) => { if (!b) return; for (let i = 0; i < b.o.length; i++) b.qb[i] ? m.set(b.o[i], [b.qb[i], b.pb[i]]) : m.delete(b.o[i]); };
const fwd = (m, b) => { if (!b) return; for (let i = 0; i < b.o.length; i++) b.qa[i] ? m.set(b.o[i], [b.qa[i], b.pa[i]]) : m.delete(b.o[i]); };
// Zwei Quellen (App-Verlauf, altes verlauf.db) nach Datum zusammenführen. Gleicher Name oder gleiche Minute = derselbe Stand; kaputte Stände bleiben draußen.
export function mergeSnaps(lists) {
  const all = []; const seen = new Set();
  for (const L of lists) for (const x of L) { const k = x.snap.d.slice(0, 16); if (seen.has(x.snap.n) || seen.has(k)) continue; seen.add(x.snap.n); seen.add(k); all.push(x); }
  all.sort((a, b) => cmp(a.snap.d, b.snap.d) || cmp(a.snap.n, b.snap.n)); const ref = median(all.map(x => x.f.total));
  let st = emptyState(); const blocks = [], bad = [];
  for (const x of all) { const why = badReason(x.f.total, x.f.singles, ref); if (why) { bad.push({ n: x.snap.n, why }); continue; } const r = addSnap(st, x.snap, x.f); st = r.st; if (st.snaps.length > 1) blocks.push(r.block); }
  return { st, blocks, bad };
}

// ---------- SQLite lesen (verlauf.db des alten Programms): nur ganze Tabellen, nur lesend, ohne Fremdbibliothek
export function sqliteTables(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder();
  if (td.decode(u.subarray(0, 15)) !== "SQLite format 3") throw new Error("Das ist keine verlauf.db.");
  if (u[18] === 2) throw new Error("Die Datenbank ist gerade geöffnet. Bitte das alte Programm schließen und nochmal versuchen.");
  let ps = dv.getUint16(16); if (ps === 1) ps = 65536; const U = ps - u[20];
  let pos = 0; const vi = () => { let r = 0; for (let i = 0; i < 8; i++) { const b = u[pos++]; r = r * 128 + (b & 127); if (b < 128) return r; } return r * 256 + u[pos++]; };
  let rid = 0; const cell = off => { pos = off; const len = vi(); rid = vi(); const X = U - 35; if (len <= X) return u.subarray(pos, pos + len);
    const M = Math.floor((U - 12) * 32 / 255) - 23, K = M + (len - M) % (U - 4), loc = K <= X ? K : M, out = new Uint8Array(len); out.set(u.subarray(pos, pos + loc)); let n = loc, nx = dv.getUint32(pos + loc);
    while (nx && n < len) { const o = (nx - 1) * ps, c = Math.min(U - 4, len - n); out.set(u.subarray(o + 4, o + 4 + c), n); n += c; nx = dv.getUint32(o); } return out; };
  const rec = b => { let p = 0; const v = () => { let r = 0; for (let i = 0; i < 9; i++) { const x = b[p++]; r = r * 128 + (x & 127); if (x < 128) break; } return r; }; const hl = v(), T = []; while (p < hl) T.push(v());
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength); p = hl;
    return T.map(t => { if (t === 0) return null; if (t === 8) return 0; if (t === 9) return 1; if (t === 7) { const x = d.getFloat64(p); p += 8; return x; }
      if (t < 7) { const n = [0, 1, 2, 3, 4, 6, 8][t]; let x = b[p] > 127 ? b[p] - 256 : b[p]; for (let i = 1; i < n; i++) x = x * 256 + b[p + i]; p += n; return x; }
      const n = (t - (t % 2 ? 13 : 12)) / 2, s = b.subarray(p, p + n); p += n; return t % 2 ? td.decode(s) : s; }); };
  function* scan(root) { const stack = [root]; while (stack.length) { const pg = stack.pop(), base = (pg - 1) * ps, h = base + (pg === 1 ? 100 : 0), typ = u[h], n = dv.getUint16(h + 3);
      if (typ === 13) for (let i = 0; i < n; i++) { const r = rec(cell(base + dv.getUint16(h + 8 + i * 2))); r.id = rid; yield r; }
      else if (typ === 5) { stack.push(dv.getUint32(h + 8)); for (let i = n - 1; i >= 0; i--) stack.push(dv.getUint32(base + dv.getUint16(h + 12 + i * 2))); }
      else throw new Error("verlauf.db ist beschädigt (Seite " + pg + ")."); } }
  const T = {}; for (const r of scan(1)) if (r[0] === "table") T[r[1]] = r[3]; return { has: n => !!T[n], rows: n => scan(T[n]) };
}
// → Liste wie walkForward (für mergeSnaps)
export function readOldDb(buf) {
  const db = sqliteTables(buf); if (!db.has("snapshots") || !db.has("items") || !db.has("products")) throw new Error("Die Datei enthält keinen Verlauf der Stock-Analyse.");
  const prods = {}, langs = {}, S = new Map();
  for (const r of db.rows("snapshots")) S.set(r[0], { n: r[0], d: String(r[1]).slice(0, 19), t: 0, s: 0 });
  // Spalten: pid (Rowid), name, card, meta, exp, idexp, sealed, ptype, abbr, nr, rarity
  for (const r of db.rows("products")) prods[r[0] ?? r.id] = [r[1] || "?", r[4] || "", r[5] ?? null, r[8] || "", r[9] || "", r[10] || "", r[6] ? 1 : 0, +r[3] || 0];
  // items: snap, pid, idlang, lang, cond, foil, signed, altered, count, price
  const offers = [], idx = new Map(), num = () => ({ a: new Float64Array(1024), n: 0 }), push = (c, v) => { if (c.n === c.a.length) { const b = new Float64Array(c.n * 2); b.set(c.a); c.a = b; } c.a[c.n++] = v; };
  for (const r of db.rows("items")) { const s = S.get(r[0]); if (!s || !(r[8] > 0)) continue; if (r[3] && r[3] !== "?") langs[r[2] || 0] = r[3];
    const off = [r[1], r[2] || 0, r[4] || "", (r[5] ? FOIL : 0) | (r[6] ? SIGNED : 0) | (r[7] ? ALTERED : 0)], k = offKey(off); let i = idx.get(k); if (i === undefined) { i = offers.length; offers.push(off); idx.set(k, i); }
    if (!s.O) { s.O = num(); s.Q = num(); s.Z = num(); } push(s.O, i); push(s.Q, r[8]); push(s.Z, Math.round((r[9] || 0) * P)); s.t += r[8]; if (!prods[r[1]]?.[6]) s.s += r[8]; }
  const cut = c => c.a.slice(0, c.n); return [...S.values()].filter(s => s.O).map((s, i) => ({ snap: { n: s.n, d: s.d }, f: packed(offers, cut(s.O), cut(s.Q), cut(s.Z), { prods: i ? {} : prods, langs, total: s.t, singles: s.s }) }));
}

// ---------- Verkaufslisten („Sold Articles“, CSV)
export function parseCsv(text, delim) {
  const rows = []; let row = [], f = "", q = false; const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && !f) q = true; else if (c === delim) { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; } else f += c; }
  if (f || row.length) { row.push(f); rows.push(row); } return rows;
}
const col = (h, ...names) => { const low = h.map(x => x.trim().toLowerCase()); for (const n of names) { const i = low.indexOf(n); if (i >= 0) return i; } for (const n of names) { const i = low.findIndex(x => x.startsWith(n)); if (i >= 0) return i; } return -1; };
const cnum = v => { let s = String(v || "").trim().replace(/[€ ]/g, ""); if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""); const n = Number(s.replace(",", ".") || 0); return n; };
// Datum als Ortszeit-Text „JJJJ-MM-TTThh:mm:ss“ (keine Zeitzonen-Rechnerei)
const cdate = s => { let m = s.match(/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}:\d{2}))?/); if (m) return m[1] + "T" + (m[2] || "00:00:00"); m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}T00:00:00` : ""; };
export const salesRange = n => { const m = String(n).match(/(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/); return m ? [m[1], m[2]] : null; };
export function parseSalesFile(name, text) {
  const cnt = c => text.split(c).length, rows = parseCsv(text, cnt(";") >= cnt(",") ? ";" : ","); if (!rows.length) return { rows: [], err: `${name}: Datei ist leer.` };
  const h = rows[0], c = { ship: col(h, "shipment nr.", "shipment", "sendungsnr.", "sendung", "versand"), date: col(h, "date of purchase", "kaufdatum", "date", "datum"), name: col(h, "article", "artikel"), pid: col(h, "product id", "produkt-id", "produkt id", "idproduct"),
    exp: col(h, "expansion", "erweiterung", "edition"), cat: col(h, "category", "kategorie"), amount: col(h, "amount", "anzahl", "menge"), value: col(h, "article value", "artikelwert", "preis"), total: col(h, "total", "gesamt") };
  if (c.name < 0 || c.amount < 0 || (c.value < 0 && c.total < 0)) return { rows: [], err: `${name}: Spalten nicht erkannt, Datei übersprungen.` };
  const out = []; for (const r of rows.slice(1)) { if (r.length < h.length - 1 || !r.some(x => x)) continue; const g = k => c[k] >= 0 && c[k] < r.length ? r[c[k]].trim() : "";
    const amount = Math.trunc(cnum(g("amount"))), total = c.total >= 0 ? cnum(g("total")) : cnum(g("value")) * amount, date = cdate(g("date")); if (isNaN(amount) || isNaN(total) || !date) continue;
    out.push({ ship: g("ship"), date, pid: /^\d+$/.test(g("pid")) ? +g("pid") : null, name: g("name"), exp: g("exp"), cat: g("cat"), amount, total }); }
  return { rows: out, err: "" };
}
// files: [{name,rows}] – deckt eine Datei den Zeitraum einer anderen ganz ab, zählt nur die längere; doppelte Zeilen aus Überlappungen zählen einmal
export function mergeSales(files) {
  const notes = [], F = files.map(f => ({ ...f, r: salesRange(f.name) }));
  const use = F.filter(f => { if (f.r && F.some(g => g !== f && g.r && g.r[0] <= f.r[0] && g.r[1] >= f.r[1] && (g.r[0] !== f.r[0] || g.r[1] !== f.r[1]))) { notes.push(`${f.name} wird nicht gezählt, eine andere Datei deckt den Zeitraum schon ab.`); return false; } return true; });
  const seen = new Map(); for (const f of use) { const m = new Map(); for (const r of f.rows) { const k = [r.ship, r.date, r.pid, r.name, r.exp, r.cat, r.amount, r.total.toFixed(2)].join("\u0001"), e = m.get(k); if (e) e.n++; else m.set(k, { r, n: 1 }); }
    for (const [k, e] of m) { const s = seen.get(k); if (!s) seen.set(k, e); else if (e.n > s.n) s.n = e.n; } }
  const sales = []; for (const e of seen.values()) for (let i = 0; i < e.n; i++) sales.push(e.r); return { sales, notes };
}
// ---------- Verkäufe aus der Cardmarket-Schnittstelle (Bestellungen ohne Käuferdaten)
// orders: { Bestellnummer: [Datum, [[pid, Stück, Preis in 1/10000 €, Zustand, Sprache, Foil]…]] }, names: { pid: [Name, Kategorie, idEdition, Meta-ID] }
export function salesFromOrders(orders, names, st) {
  const out = [], exps = new Map(); for (const p of Object.values(st.prods)) if (p[2] != null) exps.set(p[2], p[1]);
  for (const [id, o] of Object.entries(orders)) { if (!o || !o[1]) continue; for (const [pid, n, p, cond, , foil] of o[1]) { const nm = names[pid], sp = st.prods[pid];
    out.push({ ship: id, date: o[0], pid, name: nm?.[0] || sp?.[0] || "Produkt " + pid, exp: sp?.[1] || exps.get(nm?.[2]) || "", cat: nm?.[1] || (sp ? (sp[6] ? "Magic Sealed" : "Magic Single") : ""), amount: n, total: n * p / P, cond, foil: !!foil, api: 1 }); } }
  return out;
}
// Zeiträume, die die alten Sales-Dateien vollständig abdecken: [von, bis) – der letzte Tag kann unvollständig sein
export const csvCover = files => files.filter(f => f.rows.length).map(f => { const r = salesRange(f.name), d = f.rows.map(x => x.date.slice(0, 10)).sort(); return r ? [r[0], r[1]] : [d[0], d[d.length - 1]]; });
// Alte Dateien zählen in ihrem Zeitraum, die Schnittstelle außerhalb; dieselbe Bestellnummer zählt nie doppelt. Der echte Zustand kommt immer aus der Bestellung.
export function joinSales(files, api) {
  const { sales, notes } = mergeSales(files), cover = csvCover(files), ids = new Set(sales.map(s => s.ship).filter(Boolean)), conds = new Map(), inCsv = d => cover.some(([a, b]) => d >= a && d < b);
  const cmpM = new Map(), cm = (d, k, v) => { const m = d.slice(0, 7); let e = cmpM.get(m); if (!e) cmpM.set(m, e = { csv: 0, api: 0, days: new Set() }); e[k] += v; };
  const from = api.reduce((m, s) => s.date < m ? s.date : m, "9999"); let both = 0; const add2 = [];
  for (const s of api) { const day = s.date.slice(0, 10), known = ids.has(s.ship); if (inCsv(day)) { cm(day, "api", s.total); if (known) both++; } if (known) { const k = s.ship + "|" + s.pid; if (!conds.has(k)) conds.set(k, new Set()); conds.get(k).add(s.cond); } else if (!inCsv(day)) add2.push(s); }
  const base = sales.map(s => { if (inCsv(s.date.slice(0, 10)) && s.date >= from) cm(s.date, "csv", s.total); const c = conds.get(s.ship + "|" + s.pid); return c && c.size === 1 ? { ...s, cond: [...c][0] } : s; });
  return { sales: [...base, ...add2], notes, overlap: [...cmpM].sort((a, b) => cmp(a[0], b[0])).map(([m, e]) => ({ m, csv: e.csv, api: e.api })), both };
}
// Bestellungen der Schnittstelle → Speicherform (nur Nummer, Datum, Artikel)
export const packOrder = o => { const d = String(o.dateBought || o.datePaid || "").replace(" ", "T").slice(0, 19); return o.idOrder && d.length === 19 ? [String(o.idOrder), [d, (o.article || []).filter(a => a.idProduct && a.count > 0).map(a => [a.idProduct, a.count, Math.round(a.price * P), a.condition, a.idLanguage, a.isFoil ? 1 : 0])]] : null; };
// Kategorien aus dem öffentlichen Katalog wie in den Sales-Dateien („Magic Single“)
export const catName = c => String(c || "").replace(/ Singles$/, " Single").replace(/^MtG Set/, "Magic Set").replace("Weiβ", "Weiss");
const GAMES = [["magic", "Magic"], ["yugioh", "Yu-Gi-Oh!"], ["yu-gi-oh", "Yu-Gi-Oh!"], ["pokémon", "Pokémon"], ["pokemon", "Pokémon"], ["flesh and blood", "Flesh and Blood"], ["one piece", "One Piece"], ["lorcana", "Lorcana"], ["disney lorcana", "Lorcana"], ["digimon", "Digimon"], ["star wars", "Star Wars Unlimited"], ["dragon ball", "Dragon Ball"], ["vanguard", "Vanguard"], ["weiss schwarz", "Weiß Schwarz"], ["final fantasy", "Final Fantasy"], ["riftbound", "Riftbound"], ["sorcery", "Sorcery"]];
export const OTHER = "Zubehör und Sonstiges", NEU = "Neu", GEBR = "Gebraucht", UNBEK = "nicht zuordenbar";
export function saleGame(cat) { const l = String(cat || "").trim().toLowerCase(); for (const [p, n] of GAMES) if (l.startsWith(p)) return n; return l.endsWith(" single") ? cat.trim().slice(0, -7) : OTHER; }
const isSingle = c => String(c || "").endsWith(" Single");
const condClass = c => { const x = String(c || "").trim().toUpperCase(); return /^(MT|M|NM|MINT|NEAR MINT|NEARMINT)$/.test(x) ? NEU : /^(EX|GD|LP|PL|PO|EXCELLENT|GOOD|LIGHT PLAYED|LIGHTLY PLAYED|PLAYED|POOR)$/.test(x) ? GEBR : null; };

// ---------- Auswertung
// A = Modell mit allem, was die Seiten brauchen. catalog: Map pid→Meta-ID (optional), prices: Map pid→Preiszeile (optional)
export function build(st, blocks, sales, set, catalog, prices, now = new Date()) {
  const S = { ...DEFAULTS, ...set }, by = new Map(blocks.map(b => [b.n, b])), n = st.snaps.length;
  // Meta-ID je Produkt: Katalog/Datei, sonst über den eindeutigen Kartennamen
  const prod = new Map(), nameMeta = new Map(); const cat = catalog || new Map();
  for (const [id, p] of Object.entries(st.prods)) { const pid = +id, meta = p[7] || cat.get(pid) || 0, card = baseName(p[0]); prod.set(pid, { pid, name: p[0], card, exp: p[1], idexp: p[2], abbr: p[3], nr: p[4], rarity: p[5] || (p[6] ? "Sealed" : "?"), sealed: !!p[6], meta, ptype: p[6] ? sealedType(p[0]) : "" });
    if (meta && !p[6]) { if (!nameMeta.has(card)) nameMeta.set(card, new Set()); nameMeta.get(card).add(meta); } }
  const metaOf = card => { const m = nameMeta.get(card); return m && m.size === 1 ? [...m][0] : 0; };
  for (const p of prod.values()) if (!p.meta && !p.sealed) p.meta = metaOf(p.card);
  const kOf = p => p.meta ? "m" + p.meta : "n" + p.card, names = new Map();
  const unk = pid => ({ pid, name: "?", card: "?", exp: "", abbr: "", nr: "", rarity: "?", sealed: false, meta: cat.get(pid) || 0, ptype: "" });
  const off = st.offers.map((o, i) => { const p = prod.get(o[0]) || unk(o[0]); return { i, p, k: p.sealed ? null : kOf(p), idl: o[1], cond: o[2] || (p.sealed ? "Sealed" : "?"), foil: !!(o[3] & FOIL), fl: o[3] }; });
  const bulkOf = (o, price) => S.bulkMode !== "aus" && !o.p.sealed && price <= Math.round(S.bulk * P);
  const hide = S.bulkMode === "ausblenden";
  const row = (i, q, price) => { const o = off[i], p = o.p; return { i, pid: p.pid, name: p.name, card: p.card, meta: p.meta, exp: p.exp, abbr: p.abbr, nr: p.nr, rarity: p.rarity, sealed: p.sealed, ptype: p.ptype, lang: st.langs[o.idl] || "?", cond: o.cond, foil: o.foil, price: price / P, count: q, bulk: bulkOf(o, price) }; };
  const M = new Map(); st.cur.o.forEach((o, i) => M.set(o, [st.cur.q[i], st.cur.p[i]]));
  const listOf = m => { const L = new Map(); for (const [o, [q, p]] of m) { const r = row(o, q, p); if (!(hide && r.bulk)) L.set(o, r); } return L; };
  const A = { S, st, n, snaps: st.snaps, latest: listOf(M), prev: null, sales, prices, now, ev: new Map(), stock: new Map(), before: new Map(), known: new Set(), changes: [], hist: [] };
  // aktueller Bestand je Karte + rückwärts durch den Verlauf
  for (const [o, [q]] of M) if (off[o].k) { add(A.stock, off[o].k, q); }
  for (const o of off) if (o.k && !names.has(o.k)) names.set(o.k, o.p.card);
  for (const [k, q] of A.stock) if (q > 0) A.known.add(k);
  const cards = new Map(); let val = 0, cnt = 0, uni = 0;
  const track = (o, q, p, sgn) => { if (!q) return; const b = bulkOf(off[o], p); if (hide && b) return; val += sgn * q * p; cnt += sgn * q; if (off[o].k && !b) { const c = (cards.get(off[o].k) || 0) + sgn; if (sgn > 0 && c === 1) uni++; if (sgn < 0 && c === 0) uni--; cards.set(off[o].k, c); } };
  for (const [o, [q, p]] of M) track(o, q, p, 1);
  // Verkäufe nach Position im Verlauf (für den Zustand)
  const singles = sales.map((s, i) => [s, i]).filter(([s]) => String(s.cat).toLowerCase().endsWith(" single") && s.pid != null), wantPid = new Set(singles.map(([s]) => s.pid)), pos = new Map();
  for (const [s, i] of singles) { let j = 0, hi = n; while (j < hi) { const m = (j + hi) >> 1; if (s.date < st.snaps[m].d) hi = m; else j = m + 1; } if (!pos.has(j)) pos.set(j, []); pos.get(j).push([s, i]); }
  const pidOff = new Map(); off.forEach(o => { if (wantPid.has(o.p.pid)) { if (!pidOff.has(o.p.pid)) pidOff.set(o.p.pid, []); pidOff.get(o.p.pid).push(o.i); } });
  const pool = pid => (pidOff.get(pid) || []).filter(o => M.has(o)).map(o => { const [q, p] = M.get(o); return { k: o, cond: off[o].cond, price: p / P, q }; });
  const pre = new Map(), nxt = new Map(), st0 = new Map(A.stock);
  for (let s = n - 1; s >= 0; s--) {
    A.hist[s] = { value: val / P, cards: cnt, unique: uni };
    if (s === n - 2) { A.prev = listOf(M); A.before = new Map(st0); }
    for (const [x, i] of pos.get(s + 1) || []) pre.set(i, pool(x.pid)); for (const [x, i] of pos.get(s) || []) nxt.set(i, pool(x.pid));
    if (!s) break; const b = by.get(st.snaps[s].n); if (!b) continue; const d = new Map();
    for (let j = 0; j < b.o.length; j++) { const o = b.o[j]; track(o, b.qa[j], b.pa[j], -1); track(o, b.qb[j], b.pb[j], 1); const x = off[o]; if (b.qa[j] !== b.qb[j] && x.k) { add(d, x.k, b.qa[j] - b.qb[j]); A.changes.push({ s, date: st.snaps[s].d, o: x, before: b.qb[j], after: b.qa[j] }); } }
    for (const [k, v] of d) { const a = st0.get(k) || 0, q = a - v; if (q > 0 && a <= 0) add(A.ev, k, 1); st0.set(k, q); if (q > 0) A.known.add(k); } back(M, b);
  }
  A.cond = sales.map((s, i) => !String(s.cat).toLowerCase().endsWith(" single") ? (n || s.api ? [NEU, "Sealed/Zubehör"] : null) : s.cond && condClass(s.cond) ? [condClass(s.cond), s.cond] : s.pid == null ? null : condOf(s, pre.get(i) || [], nxt.get(i) || []));
  A.names = names; A.off = off; A.prod = prod; A.metaOf = metaOf; A.cat = cat;
  A.items = [...A.latest.values()]; A.single = A.items.filter(r => !r.sealed && !r.bulk); A.bulkItems = A.items.filter(r => r.bulk); A.sealed = A.items.filter(r => r.sealed);
  A.SL = S.bulkMode === "getrennt" ? "Einzelkarten (ohne Bulk)" : "Einzelkarten"; return A;
}
function condOf(s, prev, nx) {
  const pool = prev.length ? prev : nx; if (!pool.length) return null;
  const uni = L => { const c = new Set(L.map(x => condClass(x.cond))); return c.size === 1 && !c.has(null) ? [[...c][0], L[0].cond] : null; };
  let r = uni(pool); if (r) return r; const unit = s.amount ? s.total / s.amount : 0, near = pool.filter(x => Math.abs(x.price - unit) <= Math.max(0.011, unit * 0.005)); r = near.length ? uni(near) : null;
  if (!r && prev.length) { const af = new Map(nx.map(x => [x.k, x.q])), down = prev.filter(x => (af.get(x.k) || 0) < x.q), dn = down.filter(x => near.includes(x)); r = (dn.length ? uni(dn) : null) || (down.length ? uni(down) : null); }
  return r;
}
export const mid = k => k[0] === "m" ? k.slice(1) : "";
export const label = r => r.sealed ? `${r.name} (Sealed, ${r.lang})` : `${r.name} (${[`${r.abbr} ${r.nr}`.trim(), r.lang, r.cond, r.foil ? "Foil" : ""].filter(Boolean).join(", ")})`;
export const cmUrl = pid => pid ? `https://www.cardmarket.com/de/Magic/Products?idProduct=${pid}` : "";

export function groups(A) {
  const G = { exp: new Map(), rarity: new Map(), cond: new Map(), lang: new Map(), foil: new Map(), kind: new Map(), stype: new Map() }, put = (g, k, r) => { const e = G[g].get(k) || [0, 0]; e[0] += r.count; e[1] += r.count * r.price; G[g].set(k, e); };
  for (const r of A.items) { put("lang", r.lang, r); put("kind", r.sealed ? "Sealed" : r.bulk ? "Bulk" : A.SL, r); if (r.sealed) put("stype", r.ptype, r); else if (!r.bulk) { put("exp", r.exp, r); put("rarity", r.rarity, r); put("cond", r.cond, r); put("foil", r.foil ? "Foil" : "Nicht-Foil", r); } }
  return G;
}
export function compare(A) {
  const R = { added: [], removed: [], down: [], up: [], price: [] }; if (!A.prev) return null;
  for (const [k, r] of A.latest) { const o = A.prev.get(k); if (!o) { R.added.push(r); continue; } if (r.count < o.count) R.down.push([r, o]); else if (r.count > o.count) R.up.push([r, o]); if (Math.abs(r.price - o.price) > 0.004) R.price.push([r, o]); }
  for (const [k, r] of A.prev) if (!A.latest.has(k)) R.removed.push(r); return R;
}
export function flows(c) { let sq = 0, sv = 0, nq = 0, nv = 0; for (const [n, o] of c.down) { sq += o.count - n.count; sv += (o.count - n.count) * o.price; } for (const r of c.removed) { sq += r.count; sv += r.count * r.price; }
  for (const r of c.added) { nq += r.count; nv += r.count * r.price; } for (const [n, o] of c.up) { nq += n.count - o.count; nv += (n.count - o.count) * n.price; } return { sq, sv, nq, nv }; }
export function byCard(list) { const M = new Map(); for (const r of list) { const k = r.meta ? "m" + r.meta : "n" + r.card; let c = M.get(k); if (!c) M.set(k, c = { k, name: r.card, meta: r.meta, count: 0, value: 0, exps: new Set(), min: r.price, max: r.price }); c.count += r.count; c.value += r.count * r.price; c.exps.add(r.exp); c.min = Math.min(c.min, r.price); c.max = Math.max(c.max, r.price); } return M; }

// Nachbestellen: Karten unter dem Zielbestand, wie oft schon ausverkauft
export function restock(A) {
  const z = A.S.ziel, L = [...A.known].map(k => ({ k, name: A.names.get(k) || "?", now: A.stock.get(k) || 0, before: A.before.get(k) || 0, ev: A.ev.get(k) || 0 })), under = sortBy(L.filter(x => x.now < z), x => [x.now > 0 ? 1 : 0, -x.ev, -(z - x.now), x.name]);
  return { all: L, under, soldOut: under.filter(x => !x.now), low: under.filter(x => x.now > 0), missing: under.reduce((s, x) => s + z - x.now, 0),
    newly: A.n >= 2 ? sortBy(under.filter(x => !x.now && x.before > 0), x => [-x.ev, -x.before, x.name]) : [], sunk: A.n >= 2 ? sortBy(L.filter(x => x.now < x.before), x => [-(x.before - x.now)]) : [], repeat: sortBy(L.filter(x => x.ev >= 2), x => [-x.ev, x.now, x.name]) };
}
// Bestandsänderungen je Karte und Monat (aus dem Verlauf)
export function monthly(A) {
  const months = [...new Set(A.snaps.slice(1).map(s => s.d.slice(0, 7)))].sort(), M = new Map();
  for (const c of A.changes) { let e = M.get(c.o.k); if (!e) M.set(c.o.k, e = { k: c.o.k, name: A.names.get(c.o.k) || c.o.p.card, out: new Map(), inc: new Map(), o: 0, i: 0 }); const d = c.after - c.before, m = c.date.slice(0, 7); if (d > 0) { add(e.inc, m, d); e.i += d; } else { add(e.out, m, -d); e.o -= d; } }
  const list = sortBy([...M.values()], e => [-e.out.size, -e.o, e.name]); return { months, list, out: list.filter(e => e.o) };
}

// ---------- Verkaufsstatistik
const prevMonth = (m, b) => { let y = +m.slice(0, 4), x = +m.slice(5) - b; while (x <= 0) { y--; x += 12; } return y + "-" + String(x).padStart(2, "0"); };
const localYm = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
const dayNo = s => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
const stamp = s => Date.parse(s + "Z");
const statGame = c => isSingle(c) ? c.slice(0, -7) : "Sealed und Zubehör";
export function stats(A) {
  let sales = A.sales; if (!sales.length) return null; let months = [...new Set(sales.map(s => s.date.slice(0, 7)))].sort(); const older = months.length > 12; if (older) { months = months.slice(-12); sales = sales.filter(s => s.date.slice(0, 7) >= months[0]); }
  const p2m = pid => A.cat.get(pid) || A.prod.get(pid)?.meta || 0, key = s => { if (!isSingle(s.cat) && s.cat) return "s" + s.name; const m = s.pid != null && p2m(s.pid); if (m) return "m" + m; const c = baseName(s.name), x = A.metaOf(c); return x ? "m" + x : "n" + c; };
  const cards = new Map(), mon = {}; for (const m of months) mon[m] = { rev: 0, qty: 0, ships: new Set() };
  let first = sales[0].date, last = first, qty = 0, rev = 0; const ships = new Set();
  for (const s of sales) { const k = s.k = key(s), m = s.date.slice(0, 7); let c = cards.get(k); if (!c) cards.set(k, c = { k, name: k[0] === "s" ? s.name : baseName(s.name), game: statGame(s.cat), qty: 0, rev: 0, ships: new Set(), months: new Map(), exps: new Set(), pids: new Map() });
    c.qty += s.amount; c.rev += s.total; c.ships.add(s.ship); add(c.months, m, s.amount); if (s.pid != null) add(c.pids, s.pid, s.amount); if (s.exp) c.exps.add(s.exp);
    mon[m].rev += s.total; mon[m].qty += s.amount; mon[m].ships.add(s.ship); ships.add(s.ship); qty += s.amount; rev += s.total; if (s.date < first) first = s.date; if (s.date > last) last = s.date; }
  for (const c of cards.values()) c.stock = c.k[0] === "s" ? null : A.known.has(c.k) ? A.stock.get(c.k) || 0 : null;
  const cur = months[months.length - 1], running = cur === localYm(A.now), dim = new Date(+cur.slice(0, 4), +cur.slice(5), 0).getDate(), ld = +last.slice(8, 10), proj = running && ld < dim ? mon[cur].rev / ld * dim : null, full = m => m === cur && proj != null ? proj : mon[m].rev;
  const rows = [...months].reverse().map(m => { const pm = prevMonth(m, 1), py = prevMonth(m, 12); return { m, ...mon[m], ships: mon[m].ships.size, proj: m === cur ? proj : null, vm: mon[pm] && full(pm) ? full(m) / full(pm) - 1 : null, vj: mon[py] && full(py) ? full(m) / full(py) - 1 : null }; });
  const list = [...cards.values()], magic = list.filter(c => c.k[0] !== "s" && c.game === "Magic"), sq = sortBy(magic, c => [-c.qty, -c.rev]), z = A.S.ziel;
  // Trends: letzte Tage gegen den gleich langen Zeitraum davor
  const span = Math.floor((stamp(last) - stamp(first)) / 864e5) + 1, win = Math.min(90, Math.floor(span / 2)); let trend = null;
  if (win >= 28) { const c1 = stamp(last) - win * 864e5, c0 = c1 - win * 864e5, R = new Map(), E = new Map(); for (const s of sales) { if (!isSingle(s.cat) || statGame(s.cat) !== "Magic") continue; const t = stamp(s.date); if (t > c1) add(R, s.k, s.amount); else if (t > c0) add(E, s.k, s.amount); }
    const x = k => ({ c: cards.get(k), r: (R.get(k) || 0) * 30 / win, e: (E.get(k) || 0) * 30 / win });
    trend = { win, up: sortBy([...R.keys()].filter(k => R.get(k) >= 3 && R.get(k) >= 1.5 * (E.get(k) || 0)), k => [-(R.get(k) - (E.get(k) || 0))]).map(x), down: sortBy([...E.keys()].filter(k => E.get(k) >= 3 && (R.get(k) || 0) <= 0.5 * E.get(k)), k => [-(E.get(k) - (R.get(k) || 0))]).map(x) }; }
  // Nachkaufliste: oft verkauft, wenig Bestand
  const days = Math.max(span, 1), rebuy = []; for (const c of magic) { if (c.qty < 3 || /^(Plains|Island|Swamp|Mountain|Forest)$/.test(c.name)) continue; const per = c.qty * 30.44 / days, s = c.stock || 0; if (s >= per && s >= z) continue; let top = null, tq = -1; for (const [p, q] of c.pids) if (q > tq) { tq = q; top = p; }
    rebuy.push({ c, per, stock: s, reach: per ? s / per * 30.44 : 999, buy: Math.max(1, Math.max(z, Math.ceil(per)) - s), pid: top, search: "https://www.cardmarket.com/de/Magic/Products/Search?searchString=" + encodeURIComponent(c.name) }); }
  const byG = new Map(), byE = new Map(), wd = Array(7).fill(0), wdays = Array.from({ length: 7 }, () => new Set()), BINS = [["bis 0,50 €", 0, 0.5], ["0,51 € bis 1 €", 0.5, 1], ["1 € bis 2 €", 1, 2], ["2 € bis 5 €", 2, 5], ["5 € bis 10 €", 5, 10], ["10 € bis 25 €", 10, 25], ["über 25 €", 25, 1e12]].map(b => ({ l: b[0], lo: b[1], hi: b[2], q: 0, v: 0 }));
  for (const s of sales) { add(byG, statGame(s.cat), s.total); if (isSingle(s.cat) && statGame(s.cat) === "Magic") { const e = byE.get(s.exp || "?") || [0, 0]; e[0] += s.amount; e[1] += s.total; byE.set(s.exp || "?", e); } const w = (dayNo(s.date) + 3) % 7; wd[w] += s.total; wdays[w].add(s.date.slice(0, 10)); if (s.amount) { const u = s.total / s.amount + 1e-9, b = BINS.find(b => b.lo < u && u <= b.hi + 1e-9); if (b) { b.q += s.amount; b.v += s.total; } } }
  const oth = new Map(); for (const c of list) if (c.k[0] !== "s" && c.game !== "Magic") { if (!oth.has(c.game)) oth.set(c.game, []); oth.get(c.game).push(c); }
  return { months, older, first, last, qty, rev, ships: ships.size, cur, running, proj, mon, full, rows, list, top: sq, topRev: sortBy(magic, c => [-c.rev, -c.qty]), hot: sortBy(magic.filter(c => c.qty >= 2 && (c.stock || 0) < z), c => [-c.qty, c.stock || 0]), trend, rebuy: sortBy(rebuy, x => [x.reach, -x.c.qty]),
    byGame: sortBy([...byG], x => [-x[1]]), bins: BINS, wd: wd.map((v, i) => v / (wdays[i].size || 1)), exps: sortBy([...byE], x => [-x[1][1]]), others: sortBy([...oth].map(([g, l]) => ({ g, l: sortBy(l, c => [-c.qty, -c.rev]), q: l.reduce((a, c) => a + c.qty, 0), v: l.reduce((a, c) => a + c.rev, 0) })), x => [-x.v]), sealed: sortBy(list.filter(c => c.k[0] === "s"), c => [-c.rev]) };
}
// Umsatz pro Monat nach Spiel und Neu/Gebraucht
export function revenue(A) {
  if (!A.sales.length) return null; const T = new Map(), months = [...new Set(A.sales.map(s => s.date.slice(0, 7)))].sort(), sum = new Map();
  A.sales.forEach((s, i) => { const g = saleGame(s.cat), m = s.date.slice(0, 7), c = A.cond[i] ? A.cond[i][0] : UNBEK, k = m + "|" + g; let e = T.get(k); if (!e) T.set(k, e = { v: { [NEU]: 0, [GEBR]: 0, [UNBEK]: 0 }, q: { [NEU]: 0, [GEBR]: 0, [UNBEK]: 0 } }); e.v[c] += s.total; e.q[c] += s.amount; add(sum, g, s.total); });
  const games = sortBy([...sum.keys()].sort(), g => [g === OTHER ? 1 : 0, -sum.get(g)]), get = (m, g, c, f = "v") => { let t = 0; for (const x of g ? [g] : games) { const e = T.get(m + "|" + x); if (e) t += c ? e[f][c] : e[f][NEU] + e[f][GEBR] + e[f][UNBEK]; } return t; };
  return { months, last: months.slice(-12), games, get, running: months[months.length - 1] === localYm(A.now) };
}

// ---------- Preisvergleich mit der Cardmarket-Preisliste
export function prices(A) {
  if (!A.prices || !A.prices.size) return null; const S = A.S, pr = r => { const g = A.prices.get(r.pid); if (!g) return null; const f = r.foil ? "-foil" : "", t = g["trend" + f]; if (!t) return null; const a = g["avg" + f] || null; return { r, trend: t, avg: a, low: g["low" + f] || null, dT: r.price / t - 1, dA: a ? r.price / a - 1 : null }; };
  const rows = A.single.map(pr).filter(Boolean), tb = S.basis !== "avg", base = x => tb ? x.trend : x.avg, use = rows.filter(x => base(x)); let auf = 0;
  if (S.aufschlag === "auto") { const d = sortBy(use.map(x => [x.r.price / base(x) - 1, x.r.count]), x => x), half = d.reduce((s, x) => s + x[1], 0) / 2; let a = 0; for (const [v, c] of d) { a += c; if (a >= half) { auf = v; break; } } } else auf = (+S.aufschlag || 0) / 100;
  let fac = 1 + auf; if (fac <= 0) { fac = 1; auf = 0; }
  const thr = S.proz / 100, ref = x => base(x) ? base(x) * fac : null, dev = x => ref(x) ? x.r.price / ref(x) - 1 : null, raw = x => { if (!x || dev(x) == null) return ""; return dev(x) >= thr && x.r.price - ref(x) >= S.minEur ? "hoch" : dev(x) <= -thr && ref(x) - x.r.price >= S.minEur ? "niedrig" : ""; };
  const ign = r => { const i = (S.ignore || {})[r.pid]; return i === "alle" || (i === "foil" && r.foil); }, flag = x => !x || ign(x.r) ? "" : raw(x), diff = x => (x.r.price - ref(x)) * x.r.count;
  const hi = sortBy(use.filter(x => flag(x) === "hoch"), x => [-diff(x)]), lo = sortBy(use.filter(x => flag(x) === "niedrig"), x => [diff(x)]), hidden = use.filter(x => raw(x) && ign(x.r)), val = L => L.reduce((s, x) => s + x.r.price * x.r.count, 0), aR = rows.filter(x => x.avg);
  const R = { rows, auf, thr, ref, dev, raw, flag, ign, base, diff, hi, lo, hidden, tb, wT: rows.length ? val(rows) / rows.reduce((s, x) => s + x.trend * x.r.count, 0) - 1 : null, wA: aR.length ? val(aR) / aR.reduce((s, x) => s + x.avg * x.r.count, 0) - 1 : null, matched: val(rows), all: A.single.reduce((s, r) => s + r.price * r.count, 0), corr: null, before: new Map() };
  if (A.prev) { const fixed = [], still = [], sold = [], neu = []; for (const [k, r] of A.prev) { if (r.sealed || r.bulk) continue; const x = pr(r); if (!x) continue; const f = flag(x); R.before.set(k, f); if (!f) continue; const n = A.latest.get(k); if (!n) { sold.push({ o: r, n: null, f, xo: x, xn: null }); continue; } const xn = pr(n); (flag(xn) ? still : fixed).push({ o: r, n, f, xo: x, xn }); }
    for (const x of [...hi, ...lo]) if (!R.before.get(x.r.i)) { const o = A.prev.get(x.r.i); neu.push({ o, n: x.r, f: "", xo: o ? pr(o) : null, xn: x }); }
    const sz = t => { const x = t.xo && dev(t.xo) != null ? t.xo : t.xn; return x && dev(x) != null ? Math.abs(diff(x)) : 0; }, o = L => sortBy(L, t => [-sz(t)]); R.corr = { fixed: o(fixed), still: o(still), sold: o(sold), neu: o(neu) }; }
  return R;
}
const ACC = ["sleeve", "deck box", "deckbox", "deck-box", "playmat", "play mat", "spielmatte", "binder", "album", "portfolio", "toploader", "top loader", "top-loader", "dice", "würfel", "life counter", "lebenspunkte", "card case", "kartenhülle", "kartenhüllen", "divider", "trenner", "pages", "folder", "protector", "storage box", "aufbewahrung", "card box", "spindown", "magnetic", "dragon shield", "ultra pro", "ultra-pro", "gamegenic", "ultimate guard", "kmc ", "bcw ", "legion supplies", "docsmagic", "arcane tinmen", "deck case", "zipfolio", "playmat tube"];
const SGW = ["magic", "pokémon", "pokemon", "yugioh", "yu-gi-oh", "flesh", "lorcana", "one piece", "dragon ball", "digimon", "star wars", "altered", "final fantasy", "riftbound", "sorcery", "weiss", "vanguard", "union arena", "gundam"];
export const isAccessory = (name, cat) => { const c = String(cat || "").trim().toLowerCase(); if (c) return !SGW.some(w => c.startsWith(w)); const n = ` ${String(name || "").toLowerCase()} `; return ACC.some(w => n.includes(w)); };
export function sealedPrices(A) {
  if (!A.prices || !A.prices.size) return null; const cats = new Map(); for (const s of A.sales) if (s.pid && s.cat) cats.set(s.pid, s.cat);
  const cc = new Map(); for (const r of A.items) if (!r.sealed && r.nr && A.prices.has(r.pid)) add(cc, A.prices.get(r.pid).idCategory, 1); let sc = null, m = 0; for (const [k, v] of cc) if (v > m) { m = v; sc = k; }
  const acc = [], sea = []; for (const r of A.items) { const g = A.prices.get(r.pid); if (!(r.sealed || (sc != null && !r.nr && g && g.idCategory != null && g.idCategory !== sc))) continue; (isAccessory(r.name, cats.get(r.pid)) ? acc : sea).push(r); }
  const rows = [], missing = []; for (const r of sea) { const g = A.prices.get(r.pid) || {}; let t = g.trend || null, basis = "Trend"; if (!t) { t = g.avg30 || g.avg || null; basis = "Ø-Preis"; } if (!t) { missing.push(r); continue; } const low = g.low || null; rows.push({ r, trend: t, basis, low, avg30: g.avg30 || null, art: cats.get(r.pid) || r.ptype || sealedType(r.name), d: r.price / t - 1, diff: r.price - t, dLow: low ? r.price / low - 1 : null }); }
  return { n: sea.length, acc: acc.length, rows, missing: sortBy(missing, r => [r.name]), hi: sortBy(rows.filter(x => x.d > 0.005), x => [-x.d]), lo: sortBy(rows.filter(x => x.d < -0.005), x => [x.d]), even: rows.filter(x => Math.abs(x.d) <= 0.005), val: rows.reduce((s, x) => s + x.r.price * x.r.count, 0), valT: rows.reduce((s, x) => s + x.trend * x.r.count, 0), cheap: rows.filter(x => x.low && x.r.price <= x.low + 0.005).length };
}

// ---------- Tabellen zum Herunterladen (gleiche Spalten wie im alten Programm)
const c2 = v => v == null || v === "" ? "" : v.toFixed(2).replace(".", ","), p1 = v => v == null ? "" : (v * 100).toFixed(1).replace(".", ","), jn = b => b ? "ja" : "nein", mm = m => m.slice(5) + "/" + m.slice(0, 4), dt = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} ${d.slice(11, 16)}`;
export const EXPORTS = {
  aenderungen: A => { const c = compare(A) || { added: [], removed: [], down: [], up: [], price: [] }, b = (a, r, qo, qn, po, pn) => [a, r.name, r.exp, r.nr, r.rarity, r.lang, r.cond, jn(r.foil), qo, qn, po, pn, jn(r.bulk)], two = (a, L) => L.map(([n, o]) => b(a, n, o.count, n.count, c2(o.price), c2(n.price)));
    return [["Art", "Karte", "Edition", "Nr", "Seltenheit", "Sprache", "Zustand", "Foil", "Menge alt", "Menge neu", "Preis alt", "Preis neu", "Bulk"], ...c.added.map(r => b("Neu", r, "", r.count, "", c2(r.price))), ...c.removed.map(r => b("Entfernt", r, r.count, "", c2(r.price), "")), ...two("Menge verringert", c.down), ...two("Menge erhoeht", c.up), ...two("Preis geaendert", c.price)]; },
  nachbestellen: A => [["Meta-ID", "Karte", "Status", "Bestand jetzt", "Ziel", "Fehlmenge", "Bestand letzter Stand", "Mal auf 0"], ...sortBy(restock(A).under, x => [mid(x.k) ? 0 : 1, +mid(x.k) || 0, x.name]).map(x => [mid(x.k), x.name, x.now ? "unter Ziel" : "ausverkauft", x.now, A.S.ziel, A.S.ziel - x.now, A.n >= 2 ? x.before : "", x.ev])],
  abgang_monate: A => { const M = monthly(A); return [["Meta-ID", "Karte", "Monate mit Abgang", "Abgang gesamt", ...M.months.map(mm), "Zugang gesamt", "Bestand jetzt"], ...M.list.map(e => [mid(e.k), e.name, e.out.size, e.o, ...M.months.map(m => e.out.get(m) || 0), e.i, A.stock.get(e.k) || 0])]; },
  bestandsaenderungen: A => [["Datum", "Meta-ID", "Karte", "idProduct", "Edition", "Sprache", "Zustand", "Foil", "Vorher", "Nachher", "Änderung", "Art"], ...sortBy(A.changes, c => [c.date, c.o.p.name]).reverse().map(c => [dt(c.date), mid(c.o.k), c.o.p.name, c.o.p.pid, c.o.p.exp, A.st.langs[c.o.idl] || "?", c.o.cond, jn(c.o.foil), c.before, c.after, (c.after > c.before ? "+" : "") + (c.after - c.before), c.after < c.before ? "Abgang" : "Zugang"])],
  verkaufsstatistik: (A, s = stats(A)) => [["Meta-ID", "Karte", "Spiel", "Stück", "Umsatz", "Bestellungen", "Ø Preis", ...s.months.map(mm), "Bestand jetzt", "Editionen"], ...sortBy(s.list, c => [-c.qty, -c.rev]).map(c => [mid(c.k), c.name, c.game, c.qty, c2(c.rev), c.ships.size, c.qty ? c2(c.rev / c.qty) : "", ...s.months.map(m => c.months.get(m) || 0), c.k[0] === "s" ? "" : c.stock || 0, [...c.exps].sort().join(", ")])],
  nachkaufliste: (A, s = stats(A)) => [["Meta-ID", "Karte", "Verkauft", "Ø pro Monat", "Bestand", "Reicht noch (Tage)", "Vorschlag", "Ø Verkaufspreis", "Artikel", "Alle Versionen"], ...s.rebuy.map(x => [mid(x.c.k), x.c.name, x.c.qty, x.per.toFixed(1).replace(".", ","), x.stock, Math.round(x.reach), x.buy, c2(x.c.rev / x.c.qty), cmUrl(x.pid), x.search])],
  umsatz_neu_gebraucht: (A, r = revenue(A)) => { const out = [["Monat", "Spiel", "Umsatz Neu (NM/Mint)", "Umsatz Gebraucht (EX bis Poor)", "Umsatz nicht zuordenbar", "Umsatz gesamt", "Stück Neu", "Stück Gebraucht", "Stück nicht zuordenbar"]]; for (const m of r.months) for (const g of [...r.games, ""]) { const v = [NEU, GEBR, UNBEK].map(c => r.get(m, g, c)), q = [NEU, GEBR, UNBEK].map(c => r.get(m, g, c, "q")); if (v.some(Boolean) || q.some(Boolean)) out.push([mm(m), g || "Alle Spiele", ...v.map(c2), c2(v[0] + v[1] + v[2]), ...q]); } return out; },
  umsatz_einzeln: A => [["Datum", "Sendung", "Artikel", "Product ID", "Edition", "Kategorie", "Spiel", "Stück", "Umsatz", "Zustand (aus Stockfile)", "Neu/Gebraucht"], ...sortBy(A.sales.map((s, i) => [s, A.cond[i]]), x => [x[0].date, x[0].ship]).map(([s, c]) => [dt(s.date), s.ship, s.name, s.pid || "", s.exp, s.cat, saleGame(s.cat), s.amount, c2(s.total), c ? c[1] : "", c ? c[0] : UNBEK])],
  preisabweichungen: (A, R = prices(A)) => [["idProduct", "Karte", "Edition", "Nr", "Sprache", "Zustand", "Foil", "Menge", "Dein Preis", "Trend", "Abw. Trend %", "Ø-Preis", "Abw. Ø %", "Low", "Zielpreis", "Abw. Zielpreis %", "Differenz zu Trend gesamt", "Differenz zu Ø gesamt", "Ausreißer", "Vorher", "Cardmarket-Link", "Verglichen mit"], ...sortBy(R.rows, x => [-Math.abs((x.r.price - x.trend) * x.r.count)]).map(x => { const r = x.r, f = R.flag(x) || (R.raw(x) && R.ign(r) ? "ausgeblendet" : "");
    return [r.pid, r.name, r.exp, r.nr, r.lang, r.cond, jn(r.foil), r.count, c2(r.price), c2(x.trend), p1(x.dT), c2(x.avg), p1(x.dA), c2(x.low), c2(R.ref(x)), p1(R.dev(x)), c2((r.price - x.trend) * r.count), x.avg ? c2((r.price - x.avg) * r.count) : "", f, !A.prev ? "" : R.before.has(r.i) ? R.before.get(r.i) || "im Rahmen" : A.prev.has(r.i) ? "" : "neu im Bestand", cmUrl(r.pid), r.foil ? "Foil-Trend" : "Trend"]; })],
  sealed_preise: (A, R = sealedPrices(A)) => [["idProduct", "Produkt", "Art", "Sprache", "Menge", "Dein Preis", "Trend", "Basis", "vs. Trend %", "Differenz pro Stück", "Ø 30 Tage", "Ab-Preis", "vs. Ab-Preis %", "Link"], ...[...R.hi, ...R.lo, ...R.even].map(x => [x.r.pid, x.r.name, x.art, x.r.lang, x.r.count, c2(x.r.price), c2(x.trend), x.basis, p1(x.d), c2(x.diff), c2(x.avg30), c2(x.low), p1(x.dLow), cmUrl(x.r.pid)]), ...R.missing.map(r => [r.pid, r.name, "", r.lang, r.count, c2(r.price), "", "kein Marktpreis", "", "", "", "", "", cmUrl(r.pid)])],
};
export const toCsv = rows => "\uFEFF" + rows.map(r => r.map(v => { let s = String(v ?? ""); if (/^[=@\t\r]|^[+-](?!\d)/.test(s)) s = "'" + s; return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(";")).join("\r\n") + "\r\n";

// ---------- Inventurliste je Set (Kartendaten von Scryfall)
const RAR = { mythic: 0, rare: 1, uncommon: 2, common: 3, special: 4, bonus: 5 }; export const RAR_NAME = { mythic: "Mythic", rare: "Rare", uncommon: "Uncommon", common: "Common", special: "Special", bonus: "Bonus" };
const COLG = ["Weiß", "Blau", "Schwarz", "Rot", "Grün", "Mehrfarbig", "Artefakte", "Farblos", "Länder"];
const colorGroup = c => { const t = c.type.split("//")[0], C = c.colors.filter(x => "WUBRG".includes(x)); if (t.includes("Land") && !t.includes("Artifact") && !c.colors.length) return 8; if (C.length > 1) return 5; if (C.length === 1) return "WUBRG".indexOf(C[0]); return t.includes("Artifact") ? 6 : t.includes("Land") ? 8 : 7; };
export const manaShort = m => String(m || "").split(" // ").map(p => { const s = [...p.matchAll(/\{([^}]+)\}/g)].map(x => x[1]); return s.filter(x => !/^\d+$/.test(x)).join("") + s.filter(x => /^\d+$/.test(x)).join(""); }).filter(Boolean).join(" // ");
export const scryCard = c => { const f = c.card_faces || [{}]; return { name: c.name || "?", nr: c.collector_number || "", mana: "mana_cost" in c ? c.mana_cost : f.map(x => x.mana_cost).filter(Boolean).join(" // "), rarity: c.rarity || "", colors: c.colors || f[0].colors || [], type: c.type_line || f[0].type_line || "", cmid: c.cardmarket_id || 0 }; };
export function inventory(A, set, cards) {
  const stock = new Map(), sold = new Map(), byName = new Map(), t = new Date(A.now); t.setDate(t.getDate() - 365); const since = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
  A.st.cur.o.forEach((o, i) => { const x = A.off[o], e = stock.get(x.p.pid) || [0, 0]; e[x.foil ? 1 : 0] += A.st.cur.q[i]; stock.set(x.p.pid, e); }); for (const p of A.prod.values()) byName.set(p.name.toLowerCase() + "|" + p.exp.toLowerCase(), p.pid); for (const s of A.sales) if (s.pid != null && s.date >= since) add(sold, s.pid, s.amount);
  const nk = c => { const m = c.nr.match(/^(\d+)(.*)/); return m ? [+m[1], m[2]] : [1e6, c.nr]; }, lt = (a, b) => { const x = nk(a), y = nk(b); return cmp(x[0], y[0]) || cmp(x[1], y[1]); }, main = new Map(), L = cards.map(c => { const pid = c.cmid || byName.get(c.name.toLowerCase() + "|" + set.name.toLowerCase()), g = pid && A.prices ? A.prices.get(pid) : null; return { ...c, pid, stock: pid ? stock.get(pid) || [0, 0] : null, sold: pid ? sold.get(pid) || 0 : null, trend: g?.trend ? [g.trend, false] : g?.["trend-foil"] ? [g["trend-foil"], true] : null, grp: colorGroup(c) }; });
  for (const c of L) { const m = main.get(c.name); if (!m || lt(c, m) < 0) main.set(c.name, c); }
  const old = (set.date || "9999") < "1998-06-15"; // vor Exodus kein farbiges Seltenheitssymbol → nach Farbe
  const out = sortBy(L, c => { const m = main.get(c.name); return old ? [m.grp, c.name.toLowerCase(), ...nk(c)] : [RAR[m.rarity] ?? 9, ...nk(m), c.name.toLowerCase(), ...nk(c)]; });
  for (const c of out) { const m = main.get(c.name); c.head = old ? COLG[m.grp] : RAR_NAME[m.rarity] || m.rarity || "?"; c.extra = old || c.rarity !== m.rarity ? RAR_NAME[c.rarity] || c.rarity : ""; } return { list: out, old, since };
}
