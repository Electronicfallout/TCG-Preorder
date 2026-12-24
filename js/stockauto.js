// Stock-Analyse (Tommy, 24.12.): Daten in der Dropbox (Ordner stock-analyse/) und automatisches Laden über die Cardmarket-Schnittstelle.
// - Bestandsliste: einmal am Tag Export anfordern (einziger POST, ändert keine Artikel), abholen, prüfen, verdichtet speichern.
//   Cardmarket liefert öfters nur ein paar KB statt 45 MB (Tommy): solche Dateien werden nie verwendet, frühestens nach 65 Minuten neuer Versuch.
// - Verkäufe: einmal am Tag die Bestellungen (bezahlt, versendet, angekommen). Käuferdaten entfernt schon die Erweiterung.
// - Läuft nur, solange die App auf irgendeinem PC mit Erweiterung offen ist. Eine Sperre in auto.json verhindert doppeltes Laden.
import { cmApi, verLess } from './cardmarket.js';
import { emptyState, addSnap, badReason, median, packOrder } from './stockcore.js';

export const DIR = "stock-analyse", EXT_STOCK = "1.64";
const F = { stand: DIR + "/stand.json.gz", csv: DIR + "/sales-dateien.json.gz", names: DIR + "/namen.json.gz", auto: DIR + "/auto.json", set: DIR + "/einstellungen.json" };
const MIN = 60e3, H = 60 * MIN, sleep = ms => new Promise(r => setTimeout(r, ms));
const day = (d = new Date()) => d.toLocaleDateString("sv-SE"), localIso = (d = new Date()) => day(d) + "T" + d.toLocaleTimeString("sv-SE");
const minus = (iso, days) => { const d = new Date(iso.slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() - days); return day(d); };
const rnd = () => Math.random().toString(36).slice(2, 8), isConflict = e => e && e.name === "ConflictError" || /conflict/i.test(String(e && e.message));

// ---------- Worker
let W = null, wid = 0; const WP = new Map();
export function work(op, arg) {
  if (!W) { W = new Worker(new URL("./stockworker.js", import.meta.url), { type: "module" }); W.onmessage = e => { const p = WP.get(e.data.id); if (!p) return; WP.delete(e.data.id); e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.ok); };
    W.onerror = () => { for (const p of WP.values()) p[1](new Error("Die Datei konnte nicht verarbeitet werden.")); WP.clear(); W = null; }; }
  return new Promise((ok, no) => { const id = ++wid; WP.set(id, [ok, no]); W.postMessage({ id, op, arg }); });
}

// ---------- Dropbox
export const canStore = X => { const p = X.provider(); return !!p && p.kind === "dropbox"; };
const rd = (X, f, gz) => X.provider().read(f, gz), wr = (X, f, d, rev, gz) => X.provider().write(f, d, rev, gz);
// Lesen, ändern, schreiben; bei gleichzeitigem Schreiben (anderer PC) neu versuchen. fn gibt undefined zurück = nichts schreiben.
async function upd(X, f, fn, gz) {
  for (let a = 0; ; a++) { const r = await rd(X, f, gz), d = fn(r ? r.data : null); if (d === undefined) return r ? r.data : null;
    try { await wr(X, f, d, r ? r.rev : null, gz); return d; } catch (e) { if (!isConflict(e) || a >= 4) throw e; await sleep(300 + Math.random() * 700); } }
}
const monthFile = (gen, m) => `${DIR}/verlauf-${gen}-${m}.json.gz`, orderFile = m => `${DIR}/bestellungen-${m}.json.gz`;
export async function loadStand(X) { const r = await rd(X, F.stand, true); return r ? { gen: r.data.gen, st: r.data.st, rev: r.rev } : { gen: rnd(), st: emptyState(), rev: null }; }
export async function loadBlocks(X, S) {
  const ms = [...new Set(S.st.snaps.slice(1).map(s => s.d.slice(0, 7)))], L = await Promise.all(ms.map(m => rd(X, monthFile(S.gen, m), true))), ok = new Set(S.st.snaps.map(s => s.n)), miss = ms.filter((m, i) => !L[i]);
  if (miss.length) throw new Error("Verlauf unvollständig, es fehlt: " + miss.join(", ")); return L.flatMap(r => r.data.blocks).filter(b => ok.has(b.n));
}
export async function loadOrders(X, names) {
  const files = (names || await X.provider().list(DIR)).filter(n => /^bestellungen-\d{4}-\d{2}\.json\.gz$/.test(n)), L = await Promise.all(files.map(n => rd(X, DIR + "/" + n, true))); return Object.assign({}, ...L.map(r => r ? r.data.o : {}));
}
export const loadSmall = async X => { const [csv, names, set, auto] = await Promise.all([rd(X, F.csv, true), rd(X, F.names, true), rd(X, F.set), rd(X, F.auto)]); return { csv: csv?.data.files || [], names: names?.data.p || {}, namesTry: names?.data.t || {}, set: set?.data || {}, auto: auto?.data || {} }; };
export const saveSet = (X, fn) => upd(X, F.set, d => fn(d || {}));
export const saveAuto = (X, fn) => upd(X, F.auto, d => fn(d || {}));
export const saveCsv = (X, files) => upd(X, F.csv, d => { const by = new Map((d?.files || []).map(f => [f.name, f])); for (const f of files) by.set(f.name, f); return { files: [...by.values()] }; }, true);
export const dropCsv = (X, name) => upd(X, F.csv, d => ({ files: (d?.files || []).filter(f => f.name !== name) }), true);

// Neuen Stand sichern: zuerst der Verlauf des Monats, dann der Stand (mit Versionsprüfung). Bricht es dazwischen ab, gilt weiter der alte Stand;
// ein übrig gebliebener Verlaufsblock wird nie gelesen, weil sein Name in keinem Stand vorkommt.
async function appendSnap(X, f, d) {
  for (let a = 0; ; a++) { const S = await loadStand(X), n = "api-" + d + "-" + rnd(), last = S.st.snaps[S.st.snaps.length - 1]; if (last && last.d >= d) throw new Error("Es gibt schon einen neueren Stand.");
    const r = addSnap(S.st, { n, d }, f); if (S.st.snaps.length) await upd(X, monthFile(S.gen, d.slice(0, 7)), x => ({ blocks: [...(x?.blocks || []), r.block] }), true);
    try { await wr(X, F.stand, { gen: S.gen, st: r.st }, S.rev, true); return r.st; } catch (e) { if (!isConflict(e) || a >= 3) throw e; } }
}
// Alten Verlauf übernehmen: neue Dateien unter neuem Namen, dann der Stand, dann die alten Dateien weg
export async function importHistory(X, { dbs, files }) {
  const S = await loadStand(X), blocks = await loadBlocks(X, S), r = await work("merge", { st: S.st, blocks, dbs, files }); if (!r.st.snaps.length) throw new Error("Kein brauchbarer Stand gefunden." + (r.bad[0] ? ` ${r.bad[0].n}: ${r.bad[0].why}` : ""));
  const gen = rnd(), by = new Map(), dOf = new Map(r.st.snaps.map(s => [s.n, s.d.slice(0, 7)])); for (const b of r.blocks) { const m = dOf.get(b.n); if (!by.has(m)) by.set(m, []); by.get(m).push(b); }
  for (const [m, bl] of by) await wr(X, monthFile(gen, m), { blocks: bl }, null, true);
  try { await wr(X, F.stand, { gen, st: r.st }, S.rev, true); } catch (e) { // Antwort verloren gegangen? Nur wegräumen, wenn sicher ist, dass der neue Stand nicht gespeichert wurde
    const cur = isConflict(e) ? null : await loadStand(X).catch(() => ({ gen: "?" })); if (cur?.gen === "?") throw e;
    if (!cur || cur.gen !== gen) { for (const m of by.keys()) await X.provider().remove(monthFile(gen, m)).catch(() => {}); throw isConflict(e) ? new Error("Gerade wurde auf einem anderen PC ein neuer Stand gespeichert. Bitte nochmal versuchen.") : e; } }
  for (const n of await X.provider().list(DIR)) if (n.startsWith(`verlauf-${S.gen}-`)) await X.provider().remove(DIR + "/" + n).catch(() => {});
  return { n: r.st.snaps.length, added: r.st.snaps.length - S.st.snaps.length, bad: r.bad, first: r.st.snaps[0].d, last: r.st.snaps[r.st.snaps.length - 1].d };
}

// ---------- Dateien über die Erweiterung
export async function extFile(X, msg) { const r = await X.extSend({ type: "cm_file", ...msg }); if (r.error) throw new Error(/nicht erlaubt/i.test(r.error) ? `Die Chrome-Erweiterung ist zu alt (bitte Version ${EXT_STOCK} einspielen).` : r.error); return r; }
export const extReady = X => { const v = X.extVer(); return !!v && v !== "true" && !verLess(v, EXT_STOCK); };
// Preisliste: je PC einmal am Tag, zwischengespeichert im Browser
const idb = (mode, fn) => new Promise((ok, no) => { const o = indexedDB.open("vb-stock", 1); o.onupgradeneeded = () => o.result.createObjectStore("f"); o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction("f", mode), q = fn(t.objectStore("f")); t.oncomplete = () => { ok(q.result); o.result.close(); }; t.onerror = () => { no(t.error); o.result.close(); }; }; });
export async function loadPrices(X) {
  let c = null; try { c = await idb("readonly", s => s.get("preise")); } catch (e) {}
  let err = ""; if ((!c || c.day !== day()) && extReady(X)) { try { const p = await work("prices", { b64: (await extFile(X, { what: "preise" })).b64 }); if (p.rows.length) { c = { day: day(), ...p }; try { await idb("readwrite", s => s.put(c, "preise")); } catch (e) {} } } catch (e) { err = "Preisliste nicht ladbar: " + (e.message || e); } }
  if (!c) return { err, at: "", map: null };
  const map = new Map(); for (const r of c.rows) map.set(r[0], { avg: r[1], low: r[2], trend: r[3], avg30: r[4], "avg-foil": r[5], "low-foil": r[6], "trend-foil": r[7], idCategory: r[8] || null });
  return { err, at: c.at, map };
}
// Namen, Kategorie und Meta-ID unbekannter Produkte aus den öffentlichen Katalogen. Erst Magic und Zubehör, dann die anderen Spiele.
const CATS = [["singles", 1], ["nonsingles", 1], ["zubehoer", 1], ...[3, 6, 18, 19, 22, 16, 21, 17, 13, 8, 24, 25, 9, 10, 7, 20, 23, 15, 12, 5, 2].flatMap(g => [["nonsingles", g], ["singles", g]])];
export async function fillNames(X, pids, S, onProg) {
  const now = Date.now(); let want = [...new Set(pids)].filter(p => !S.names[p] && !(now - (S.namesTry[p] || 0) < 7 * 24 * H)); if (!want.length || !extReady(X)) return false; const got = {}, n0 = want.length;
  // Produkte aus dem Stockfile sind Magic und haben schon einen Namen: dafür nicht alle anderen Kataloge laden
  for (const [what, game] of CATS) { if (!want.length || (game !== 1 && want.every(p => S.magic(p)))) break; onProg?.(`Produktnamen: ${n0 - want.length} von ${n0}`); try { Object.assign(got, await work("names", { b64: (await extFile(X, { what, game })).b64, want })); } catch (e) { X.dlog("WARN", `Stock-Analyse: Katalog ${what} ${game}: ${e.message || e}`); if (what === "singles" && game === 1) return false; } want = want.filter(p => !got[p]); }
  const d = await upd(X, F.names, d => { const t = { ...(d?.t || {}) }; for (const p of want) t[p] = now; return { p: { ...(d?.p || {}), ...got }, t }; }, true); S.names = d.p; S.namesTry = d.t; return Object.keys(got).length > 0;
}

// ---------- Automatik
export const AU = { busy: "", next: 0, err: "" }; const ME = rnd();
const claim = async (X, ms) => { let got = false; const a = await saveAuto(X, d => { got = false; if (d.lock && d.lock.by !== ME && d.lock.until > Date.now()) return undefined; got = true; return { ...d, lock: { by: ME, until: Date.now() + ms } }; }); return got ? a : null; };
const part = (X, k, v) => saveAuto(X, d => ({ ...d, lock: d.lock && d.lock.by === ME ? { by: ME, until: Date.now() + 15 * MIN } : d.lock, [k]: { ...(d[k] || {}), ...v } }));

async function runStock(X, s, prog) {
  const say = v => part(X, "stock", v), now = Date.now();
  const list = async () => ((await cmApi(X, "exports/stock")).data?.stockExports || []);
  const fail = async err => { X.dlog("WARN", "Stock-Analyse: " + err); await say({ err, errAt: localIso(), fails: (s.fails || 0) + 1, req: null, next: Math.max(Date.now() + 5 * MIN, (s.reqAt || 0) + 65 * MIN) }); };
  let req = s.req || null;
  if (req && now - (s.reqAt || 0) > 6 * H) return fail("Cardmarket hat die Bestandsliste nach 6 Stunden nicht fertiggestellt");
  if (!req) {
    if (now - (s.reqAt || 0) < 65 * MIN) return say({ next: s.reqAt + 65 * MIN }); // Cardmarket: ein Export pro Stunde
    prog("Bestandsliste wird bei Cardmarket angefordert …"); const key = e => e.idRequest + "|" + (e.startedAt || ""), before = new Set((await list()).map(key)); s.reqAt = Date.now(); await say({ reqAt: s.reqAt, req: null });
    const r = await cmApi(X, "exports/stock", { idGame: 1 }, { method: "POST" }); let L = r.data?.stockExports || []; if (!L.length) { await sleep(2000); L = await list(); }
    const mine = L.filter(e => !before.has(key(e))).pop(); if (!mine) return fail("Cardmarket hat die Anforderung nicht bestätigt"); req = mine.idRequest; await say({ req });
  }
  for (let i = 0; i < 12; i++) { // bis etwa 5 Minuten warten, sonst beim nächsten Durchgang weiter
    const e = (await list()).find(x => x.idRequest === req); if (!e) return fail("Der angeforderte Export ist bei Cardmarket nicht mehr da");
    if (/fail|error/i.test(e.status)) return fail("Cardmarket konnte die Bestandsliste nicht erstellen");
    if (/finish|done|complete/i.test(e.status) && e.file) {
      prog("Bestandsliste wird heruntergeladen …"); let r; try { r = await work("stock", { b64: (await extFile(X, { what: "stock", id: req })).b64 }); } catch (x) { return fail("Bestandsliste nicht ladbar: " + (x.message || x)); }
      const mb = r.size < 1e6 ? Math.ceil(r.size / 1e3) + " KB" : (r.size / 1e6).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " MB";
      const S = await loadStand(X), ref = median(S.st.snaps.slice(-10).map(x => x.t)), why = r.err || badReason(r.f.total, r.f.singles, ref) || (!ref && r.size < 2e6 ? "viel zu klein" : "");
      if (why) return fail(`Bestandsliste unbrauchbar (${mb}): ${why}`);
      prog("Bestandsliste wird gespeichert …"); await appendSnap(X, r.f, localIso(new Date(s.reqAt || Date.now()))); X.dlog("INFO", `Stock-Analyse: Bestandsliste ${mb}, ${r.f.total} Stück gespeichert`);
      return say({ day: day(), at: localIso(), size: r.size, total: r.f.total, err: "", fails: 0, req: null, next: 0 });
    }
    prog("Cardmarket erstellt die Bestandsliste …"); if (i % 6 === 5) await say({}); await sleep(25e3);
  }
  return say({ next: Date.now() + 3 * MIN });
}

// Bestandsliste ALLER Spiele für „Nicht verknüpft“ (js/cmunl.js). Cardmarket erlaubt eine Anforderung pro Stunde, gemeinsam mit der Stock-Analyse:
// gleiche Sperre und gleicher Zeitstempel in auto.json. Innerhalb der Stunde wird die schon angeforderte Liste weiterverwendet.
export async function fullExport(X, prog) {
  if (AU.busy) throw new Error("Die Stock-Analyse lädt gerade. Bitte in ein paar Minuten nochmal versuchen.");
  AU.busy = "Bestandsliste aller Spiele …"; let mine = false;
  try {
    const a = await claim(X, 15 * MIN); if (!a) throw new Error("Auf einem anderen PC lädt gerade die Stock-Analyse. Bitte in ein paar Minuten nochmal versuchen."); mine = true;
    const list = async () => ((await cmApi(X, "exports/stock")).data?.stockExports || []), key = e => e.idRequest + "|" + (e.startedAt || ""), s = a.stock || {}, f = a.full || {}, now = Date.now();
    let req = f.req && now - f.reqAt < 65 * MIN ? f.req : null, at = f.reqAt;
    if (!req) {
      const last = Math.max(s.reqAt || 0, f.reqAt || 0); if (now - last < 65 * MIN) throw new Error(`Cardmarket erstellt nur eine Bestandsliste pro Stunde. Wieder möglich ab ${new Date(last + 65 * MIN).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })} Uhr.`);
      prog("Bestandsliste wird bei Cardmarket angefordert …"); const before = new Set((await list()).map(key)); at = Date.now(); await part(X, "full", { reqAt: at, req: null }); if (!s.req) await part(X, "stock", { reqAt: at });
      const r = await cmApi(X, "exports/stock", null, { method: "POST" }); let L = r.data?.stockExports || []; if (!L.length) { await sleep(2000); L = await list(); }
      const e = L.filter(x => !before.has(key(x))).pop(); if (!e) throw new Error("Cardmarket hat die Anforderung nicht bestätigt."); req = e.idRequest; await part(X, "full", { req });
    }
    for (let i = 0; i < 24; i++) { // bis etwa 10 Minuten
      const e = (await list()).find(x => x.idRequest === req); if (!e) throw new Error("Der angeforderte Export ist bei Cardmarket nicht mehr da.");
      if (/fail|error/i.test(e.status)) { await part(X, "full", { req: null }); throw new Error("Cardmarket konnte die Bestandsliste nicht erstellen."); }
      if (/finish|done|complete/i.test(e.status) && e.file) { prog("Bestandsliste wird heruntergeladen …"); return { b64: (await extFile(X, { what: "stock", id: req })).b64, at, ref: s.total || 0, bad: () => part(X, "full", { req: null }) }; }
      prog(`Cardmarket erstellt die Bestandsliste … (seit ${Math.max(1, Math.round((Date.now() - at) / MIN))} Min.)`); if (i % 6 === 5) await part(X, "full", {}); await sleep(25e3);
    }
    throw new Error("Cardmarket ist mit der Bestandsliste noch nicht fertig. Bitte in ein paar Minuten nochmal auf „Liste erstellen“ drücken, es geht dann mit derselben Anforderung weiter.");
  } finally { AU.busy = ""; if (mine) await saveAuto(X, d => d.lock && d.lock.by === ME ? { ...d, lock: null } : undefined).catch(() => {}); }
}

// Bestellungen eines Status seitenweise. Reihenfolge und Gesamtzahl sind bei Cardmarket nicht dokumentiert: beide Enden ansehen, beim neueren
// beginnen und erst nach drei Seiten mit nur alten Bestellungen aufhören. Die Gesamtzahl (content-range) ist nur ein Hinweis.
const STATES = [[2, "bezahlt"], [4, "versendet"], [8, "angekommen"], [128, "storniert"], [32, "verloren"]], PAGE = 100;
async function runSales(X, s, prog) {
  const say = v => part(X, "sales", v), fresh = !s.resume; let since = s.resume?.since;
  if (!since) { if (s.last) since = minus(s.last, 45); else { const c = (await rd(X, F.csv, true))?.data.files || []; let end = ""; for (const f of c) for (const r of f.rows) if (r.date > end) end = r.date; const y = minus(day(), 365); since = end && minus(end, 45) > y ? minus(end, 45) : y; } }
  let buf = {}, n = s.resume?.n || 0; const gone = new Set(), seen = new Set();
  const months = async fn => { for (const f of (await X.provider().list(DIR)).filter(x => /^bestellungen-/.test(x) && x.slice(13, 20) >= since.slice(0, 7))) await upd(X, DIR + "/" + f, d => { const o = { ...(d?.o || {}) }, k = Object.keys(o).filter(id => fn(id, o[id])); for (const id of k) delete o[id]; return k.length ? { o } : undefined; }, true); };
  const flush = async (state, pos) => { const by = new Map(); for (const [id, o] of Object.entries(buf)) { const m = o[0].slice(0, 7); if (!by.has(m)) by.set(m, {}); by.get(m)[id] = o; }
    for (const [m, o] of by) await upd(X, orderFile(m), d => { const cur = d?.o || {}; if (Object.entries(o).every(([k, v]) => JSON.stringify(cur[k]) === JSON.stringify(v))) return undefined; return { o: { ...cur, ...o } }; }, true); buf = {}; await say({ resume: { since, state, pos, n }, next: 0 }); };
  const from = Math.max(0, STATES.findIndex(x => x[0] === s.resume?.state));
  for (let i = from; i < STATES.length; i++) {
    const [code, name] = STATES[i]; let tot = 0, pages = 0;
    const get = async start => { if (++pages > 2000) throw new Error(`Verkäufe (${name}): zu viele Seiten`); if (pages % 20 === 0) await part(X, "sales", {}); // Sperre verlängern
      const r = await cmApi(X, `orders/seller/${code}/${start}`).catch(e => { if (e.status === 404 || (e.status === 410 && start > 1)) return { data: null, hdr: {} }; throw e; }), L = r.data === null ? [] : r.data?.order; if (!Array.isArray(L)) throw new Error("Bestellungen: unerwartete Antwort");
      tot = +(String(r.hdr["content-range"] || "").match(/\/(\d+)/) || [])[1] || tot; const ds = L.map(o => String(o.dateBought || o.datePaid || "").slice(0, 19)).filter(Boolean); if (L.length && !ds.length) throw new Error("Bestellungen: Datum fehlt in der Antwort");
      return { L, start, max: ds.reduce((a, b) => a > b ? a : b, ""), end: !L.length || (L.length < PAGE && !(tot > start + PAGE - 1)) }; };
    const take = p => { for (const o of p.L) { const q = packOrder(o); if (!q) continue; if (o.merged) { gone.add(q[0]); continue; } if (q[1][0].slice(0, 10) < since) continue; if (code >= 32) gone.add(q[0]); else { if (!seen.has(q[0])) n++; seen.add(q[0]); buf[q[0]] = q[1]; } } prog(`Verkäufe (${name}): ${n.toLocaleString("de-AT")} Bestellungen gelesen …`); };
    let pos = i === from && s.resume?.pos || null, old = 0, done = false, sure = true;
    if (!pos) {
      const a = await get(1); take(a); done = a.end; pos = { start: 1 + PAGE, step: PAGE }; sure = a.max.slice(0, 10) >= since;
      if (!done && tot > PAGE) { // anderes Ende suchen: Gesamtzahl kann zu groß oder zu klein sein
        let z = await get(Math.floor((tot - 1) / PAGE) * PAGE + 1); for (let k = 0; !z.L.length && z.start > 1 + PAGE && k < 20; k++) z = await get(z.start - PAGE);
        while (z.L.length === PAGE) { const y = await get(z.start + PAGE); if (!y.L.length) break; z = y; }
        take(z); if (z.max > a.max) pos = { start: z.start - PAGE, step: -PAGE }; sure = sure || z.max.slice(0, 10) >= since;
      }
    }
    // sure = das neuere Ende ist bekannt; sonst (keine Gesamtzahl, erste Seite nur alt) bis zum Schluss lesen
    while (!done && pos.start >= 1) {
      const p = await get(pos.start); take(p); pos = { start: pos.start + pos.step, step: pos.step }; if (p.max.slice(0, 10) < since) old++; else { old = 0; sure = true; }
      done = (pos.step > 0 && p.end) || (sure && old >= 3); if (!done && code < 32 && pages % 20 === 0) await flush(code, pos);
    }
    if (code < 32) await flush(STATES[i + 1][0], null);
  }
  if (!n) throw new Error(`Cardmarket hat seit ${since} keine einzige Bestellung geliefert`);
  // Nachträglich storniert, verloren oder mit einer anderen Bestellung zusammengelegt: aus den gespeicherten Verkäufen nehmen
  if (gone.size) await months(id => gone.has(id));
  // Zusammengelegte Bestellungen können ganz aus den Listen verschwinden: in den letzten 15 Tagen muss jede gespeicherte noch vorkommen
  if (fresh && s.last) { const cut = minus(since, -30), miss = Object.entries(await loadOrders(X)).filter(([id, o]) => o[0].slice(0, 10) >= cut && !seen.has(id)).map(x => x[0]); if (miss.length && miss.length <= Math.max(3, seen.size * 0.05)) { const M = new Set(miss); await months(id => M.has(id)); } if (miss.length) X.dlog("INFO", `Stock-Analyse: ${miss.length} Bestellungen stehen nicht mehr in den Listen`); }
  X.dlog("INFO", `Stock-Analyse: ${n} Bestellungen seit ${since} gelesen`); return say({ day: day(), at: localIso(), last: day(), n, since, err: "", fails: 0, resume: null, next: 0 });
}

// Ein Durchgang: prüft, was heute noch fehlt. force = Knopf „Jetzt laden“ (überspringt „heute schon geladen“ und Wartezeiten nach Fehlern, nicht die Stunde von Cardmarket)
export async function autoRun(X, force) {
  if (AU.busy) return; if (!canStore(X) || !extReady(X)) return; if (!force && Date.now() < AU.next) return;
  AU.busy = "prüft …"; AU.err = ""; let changed = false; const prog = t => { AU.busy = t; X.onAuto?.(); };
  try {
    const a0 = (await rd(X, F.auto))?.data || {}; AU.next = Date.now() + 10 * MIN; AU.auto = a0; if (!a0.on && !force) return;
    const due = (k, a) => { const s = a[k] || {}; return (force || s.day !== day()) && (force || !(s.next > Date.now())); }; if (!due("stock", a0) && !due("sales", a0)) return;
    const a = await claim(X, 15 * MIN); if (!a) { if (force) AU.err = "Auf einem anderen PC wird gerade geladen."; return; }
    try {
      for (const [k, fn] of [["stock", runStock], ["sales", runSales]]) { if (!due(k, a)) continue; const s = { ...(a[k] || {}) }; if (k === "stock" && !s.req) s.reqAt = Math.max(s.reqAt || 0, a.full?.reqAt || 0); // die Stunde gilt gemeinsam mit „Nicht verknüpft“
        try { await fn(X, s, prog); changed = true; } catch (e) { const m = String(e && e.message || e); AU.err = m; X.dlog("WARN", `Stock-Analyse (${k}): ${m}`); await part(X, k, { err: m, errAt: localIso(), fails: (s.fails || 0) + 1, next: Date.now() + H }); } }
    } finally { AU.auto = await saveAuto(X, d => d.lock && d.lock.by === ME ? { ...d, lock: null } : undefined); }
    const w = ["stock", "sales"].filter(k => AU.auto?.[k]?.day !== day()).map(k => AU.auto?.[k]?.next || 0).filter(Boolean); if (w.length) AU.next = Math.max(Date.now() + MIN, Math.min(...w));
  } catch (e) { AU.err = String(e && e.message || e); X.dlog("WARN", "Stock-Analyse: " + AU.err); } finally { AU.busy = ""; X.onAuto?.(changed); }
}
// Hinweis nötig? (mehrere Fehlversuche oder seit über zwei Tagen kein neuer Stand)
export const autoWarn = a => { if (!a?.on) return ""; const out = []; for (const [k, n] of [["stock", "Bestandsliste"], ["sales", "Verkäufe"]]) { const s = a[k] || {}; if ((s.fails || 0) >= 3) out.push(`${n}: ${s.fails} Versuche ohne Erfolg. Letzter Fehler: ${s.err}`); else if (Date.now() - Math.max(Date.parse(s.at || 0) || 0, a.onAt || 0) > 48 * H) out.push(`${n}: seit über zwei Tagen nichts Neues geladen.${s.err ? " Letzter Fehler: " + s.err : ""}`); } return out.join(" "); };
