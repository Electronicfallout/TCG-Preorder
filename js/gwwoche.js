// GW-Woche (Tommy, 29.12.): geführter Ablauf für die wöchentliche Games-Workshop-Liste, damit Philipp so wenig Arbeit wie möglich hat.
// Ganz oben: Artikel neu anlegen (SS-Code eintippen). Darunter der Wochenablauf: Hochladen → Update zur Vorwoche → Änderungen in etron → Planer → Bestellvorschlag → etron eintragen + Excel für GW.
// Nichts wird ohne Klick in etron geändert, bestätigt oder verschickt wird hier nie. Achtung Kreis-Import: oben keine Werte aus app.js/artikel.js lesen.
import { S, $, app, esc, fmtPrice, priceOf, toast, store, staffName, write, render, dlog, paPair, etronCall, etronOn, extCheck, can, isAdmin, paDownload, VK_CTX } from './app.js';
import { ART, gwPackRow, artLoadLists, artLink, gwDraw, gwLoad, gwReadXlsx, gwMatch, gwHit, artDupes, gwCompare, gwFetchOrd, gwOrdDownload, gwPoGo, artGwOrdCalc, artGwPoPlan, artGwListRows, artGwNew, artListSug, artListGo, artGwModOn, artGwModSel, artGwMinQ, artGwNoMinMap, artGwNoMin, artGwEanStored, artGwMarge, artMap, gwSet, gwSetSave, gwEanLoad, gwEanShare, gwManKey, gwManSet, gwArWhy, gwStopped, artPickSup, gwFields, artGwImage, artGwImgAsk } from './artikel.js';
import { runPlaner } from './asmkorb.js';
import * as K from './gwkern.js';

const EXT_GW = "1.68", extOld = () => { const v = String(S.extOk || ""), m = /^(\d+)\.(\d+)/.exec(v), n = EXT_GW.split("."); return !!m && (+m[1] < +n[0] || (+m[1] === +n[0] && +m[2] < +n[1])); };
const FILE = "gw-liste.json", MEM = "gw-stand.json", XLDIR = "preisaenderungen", DIR = "gw-liste", ARDIR = "gw-bestellungen", XMIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DB = { cur: undefined, prev: null, rev: null, err: "", busy: false, key: "" }; // gemerkte Listen (Dropbox)
const day = t => new Date(t).toLocaleDateString("de-AT", { day: "2-digit", month: "2-digit", year: "numeric" });
const f2 = x => x == null ? "–" : esc(fmtPrice(x));
const wk = () => ART.G?.wk;
// Je Artikel ein eigenes Feld im Einstellungs-Eintrag: So geht nichts verloren, wenn zwei PCs gleichzeitig etwas setzen (die App führt pro Feld zusammen)
const skipMap = () => gwFields("gwskip"), webMap = () => gwFields("gwweb");
const setField = (doc, key, val) => write("config", doc, { ["k:" + key]: val }, S.config?.[doc] ? "update" : "set");
const bad = e => `<span class="bad">✗ ${esc(e?.message || e)}</span>`;

// ---------- gemerkte Liste und gemeinsame Einstellungen ----------
async function loadDb() {
  if (DB.cur !== undefined || DB.busy || !S.provider) return; DB.busy = true;
  try { const r = await S.provider.read(FILE); DB.cur = r?.data?.cur || null; DB.prev = r?.data?.prev || null; DB.rev = r?.rev || null; DB.err = ""; }
  catch (e) { DB.err = String(e.message || e); DB.cur = null; }
  try { await seed(); } catch (e) { dlog("WARN", "GW-Woche, Einstellungen: " + (e.message || e)); } DB.busy = false;
}
// Tommys bisherige Einstellungen (nur auf seinem PC gespeichert) einmal für alle PCs übernehmen
async function seed() {
  const has = await gwEanLoad(), loc = (() => { try { return JSON.parse(store("vb.gwean") || "null"); } catch (e) { return null; } })();
  if (!isAdmin()) return; if (has === false && loc) await gwEanShare(loc);
  const c = gwSet(), o = {}; let m = null; try { m = JSON.parse(store("vb.gwmods") || "null"); } catch (e) { }
  if (!Array.isArray(c.mods) && Array.isArray(m)) o.mods = m; if (c.air == null && store("vb.gwair") != null) o.air = store("vb.gwair") === "1"; if (!c.pmin && +store("vb.gwpaintmin") > 0) o.pmin = +store("vb.gwpaintmin");
  if (Object.keys(o).length) await gwSetSave(o);
}
// Steuer steht sonst nur im Browser des PCs, auf dem sie gewählt wurde: mit der letzten Wahl von Tommy arbeiten
async function shareTax() { const t = String(ART.f.tax || ""); if (isAdmin() && t && String(gwSet().tax || "") !== t) await gwSetSave({ tax: t }); if (!t && gwSet().tax) ART.f.tax = String(gwSet().tax); }

const listId = c => c?.id || c?.at || 0;
async function saveList(G) {
  const rows = K.gwSnap(G.rows), W = G.wk; let cur, prev, bin = "", oldBin = "";
  if (S.provider.writeBin && G.xlsx?.buf) { const t = new Date(), z = n => String(n).padStart(2, "0"); bin = String(await S.provider.writeBin(`${DIR}/${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}_${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}_${String(G.src || "GW.xlsx").replace(/[\\/:*?"<>|]/g, "_")}`, new Blob([G.xlsx.buf], { type: XMIME }))).replace(/^\//, "").split("/").pop(); }
  for (let k = 0; ; k++) {
    const r = await S.provider.read(FILE); cur = r?.data?.cur || null; prev = r?.data?.prev || null; const same = K.gwSame(cur?.rows, rows), next = { at: Date.now(), id: same ? listId(cur) : Date.now(), file: G.src || "", bin, by: staffName() || "", rows, ...(same && cur.xl ? { xl: cur.xl } : {}) };
    const data = same ? { v: 1, cur: next, prev } : { v: 1, cur: next, prev: cur }; oldBin = same ? cur?.bin : prev?.bin;
    try { const w = await S.provider.write(FILE, data, r?.rev); Object.assign(DB, { cur: data.cur, prev: data.prev, rev: w.rev }); break; } catch (e) { if (!e.conflict || k > 2) throw e; }
  }
  if (oldBin && oldBin !== bin && S.provider.remove) S.provider.remove(`${DIR}/${oldBin}`).catch(() => { });
  W.at = DB.cur.at;
}
// Allererster Lauf: Vergleichsliste aus dem Archiv der GW-Bestellungen nehmen
async function firstBase(rows) { const P = S.provider; if (!P.readBin) return null; const n = (await P.list(ARDIR)).filter(x => /^\d{4}-\d\d-\d\d.*\.xlsx$/i.test(x)).sort().pop(); if (!n) return null;
  const x = await gwReadXlsx(await P.readBin(`${ARDIR}/${n}`)); if (!x) return null; const s = K.gwSnap(x.gw.rows); return K.gwSame(s, rows) ? null : { at: new Date(n.slice(0, 10) + "T12:00").getTime(), rows: s }; }

// ---------- Ablauf ----------
async function prep() {
  if (!etronOn() && !await extCheck()) throw new Error("Die Chrome-Erweiterung für etron wurde nicht gefunden.");
  for (let i = 0; ART.loading && i < 200; i++) await new Promise(r => setTimeout(r, 150)); if (!ART.lists?.sup) await artLoadLists();
  if (!artPickSup(/games\s*workshop/i)) throw new Error("Lieferant „Games Workshop“ in etron nicht gefunden."); await shareTax();
}
export async function gwWkStart(o = {}) {
  const G = ART.G; if (!G || G.busy) return; const W = G.wk = { run: "Bereite vor", at: o.at || Date.now(), d: null, base: null, warn: [], st: "", show: 200, pick: new Map(), stage: "lauf", save: !!o.neu }; gwDraw();
  const say = t => { W.run = t; gwDraw(); };
  try {
    await prep();
    say("Vergleiche mit der letzten Liste"); const rows = K.gwSnap(G.rows);
    if (o.neu) { try { await saveList(G); W.save = false; } catch (e) { W.warn.push("Die Liste konnte nicht für die nächste Woche gemerkt werden: " + (e.message || e)); } }
    W.base = W.save ? DB.cur : DB.prev; if (!W.base) try { W.base = await firstBase(rows); } catch (e) { dlog("WARN", "GW-Woche, Archivliste: " + (e.message || e)); }
    if (W.base) W.d = K.gwDiff(W.base.rows, rows, m => { const s = artGwModSel(); return !s || s.includes(m); });
    say("Gleiche mit etron ab, das dauert ein paar Minuten"); if (!await gwMatch(gwDraw)) throw new Error(G.stop ? "Angehalten." : "Der Abgleich mit etron ist nicht durchgelaufen. " + String(G.st || "").replace(/<[^>]*>/g, ""));
    say("Lese Preise und Nummern aus etron"); if (!await gwCompare(gwDraw, { names: true, pack: true, show: true })) throw new Error(G.stop ? "Angehalten." : "Der Vergleich mit etron ist nicht durchgelaufen. " + String(G.st || "").replace(/<[^>]*>/g, ""));
    await memLoad(W); await findEds(G); picks(G); for (const e of W.eds) { const m = String(W.mem.f["e|" + oneKey(e.r)] || "").split(":"); if (m[1] && +m[0] === e.old.id) await edDo(e, m[1]); } news(G); W.stage = "bereit";
    W.run = "Erstelle die Änderungsliste"; gwDraw(); await autoXl(G, !!o.neu);
  } catch (e) { W.err = String(e.message || e); W.stage = "fehler"; dlog("WARN", "GW-Woche: " + W.err); }
  W.run = ""; gwDraw();
}
// Stand der gemerkten Liste frisch holen: ein anderer PC kann inzwischen eine neue hochgeladen haben
async function freshDb() { const r = await S.provider.read(FILE); if (r?.data?.cur) Object.assign(DB, { cur: r.data.cur, prev: r.data.prev || null, rev: r.rev }); return DB.cur; }
async function useStored(force) {
  if (ART.G?.busy || DB.loading) return; if (ONE.make) return toast(WAIT1, 4000); let c = DB.cur; if (!c || (!force && K.gwOld(c.at))) return; if (!c.bin || !S.provider.readBin) return toast("Die gemerkte Liste liegt nicht als Excel vor. Bitte die Datei noch einmal hochladen.", 6000);
  DB.loading = true; gwDraw(); try { c = await freshDb(); if (!c.bin) throw new Error("Excel fehlt"); const x = await gwReadXlsx(await S.provider.readBin(`${DIR}/${c.bin}`)); if (!x) throw new Error("Datei nicht lesbar"); gwOneReset(); gwLoad(x.gw, c.file || c.bin, x.xlsx); DB.loading = false; gwWkStart({ at: c.at }); }
  catch (e) { DB.loading = false; DB.err = "Gemerkte Liste nicht ladbar: " + (e.message || e) + ". Bitte neu hochladen."; gwDraw(); }
}
async function upload(file) { if (!file || ART.G?.busy) return; if (ONE.make) return toast(WAIT1, 4000);
  try { const x = /\.xls[xm]?$/i.test(file.name) ? await gwReadXlsx(file) : null; if (!x) return toast("Das ist keine GW-Order-Pad-Excel (Spalten „SS Code“ und „Qty in Pack“ fehlen).", 7000); gwOneReset(); gwLoad(x.gw, file.name, x.xlsx); gwWkStart({ neu: true }); } catch (e) { toast("Datei nicht lesbar: " + (e.message || e), 7000); } }

// ---------- Stand merken: Haken, Entscheidungen und Eingaben je Liste in der Dropbox, damit man später oder an einem anderen PC weitermachen kann (Tommy, 29.12.) ----------
// Je Eintrag ein Feld (Art|Artikel|was), beim Speichern mit dem Stand anderer PCs zusammengeführt. Neue Liste = neuer Stand.
async function memLoad(W) { W.mem = { id: W.save ? 0 : listId(DB.cur), f: {}, pend: {}, err: "" }; if (!W.mem.id) return;
  try { const d = (await S.provider.read(MEM))?.data; if (d?.id === W.mem.id) W.mem.f = d.f || {}; } catch (e) { W.mem.err = String(e.message || e); } }
function memSet(W, key, val) { const M = W?.mem; if (!M) return; if (val == null) delete M.f[key]; else M.f[key] = val; if (!M.id) return; M.pend[key] = val ?? null; clearTimeout(M.t); M.t = setTimeout(() => memSave(M), 800); }
async function memSave(M) { if (M.busy) { clearTimeout(M.t); M.t = setTimeout(() => memSave(M), 800); return; } const P = M.pend; if (!Object.keys(P).length) return; M.pend = {}; M.busy = true; const was = M.err;
  try { for (let k = 0; ; k++) { const r = await S.provider.read(MEM), d = r?.data; if (d?.id > M.id) { M.id = 0; M.pend = {}; throw new Error("Es gibt schon eine neuere GW-Liste von einem anderen PC. Bitte „Andere Liste“ klicken und sie öffnen."); }
      const f = d?.id === M.id ? { ...d.f } : {}; for (const [a, v] of Object.entries(P)) if (v === null) delete f[a]; else f[a] = v;
      try { await S.provider.write(MEM, { v: 1, id: M.id, f }, r?.rev); break; } catch (e) { if (!e.conflict || k > 3) throw e; } } M.err = ""; }
  catch (e) { M.err = String(e.message || e); if (M.id) M.pend = { ...P, ...M.pend }; M.n = (M.n || 0) + 1; if (M.id && M.n < 6) { clearTimeout(M.t); M.t = setTimeout(() => memSave(M), 5000 * M.n); } }
  M.busy = false; if (!M.err) M.n = 0; if (was !== M.err) gwDraw(); }
// Ein Haken gilt nur für den Wert, bei dem er gesetzt wurde: ändert sich der neue Wert, wird neu gefragt
const memVal = (r, k) => String({ VK: r.vk, EK: r.ek, SS: r.supcode, EAN: r.ean, NAME: r.name, PACK: r.qty }[k] ?? (k === "MIN" ? artGwMinQ(r) : "") ?? "");
const memTick = (W, r, k, on) => memSet(W, `p|${oneKey(r)}|${k}`, { on, v: memVal(r, k) });
const memPick = (W, r, s) => { for (const [k] of FIELDS) { const v = W.mem?.f[`p|${oneKey(r)}|${k}`]; if (v && v.v === memVal(r, k) && has(r, k) && may(k)) v.on ? s.add(k) : s.delete(k); } };
// Eingaben bei neuen Artikeln zurückholen
function memNeu(W, r) { const g = k => W.mem?.f[`n|${oneKey(r)}|${k}`], was = lrMiss(r).length; for (const k of ["name", "ean", "pub"]) if (g(k) != null) { r.lr[k] = g(k); if (k === "ean") r.wkE = true; if (k === "pub") r.wkP = true; }
  if (was && !lrMiss(r).length) r.nOn = artGwModOn(r) || r.ed?.done === "neu"; if (g("on") != null) r.nOn = !!g("on"); }

// ---------- Änderungsliste als Excel, für den Überblick und das Nacharbeiten (Tommy, 29.12.) ----------
const num = v => v == null || v === "" || isNaN(+v) ? "" : Math.round(+v * 100) / 100;
function xlSheets(G) { const W = G.wk, d = W.d, pc = r => String(r.pcode || ""), out = [], add = (name, head, rows) => { if (rows.length) out.push({ name, head: ["erledigt", ...head], rows: rows.map(x => ["", ...x]) }); };
  const val = (r, k) => { const p = r.pv; return k === "VK" ? [num(p.oldVk), num(p.newVk)] : k === "EK" ? [num(p.oldEk), num(p.newEk)] : k === "SS" ? (p.ch.includes("Lief.-Nr.") ? [p.oldCode || "", p.newCode || ""] : [p.oldHerst || "", p.newHerst || ""]) : k === "EAN" ? [p.oldEan || "", p.newEan || ""] : k === "NAME" ? [p.name || "", p.newName || ""] : k === "PACK" ? [p.oldPack ?? "", p.newPack ?? ""] : (m => m ? [+m[1], +m[2]] : ["", p.opCh || ""])(/^Min\.? (\d+) → (\d+)$/.exec(p.opCh || "")); }, H = ["SS-Code", "Artikelnummer", "Artikel", "Lager", "Was", "alt", "neu"];
  // bei offener „Neue Auflage?“ stehen SS-Code und EAN auf dem eigenen Blatt
  const rows = ks => G.rows.filter(r => r.pid && r.pv).flatMap(r => ks.filter(k => has(r, k) && !(edOpen(r) && (k === "SS" || k === "EAN"))).map(k => [r.ss, pc(r), r.pv.name, r.pv.stock ?? "", FIELDS.find(f => f[0] === k)[1], ...val(r, k)]));
  add("Änderungen in etron", H, rows(MAIN));
  add("Neue Auflage", H, (W.eds || []).filter(e => !e.done).flatMap(e => e.f.map(([k, a, b]) => [e.r.ss, pc(e.r), e.old.name, e.old.qty, k, a || "", b || ""])));
  add("Neue Artikel", ["SS-Code", "Artikelnummer", "Artikel", "EAN", "Modul", "EK", "VK", "Fehlt noch"], neuList(G).map(r => [r.ss, pc(r), r.lr.name, r.lr.ean || "", r.mod || "", num(r.lr.ek), num(r.lr.vk), lrMiss(r).join(", ")]));
  if (d) { add("Module", ["SS-Code", "Artikelnummer", "Artikel", "Was", "Modul alt", "Modul neu"], [...d.modNeu.map(x => [x.r.ss, x.r.pc, x.r.n, x.ganz ? "neu in der Liste" : "neu im Modul", x.von || "", x.r.m || ""]), ...d.modWeg.map(x => [x.r.ss, x.r.pc, x.r.n, x.ganz ? "nicht mehr in der Liste" : "aus dem Modul", x.von || "", x.ganz ? "" : x.r.m || ""])]);
    add("Geänderte Nummern", ["SS-Code", "Artikelnummer", "Artikel", "Was", "alt", "neu", "Hinweis"], d.num.flatMap(x => x.f.map(([k, a, b]) => [x.r.ss, x.r.pc, x.r.n, k, a || "", b || "", x.guess ? "nur über den Namen erkannt" : ""]))); }
  add("Name und Packung", H, rows(EXTRA)); return out; }
function xlBlob(A) { const X = window.XLSX, wb = X.utils.book_new(); for (const x of A) { const ws = X.utils.aoa_to_sheet([x.head, ...x.rows]); ws["!cols"] = x.head.map((h, i) => ({ wch: Math.min(60, Math.max(h.length + 3, ...x.rows.slice(0, 400).map(z => String(z[i] ?? "").length + 1))) })); ws["!autofilter"] = { ref: ws["!ref"] }; X.utils.book_append_sheet(wb, ws, x.name); } return new Blob([X.write(wb, { bookType: "xlsx", type: "array" })], { type: XMIME }); }
const xlName = () => { const d = new Date(), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}_GW-Aenderungen.xlsx`; };
// Einmal je Liste von selbst: vor dem Übernehmen, damit alte und neue Werte drinstehen
async function autoXl(G, neu) { const W = G.wk; if (!W.save) try { const c = (await S.provider.read(FILE))?.data?.cur; if (listId(c) === W.mem.id && c.xl) { W.xl = c.xl; return; } if (!neu && Date.now() - W.at < 18e5) return; /* der andere PC, der sie hochgeladen hat, ist vielleicht noch dabei */ } catch (e) { return; }
  try { const A = xlSheets(G); if (!A.length) { W.xlSt = "Keine Änderungen, deshalb keine Excel."; return; } const fn = xlName(), blob = xlBlob(A); paDownload(blob, fn); W.xl = fn; W.xlSt = "";
    if (S.provider.writeBin) try { await S.provider.writeBin(`${XLDIR}/${fn}`, blob); } catch (e) { W.xlSt = "Heruntergeladen, aber nicht in der Dropbox archiviert: " + (e.message || e); return; } else W.xlSt = "Heruntergeladen. Archiviert wird nur mit Dropbox.";
    if (!W.save) try { await markXl(W.mem.id, fn); } catch (e) { W.xlSt = "Heruntergeladen und archiviert, aber nicht vermerkt: " + (e.message || e); } dlog("INFO", "GW-Änderungsliste: " + fn); }
  catch (e) { W.xlSt = "Die Änderungsliste konnte nicht erstellt werden: " + (e.message || e); dlog("WARN", "GW-Woche, Excel: " + (e.message || e)); } }
async function markXl(id, fn) { for (let k = 0; ; k++) { const r = await S.provider.read(FILE), d = r?.data; if (!d?.cur || listId(d.cur) !== id) return; const data = { ...d, cur: { ...d.cur, xl: fn } };
    try { const w = await S.provider.write(FILE, data, r.rev); if (listId(DB.cur) === id) Object.assign(DB, { cur: data.cur, rev: w.rev }); return; } catch (e) { if (!e.conflict || k > 2) throw e; } } }
function xlNow() { const G = ART.G; try { const A = xlSheets(G); if (!A.length) return toast("Es ist nichts mehr offen."); paDownload(xlBlob(A), xlName()); } catch (e) { toast("Excel nicht erstellt: " + (e.message || e), 6000); } }
const xlHtml = W => `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0"><button type="button" class="sm" id="gww-xl" ${W.run ? "disabled" : ""}>Änderungen als Excel herunterladen</button><span class="muted">${W.xlSt ? esc(W.xlSt) : W.xl ? `Die ganze Liste wurde beim ersten Abgleich von selbst heruntergeladen und liegt in der Dropbox (${esc(XLDIR)}/${esc(W.xl)}). Der Knopf zeigt, was jetzt noch offen ist.` : ""}</span></div>${W.mem?.err ? `<p class="bad" role="status">Haken und Eingaben sind noch nicht gespeichert: ${esc(W.mem.err)}</p>` : W.mem?.id ? '<p class="muted">Haken und Eingaben merkt sich die App. Du kannst später oder an einem anderen PC weitermachen.</p>' : ""}`;

// „Neue Auflage?“: gleiche Ware mit neuen Nummern, aber die alte Schachtel liegt noch im Lager
async function findEds(G) { const W = G.wk, snap = K.gwSnap(G.rows); W.eds = [];
  G.rows.forEach((r, i) => { r.ed = null; if (!r.pid || !r.pv) return; const pc = W.d?.pc?.[i], f = K.gwEdition(r.pv, r.eanVE, pc ? [pc, snap[i].pc] : null); if (f) W.eds.push(r.ed = { r, f, old: { id: r.pid, name: r.pv.name, code: r.pv.oldCode, qty: r.pv.stock }, kind: "gleich" }); });
  for (const o of G.gone || []) { const r = !o.linked && o.sug != null ? G.goneCand?.[o.sug] : null; if (r && !r.pid && !r.ed) W.eds.push(r.ed = { r, f: [["SS-Code", o.code, r.ss], ...(o.ean && r.ean && !gwPackRow(r) && o.ean !== r.ean ? [["EAN", o.ean, r.ean]] : [])], old: { id: o.id, name: o.name, code: o.code, qty: +o.qty || 0 }, kind: "name", sim: o.sim }); }
  const cs = G.rows.filter(r => !r.pid && !r.ed && r.eanCand?.length === 1); // gleicher SS-Code, andere EAN: Bestand nachlesen
  for (let i = 0; i < cs.length; i += 50) { const p = cs.slice(i, i + 50), res = await etronCall("art_prices", { dry: true, supplier: ART.f.supplier, items: p.map(r => ({ id: r.eanCand[0].id })) });
    for (const r of p) { const c = r.eanCand[0], o = (res.rows || []).find(x => x.id === c.id); if (G.rows.some(x => x.pid === c.id)) continue; W.eds.push(r.ed = { r, f: [["EAN", c.barcode, r.ean]], old: { id: c.id, name: c.name, code: r.ss, qty: o?.stock || 0 }, kind: "code" }); } }
  // Nur Module und Artikel, die es in etron gibt, sind für uns wichtig: Vermutungen zu fremden Artikeln weglassen
  W.eds = W.eds.filter(e => e.kind !== "name" || artGwModOn(e.r) || e.old.qty > 0 || (e.r.ed = null)); }
const edOpen = r => !!r.ed && !r.ed.done;
async function edPick(e, how) { const G = ART.G, W = G.wk; if (G.busy || W.run) return; W.run = how === "nr" ? "Lese den Artikel aus etron" : ""; if (W.run) gwDraw(); const er = await edDo(e, how); W.run = ""; if (er) toast(er, 6000); else { memSet(W, "e|" + oneKey(e.r), e.old.id + ":" + how); if (how === "neu") { W.open = { ...W.open, neu: true }; toast("Steht jetzt oben bei den neuen Artikeln zum Anlegen.", 4000); } } gwDraw(); }
async function edDo(e, how) { const G = ART.G, W = G.wk, r = e.r;
  if (how === "neu") { if (r.pid) { r.pid = null; r.pv = null; r.linked = false; } r.eanCand = null; e.done = "neu"; r.lr = null; news(G); if (r.lr && W.mem?.f[`n|${oneKey(r)}|on`] == null) r.nOn = !lrMiss(r).length; return ""; }
  if (how === "anders") { e.done = "anders"; r.eanCand = null; news(G); return ""; }
  if (how !== "nr") return "";
  e.done = "nr"; if (r.pid !== e.old.id) { if (G.rows.some(x => x !== r && x.pid === e.old.id)) { e.done = ""; return "Dieser etron-Artikel ist schon einer anderen Zeile zugeordnet."; } r.pid = e.old.id; r.linked = true; r.eanCand = null; r.nOn = false; const o = (G.gone || []).find(x => x.id === e.old.id); if (o) o.linked = true;
    try { const res = await etronCall("art_prices", { dry: true, show: true, supplier: ART.f.supplier, hf: artMap().herst || "", items: [item(r, () => true)] }); r.pv = res.rows?.[0]?.err ? null : res.rows?.[0] || null; } catch (x) { r.pv = null; } if (!r.pv) { e.done = ""; r.pid = null; r.linked = false; if (o) o.linked = false; return "Artikel nicht aus etron lesbar, bitte noch einmal."; } }
  pickRow(G, r); const s = W.pick.get(r); for (const k of ["SS", "EAN"]) if (has(r, k)) s.add(k); memPick(W, r, s); return ""; }

// ---------- Änderungen in etron ----------
const FIELDS = [["VK", "VK"], ["EK", "EK"], ["SS", "SS-Code"], ["EAN", "EAN"], ["MIN", "Mindestbestand"], ["NAME", "Name"], ["PACK", "Packungsgröße"]];
const has = (r, k) => { const c = r.pv?.ch || []; return k === "SS" ? c.includes("Lief.-Nr.") || c.includes("Herstellercode") : c.includes({ VK: "VK", EK: "EK", EAN: "EAN", MIN: "Min", NAME: "Name", PACK: "Packung" }[k]); };
const may = k => k === "VK" || k === "EK" ? can("preis") : true;
const oldNew = (r, k) => { const p = r.pv; return k === "VK" ? [f2(p.oldVk), f2(p.newVk)] : k === "EK" ? [f2(p.oldEk), f2(p.newEk)] : k === "SS" ? (p.ch.includes("Lief.-Nr.") ? [esc(p.oldCode || "–"), esc(p.newCode)] : ["Herstellercode " + esc(p.oldHerst || "–"), esc(p.newHerst)]) : k === "EAN" ? [esc(p.oldEan || "–"), esc(p.newEan)] : k === "NAME" ? [esc(p.name), esc(p.newName)] : k === "PACK" ? [String(p.oldPack ?? "–"), String(p.newPack)] : ["", esc(p.opCh)]; };
function pickRow(G, r) { const W = G.wk, s = new Set(), p = r.pv; W.pick.set(r, s); if (!p || p.active === false) return;
  for (const k of ["VK", "EK"]) if (has(r, k) && may(k)) s.add(k);
  if (has(r, "SS") && r.viaEan) s.add("SS"); // gleiche EAN = sicher derselbe Artikel
  if (has(r, "EAN") && !p.oldEan) s.add("EAN");
  // Mindestbestand: von selbst angehakt nur, wenn der Artikel gerade ins Modul gekommen oder daraus verschwunden ist, sonst ist die Abweichung vermutlich gewollt
  if (has(r, "MIN")) { const i = G.rows.indexOf(r), neu = W.d?.modNeu.some(x => x.j === i), weg = W.d?.modWeg.some(x => x.j === i); if (/archivieren/.test(p.opCh || "") ? weg || artGwNoMin(r) : neu) s.add("MIN"); } 
  memPick(W, r, s); }
function picks(G) { G.wk.pick = new Map(); for (const r of G.rows) if (r.pid && r.pv) pickRow(G, r); }
const chRows = (G, ks) => G.rows.filter(r => r.pid && r.pv && !edOpen(r) && ks.some(k => has(r, k)));
const MAIN = ["VK", "EK", "SS", "EAN", "MIN"], EXTRA = ["NAME", "PACK"];
const todoRows = G => G.rows.filter(r => r.pid && r.pv && !edOpen(r) && [...(G.wk.pick.get(r) || [])].some(k => has(r, k)));
// Nur Angehaktes wird mitgeschickt; was fehlt, fasst etron nicht an
const item = (r, on) => ({ id: r.pid, vk: on("VK") ? r.vk : null, ek: on("EK") ? r.ek : null, ...(on("SS") ? { code: r.supcode, setCode: true, herst: r.ss } : {}), ...(on("EAN") && r.ean && !gwPackRow(r) ? { ean: r.ean, setEan: true } : {}), name: on("NAME") ? r.name : "", minq: on("MIN") ? artGwMinQ(r) : null, ...(on("PACK") ? { pack: r.qty } : {}) });
// Übernommenes aus der Vorschau streichen, nicht Angehaktes bleibt stehen
function applied(r, s) { const N = { VK: ["VK"], EK: ["EK"], SS: ["Lief.-Nr.", "Herstellercode"], EAN: ["EAN"], MIN: ["Min"], NAME: ["Name"], PACK: ["Packung"] }, weg = [...s].filter(k => has(r, k) && may(k)).flatMap(k => N[k]); r.pv.ch = r.pv.ch.filter(c => !weg.includes(c)); if (weg.includes("EK")) r.pv.lineCh = (r.pv.lineCh || []).filter(c => c !== "price"); for (const k of s) memSet(wk(), `p|${oneKey(r)}|${k}`, null); s.clear(); }
async function applyCh() { const G = ART.G, W = G.wk, T = todoRows(G); if (!T.length || W.run || G.busy) return; let ok = 0; const err = [];
  G.busy = true; for (let i = 0; i < T.length; i += 20) { const part = T.slice(i, i + 20); W.run = `Übernehme Änderungen in etron: ${i} von ${T.length}`; gwDraw();
    try { const res = await etronCall("art_prices", { supplier: ART.f.supplier, hf: artMap().herst || "", items: part.map(r => { const s = W.pick.get(r); return item(r, k => s.has(k) && has(r, k) && may(k)); }) });
      for (const r of part) { const o = (res.rows || []).find(x => x.id === r.pid); if (!o || o.err || /^Fehler/.test(o.opCh || "")) { r.err = o?.err || o?.opCh || "keine Antwort"; err.push(`${r.name}: ${r.err}`); } else { applied(r, W.pick.get(r)); r.err = ""; ok++; } } }
    catch (e) { for (const r of part) r.err = String(e.message || e); err.push(`${part.length} Artikel: ${e.message || e}`); } }
  G.busy = false; W.run = ""; W.chSt = `<span class="${err.length ? "bad" : "ok"}">${err.length ? "⚠" : "✓"} ${ok} Artikel in etron geändert.${err.length ? " Nicht geklappt: " + esc(err.slice(0, 5).join(" · ")) : ""}</span>`; dlog("INFO", `GW-Woche: ${ok} Artikel geändert, ${err.length} Fehler`); gwDraw(); }

// ---------- Neue Artikel ----------
const lrMiss = r => { const x = r.lr, m = []; if (!x) return ["Angaben"]; if (!x.name) m.push("Name"); if (String(x.name).length > 100) m.push("Name zu lang (höchstens 100 Zeichen)"); if (!/^\d{8,14}$/.test(String(x.ean || ""))) m.push("EAN"); if (!x.pub) m.push("Webshop-Kategorie"); if (!x.categ) m.push("Produktkategorie"); if (!(x.vk > 0)) m.push("VK"); if (!(x.ek > 0)) m.push("EK"); if (x.book ? !x.tax : !ART.f.tax) m.push("Steuer"); return m; };
function news(G) { const W = G.wk, added = new Set((W.d?.neu || []).map(x => x.j)); W.neu = [];
  G.rows.forEach((r, i) => { if (!r.checked || r.pid || r.amb || !(r.vk > 0) || r.made) return; const ed = r.ed?.done === "neu"; if (!ed && !artGwModOn(r) && !added.has(i)) return; if (!ed && K.gwSkipped(skipMap(), r)) return; r.wkAdd = added.has(i); W.neu.push(r); });
  const fresh = W.neu.filter(r => !r.lr); if (fresh.length) { const L = artGwListRows(fresh); artListSug({ rows: L }); fresh.forEach((r, i) => { r.lr = L[i]; r.nOn = artGwModOn(r) && !lrMiss(r).length; memNeu(W, r); }); } }
const neuList = G => (G.wk.neu || []).filter(r => !r.pid && !r.made && !edOpen(r) && (r.ed?.done === "neu" || !K.gwSkipped(skipMap(), r)));
const setSkip = (r, on, key) => setField("gwskip", on ? K.gwSkipKey(r) : key, on ? { ss: r.ss, ean: String(r.ean || r.eanVE || ""), name: r.lr?.name || r.name, at: Date.now(), by: staffName() || "" } : null);
const mayMake = () => { if (ART.gwImgRun) toast("Es werden gerade Bilder bei GW geholt. Bitte warten oder unten anhalten.", 5000); else if (!can("art")) toast("Dafür fehlt das Recht „Artikel anlegen“.", 5000); else return true; return false; };
// Zeilen mit fertigen Angaben (r.lr) in etron anlegen, nie gleich im Webshop: erst wenn alle Daten da sind
async function make(T, say) { const L = { src: "Games Workshop", rows: T.map(r => ({ ...r.lr, on: true, st: "", done: false })), checked: true, catOk: true, wk: true, onDraw: () => say(L.rows.filter(x => x.done).length) }, keep = ART.L, pub = ART.f.publish, im = ART.f.imgOn, ap = ART.f.app, oo = ART.f.oos, op = ART.f.opOn, res = []; let e0 = "", ok = 0;
  ART.L = L; Object.assign(ART.f, { publish: false, imgOn: true, app: false, oos: false, opOn: false });
  try { await artListGo(); } catch (e) { e0 = String(e.message || e); } finally { ART.L = keep; Object.assign(ART.f, { publish: pub, imgOn: im, app: ap, oos: oo, opOn: op }); }
  for (const [i, r] of T.entries()) { const x = L.rows[i]; r.lrSt = x.st; if (!x.done || !x.resId) { res.push(`${esc(r.lr.name)}: ${x.st || "nicht angelegt"}`); continue; } r.made = true; r.pid = x.resId; r.nOn = false; ok++; await setField("gwweb", x.resId, { name: r.lr.name, ss: r.ssBare, lang: r.lang || "", at: Date.now() }); if (/Nachbestellregel:/.test(x.st)) res.push(`${esc(r.lr.name)}: ${x.st}`);
    if (r.ed?.done === "neu") { const s = await setStop({ pid: r.ed.old.id, ss: r.ed.old.code, name: r.ed.old.name }, true); if (!s) res.push(`${esc(r.ed.old.name)}: „Nicht mehr nachbestellen“ hat nicht geklappt, bitte unten noch einmal setzen`); else r.ed.stopped = true; } }
  const good = !res.length && !e0; return { ok, good, html: `<span class="${good ? "ok" : "bad"}">${good ? "✓" : "⚠"} ${ok} von ${T.length} Artikeln angelegt.</span>${e0 ? " " + bad(e0) : ""}${res.length ? "<br>" + res.join("<br>") : ""}` }; }
async function createNew() { const G = ART.G, W = G.wk, T = neuList(G).filter(r => r.nOn && !lrMiss(r).length); if (!T.length || W.run || G.busy || ONE.busy || !mayMake()) return;
  const say = n => { W.run = `Lege neue Artikel an: ${n} von ${T.length}`; gwDraw(); }; G.busy = true; say(0); const m = await make(T, say); G.busy = false; W.run = ""; W.neuSt = m.html; dlog("INFO", `GW-Woche: ${m.ok} neue Artikel`); gwDraw(); }

// ---------- Artikel neu anlegen: SS-Code eintippen, genau dieser Artikel wird in etron geprüft und angelegt (Tommy, 29.12.: kommt öfter vor als eine Bestellung) ----------
const ONE = { q: "", r: null, why: "", busy: "", make: false, st: "", tok: 0, rows: null, bin: "" }, WAIT1 = "Bitte warten, der neue Artikel wird gerade angelegt.";
// Andere Liste geöffnet oder geschlossen: Treffer und laufende Prüfung aus der alten Liste verwerfen
export const gwOneReset = () => { ONE.tok++; clearTimeout(ONE.t); Object.assign(ONE, { r: null, why: "", st: "", busy: "" }); };
const oneGiven = r => ART.G?.rows?.find(x => (x.pid || x.made) && oneKey(x) === oneKey(r)); // im Wochenablauf schon angelegt oder verknüpft
const oneThere = (H, amb) => `<b>${amb ? "Dazu gibt es in etron schon mehrere Artikel:" : "Den Artikel gibt es schon in etron:"}</b><br>${H.map(x => `${esc(x.name)}${artLink(x.id)}${x.active === false ? ' <span class="bad">archiviert</span>' : ""}${x.why ? ` <span class="muted">(${esc(x.why)})</span>` : ""}`).join("<br>")}`;
const oneKey = r => { const s = K.gwSnap([r])[0]; return [s.ss, s.ean, s.pc].join("|"); };
// Gesucht wird in der offenen Liste, sonst in der gemerkten. Für die Trefferliste reicht deren schlanke Fassung.
const oneSrc = () => ART.G?.rows ? ART.G.rows.map(r => ({ k: r, ss: r.ss, name: r.name, ean: r.ean, eanVE: r.eanVE, mod: r.mod, vk: r.vk })) : (DB.cur?.rows || []).map(s => ({ k: s, ss: s.ss, name: s.n, ean: s.ean, mod: s.m, vk: s.vk }));
const flat = x => K.ssBase(x).replace(/[^A-Z0-9]/g, "");
function oneHits() { if (!ONE.q.trim()) return []; const A = oneSrc().filter(r => K.gwFind(ONE.q, r)), ex = A.filter(r => flat(r.ss) === flat(ONE.q)); return ex.length ? ex : A; }
// Ganze Zeilen (Preise, Steuer, Kategorie) stehen nur in der Excel: bei Bedarf einmal aus der Dropbox lesen, ohne den Wochenablauf zu starten
async function oneRows() { if (ART.G?.rows) return ART.G.rows; const c = DB.cur; if (ONE.rows && ONE.bin === c?.bin) return ONE.rows; if (!c?.bin || !S.provider.readBin) throw new Error("Die gemerkte GW-Liste liegt nicht als Excel vor. Bitte die Datei noch einmal hochladen.");
  const x = await gwReadXlsx(await S.provider.readBin(`${DIR}/${c.bin}`)); if (!x) throw new Error("Die gemerkte GW-Liste ist nicht lesbar. Bitte noch einmal hochladen."); if (ART.G?.rows) return ART.G.rows;
  gwLoad(x.gw, c.file || c.bin, null); ONE.rows = ART.G.rows; ONE.bin = c.bin; ART.G = null; return ONE.rows; }
// Liegt in etron noch die alte Auflage? Gleicher SS-Code mit anderer EAN oder sehr ähnlicher Name bei einem GW-Artikel, der in der Liste fehlt
async function oneOld(r, rows) { const g = ART.G?.rows?.find(x => oneKey(x) === oneKey(r)); if (g?.ed && g.ed.done !== "anders") return { f: g.ed.f, old: g.ed.old };
  const c = (r.eanCand || []).find(c => !rows.some(x => String(x.ean || "") === c.barcode)); if (c) { const o = (await etronCall("art_prices", { dry: true, supplier: ART.f.supplier, items: [{ id: c.id }] })).rows?.[0]; return { f: [["EAN", c.barcode, r.ean]], old: { id: c.id, name: c.name, code: r.ss, qty: o?.stock || 0 } }; }
  if (g?.checked) return null; const a = await etronCall("asm_prices", { supplier: ART.f.supplier, skus: rows.map(x => x.supcode).filter(Boolean).slice(0, 3000), eans: rows.map(x => x.ean).filter(Boolean).slice(0, 3000), hf: artMap().herst || "", otherIds: true });
  const codes = new Set(rows.map(x => K.ssBase(x.ss))), eans = new Set(rows.flatMap(x => [x.ean, x.eanVE]).filter(Boolean).map(String)), L = (a.other || []).filter(o => o.id && !codes.has(K.ssBase(o.code)) && !eans.has(String(o.ean || ""))); paPair(L, [{ name: r.name, alt: "" }]);
  const o = L.filter(o => o.sug === 0 && (+o.qty > 0 || artGwModOn(r)))[0]; return o ? { f: [["SS-Code", o.code, r.ss], ...(o.ean && r.ean && !gwPackRow(r) && o.ean !== r.ean ? [["EAN", o.ean, r.ean]] : [])], old: { id: o.id, name: o.name, code: o.code, qty: +o.qty || 0 } } : null; }
async function onePick(k) { if (ONE.make || wk()?.run || ART.G?.busy) return; const tok = ++ONE.tok, key = "n" in k ? [k.ss, k.ean, k.pc].join("|") : oneKey(k), stop = () => tok !== ONE.tok; Object.assign(ONE, { r: null, why: "", st: "", busy: "Öffne die GW-Liste" }); gwDraw();
  try { await prep(); if (stop()) return; const rows = await oneRows(); if (stop()) return; const src = rows.find(r => oneKey(r) === key); if (!src) throw new Error("Zeile in der GW-Liste nicht gefunden."); if (!(src.vk > 0)) throw new Error("Der Artikel steht ohne Preis in der GW-Liste.");
    const g = oneGiven(src); if (g && (g.made || g.linked)) { ONE.why = oneThere([{ name: g.lr?.name || g.pv?.name || g.name, id: g.pid }]); ONE.busy = ""; return gwDraw(); }
    ONE.busy = "Prüfe, ob es den Artikel in etron schon gibt"; gwDraw(); const r = { ...src, ed: null, made: false, pid: null, lr: null, nOn: true, wkE: false, wkP: false }, H = gwHit(r, (await artDupes([r], { keepArch: true }))[0]); if (stop()) return;
    // gleicher SS-Code ohne Sprachzusatz, aber andere EAN: liegt die alte Schachtel noch im Lager, ist es eine neue Auflage und kein vorhandener Artikel
    let alt = null, eanNote = ""; const h0 = H[0], bc = String(h0?.barcode || ""); if (r.pid && !r.viaEan && r.qty === 1 && r.ean && bc && bc !== String(r.ean)) { const o = (await etronCall("art_prices", { dry: true, supplier: ART.f.supplier, items: [{ id: h0.id }] })).rows?.[0]; if (stop()) return;
      if (o?.stock > 0) { alt = { f: [["EAN", bc, r.ean]], old: { id: h0.id, name: h0.name, code: r.ss, qty: o.stock }, same: true }; r.pid = null; } else eanNote = `<br>GW hat die EAN geändert: <span class="mono">${esc(bc)} → ${esc(r.ean)}</span>. Übernehmen geht im Wochenablauf bei „Änderungen in etron“.`; }
    if (r.pid || r.amb) ONE.why = oneThere(H, r.amb) + eanNote;
    else { const o = alt || await oneOld(r, rows); if (stop()) return; if (o) r.ed = { ...o, r, done: "" }; const L = artGwListRows([r]); artListSug({ rows: L }); r.lr = L[0]; ONE.r = r; } }
  catch (e) { if (stop()) return; ONE.why = bad(e); dlog("WARN", "GW-Einzelanlage: " + (e.message || e)); }
  ONE.busy = ""; gwDraw(); }
const artHardNew = (H, r) => H.filter(x => x.id !== r.ed?.old?.id); // die alte Auflage selbst zählt nicht
async function oneGo() { const r = ONE.r, G = ART.G; if (!r || ONE.busy || ONE.make || G?.busy || G?.wk?.run || edOpen(r) || lrMiss(r).length || !mayMake()) return;
  ONE.make = true; ONE.busy = "Lege den Artikel an"; if (G) G.busy = true; gwDraw(); let m, there = "";
  try { const g = oneGiven(r), z = { ...r, ean: r.lr.ean || r.ean }, H = g && (g.made || g.linked) ? [{ name: g.lr?.name || g.pv?.name || g.name, id: g.pid }] : artHardNew(gwHit(z, (await artDupes([z], { keepArch: true }))[0]), r); // seit der Suche schon angelegt?
    if (H.length) { there = oneThere(H, H.length > 1); m = { ok: 0, good: false, html: "" }; } else m = await make([r], () => gwDraw()); } catch (e) { m = { ok: 0, good: false, html: bad(e) }; } ONE.make = false; ONE.busy = ""; if (G) G.busy = false;
  if (r.made) { const g = ART.G?.rows?.find(x => oneKey(x) === oneKey(r)); if (g) { g.made = true; g.pid = r.pid; g.nOn = false; if (g.ed) g.ed.done = r.ed?.done || "anders"; } Object.assign(ONE, { r: null, q: "" }); ONE.st = `${m.good ? `<span class="ok">✓ Angelegt:</span> <b>${esc(r.lr.name)}</b>` : m.html}${artLink(r.pid)}<br><span class="muted">Noch nicht im Webshop. Du kannst gleich den nächsten SS-Code eintippen.</span>`; } else if (there) Object.assign(ONE, { r: null, st: "", why: there }); else ONE.st = m.html;
  dlog("INFO", `GW-Einzelanlage: ${m.ok} angelegt`); gwDraw(); if (r.made) $("#gww-1q")?.focus({ preventScroll: true }); }

// ---------- Nicht mehr nachbestellen ----------
async function setStop(a, on) { const k = String(a.pid), cur = gwFields("gwstop")[k] || {};
  try { const r = await etronCall("gw_stop", { pid: a.pid, on, ops: cur.ops || [] });
    if (!await setField("gwstop", k, on ? { ss: a.ss || "", name: a.name || "", ...cur, at: Date.now(), by: staffName() || "", stop: true, ops: [...new Set([...(cur.ops || []), ...(r.ops || [])])] } : null)) { if (on && r.ops?.length) await etronCall("gw_stop", { pid: a.pid, on: false, ops: r.ops }).catch(() => { }); return false; } return true; }
  catch (e) { toast("Nicht geklappt: " + (e.message || e), 7000); return false; } }

// ---------- Bestellung ----------
const sig = C => C ? JSON.stringify([C.L.map(e => [e.pid, e.ord, e.rfq, e.back, e.custNeed]), C.miss.map(m => [m.pid, m.rfq, m.cust])]) : "";
const plan = () => { const G = ART.G, C = artGwOrdCalc(); if (!C) return null; const P = artGwPoPlan(C), w = String(G.wk.po || ""); if (w && P.tg.some(t => String(t.id) === w)) P.po = w; for (const x of P.red) x.on = x.e.stop || !!x.e.man; return { C, P }; };
async function order(skipPlan) { const G = ART.G, W = G.wk; if (W.run || G.busy) return; W.ordErr = ""; W.fin = ""; W.t0 = Date.now(); W.ordStage = "";
  try { if (!skipPlan) { W.plan = ""; W.run = "planer"; gwDraw(); const c = await VK_CTX.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle)."); await runPlaner(VK_CTX, c); W.plan = "ok"; W.planAt = Date.now(); } else W.plan = "ohne"; }
  catch (e) { W.run = ""; W.ordErr = String(e.message || e); dlog("WARN", "GW-Woche: Planer " + W.ordErr); return gwDraw(); }
  W.run = "Lese Anfragen, Rückstand und Kundenaufträge aus etron"; gwDraw(); const ok = await gwFetchOrd(gwDraw); W.run = ""; if (ok) { W.ordStage = "da"; if (ART.G.ord?.soErr || ART.G.ord?.mvErr) W.ordWarn = [G.ord.soErr && "Kundenaufträge", G.ord.mvErr && "Rückstand"].filter(Boolean).join(" und ") + " konnten nicht gelesen werden. Der Vorschlag ist dadurch unvollständig."; else W.ordWarn = ""; } else W.ordErr = String(G.ordSt || "etron nicht lesbar").replace(/<[^>]*>/g, ""); gwDraw(); }
// Ein Klick: frisch prüfen, in etron eintragen, Excel für GW herunterladen
async function finish() { const G = ART.G, W = G.wk; if (W.run || G.busy) return; const was = sig(artGwOrdCalc()); W.run = "Prüfe noch einmal mit etron"; gwDraw();
  const ok = await gwFetchOrd(gwDraw); if (!ok) { W.run = ""; W.fin = bad("etron nicht lesbar, nichts eingetragen."); return gwDraw(); }
  if (sig(artGwOrdCalc()) !== was) { W.run = ""; W.fin = '<span class="bad">In etron hat sich seit dem Vorschlag etwas geändert. Der Vorschlag ist jetzt aktuell, bitte kurz ansehen und noch einmal klicken.</span>'; return gwDraw(); }
  const X = plan(), P = X.P, work = P.add.length || P.red.some(x => x.on); let good = true;
  if (work) { W.run = "Trage die Mengen in etron ein"; G.poPrev = P; good = await gwPoGo(gwDraw); } const txt = work ? String(G.ordSt || "").split("<br>")[0] : '<span class="ok">✓ In etron stand schon alles richtig.</span>'; W.run = "";
  if (!good) { W.fin = txt + '<br>Die Excel wurde deshalb noch nicht heruntergeladen. Bitte prüfen und noch einmal klicken.'; return gwDraw(); }
  const dl = await gwOrdDownload(X.C); W.fin = txt + (dl ? "<br>Die Excel für GW ist heruntergeladen. Bitte die Anfrage in etron bestätigen und die Excel an GW schicken." : '<br><span class="bad">Die Excel konnte nicht erstellt werden.</span>'); W.ordStage = "fertig"; gwDraw(); }

// ---------- Webshop ----------
async function web(pub) { const G = ART, ids = Object.keys(webMap()).map(Number); if (!ids.length || G.gwWebBusy) return; G.gwWebBusy = true; gwDraw();
  try { const r = await etronCall("gw_web", { ids, pub: pub || [], map: artMap() }); G.gwWeb = r.rows || []; for (const x of G.gwWeb) if (x.pub || x.gone) await setField("gwweb", x.id, null); G.gwWebErr = ""; }
  catch (e) { G.gwWebErr = String(e.message || e); } G.gwWebBusy = false; gwDraw(); }

// Fehlende Bilder der neuen Artikel im GW-Portal holen; sperrt GW die Suche, wartet die App und macht dann weiter
const noImg = () => { const m = webMap(); return (ART.gwWeb || []).filter(r => !r.pub && r.miss.includes("Bild") && m[r.id]?.ss && !m[r.id].imgNo && !(ART.gwAsk || []).some(a => a.pid === r.id)); };
async function webImgs() { const A = ART; if (A.gwImgRun) return; if (A.G?.busy || A.G?.wk?.run || ONE.make) return toast("Bitte warten, bis der laufende Schritt fertig ist.", 4000); const T = noImg(), m = webMap(), run = A.gwImgRun = { st: "", stop: false }; let ok = 0; const bad = [];
  for (const [i, r] of T.entries()) { if (run.stop) break; const say = t => { run.st = `${t || "Suche Bild"}: ${r.name} (${i + 1} von ${T.length})`; gwDraw(); }; say(); const x = m[r.id];
    const img = await artGwImage(x.ss + (x.lang ? "|" + x.lang : ""), { wait: true, say, stopped: () => run.stop }); if (run.stop) break;
    if (!img) { bad.push(`${r.name}: ${A.imgInfo?.none ? "bei GW kein Bild" : A.imgErr}`); if (A.imgInfo?.login || A.imgInfo?.limited || /1\.68/.test(A.imgErr)) break; continue; }
    if (A.imgInfo?.other) { artGwImgAsk({ pid: r.id, name: r.name, ss: x.ss, lang: x.lang, title: A.imgInfo.title, img, old: false }); continue; }
    try { await etronCall("art_update", { id: r.id, image: img, imgReplace: false, map: artMap() }); ok++; } catch (e) { bad.push(`${r.name}: ${e.message || e}`); } }
  A.gwImgSt = `<span class="${bad.length ? "bad" : "ok"}">${ok} Bild${ok === 1 ? "" : "er"} eingetragen.${run.stop ? " Angehalten." : ""}${bad.length ? " " + esc(bad.slice(0, 5).join(" · ")) : ""}</span>`; A.gwImgRun = null; gwDraw(); if (ok) web(); }

// ---------- Anzeige ----------
const box = (n, t, body, o = {}) => `<section class="panel gww" id="gww-${o.id || n}"><h2>${n ? `<span class="gwwn">${n}</span> ` : ""}${t}</h2>${body}</section>`;
const arrow = (a, b) => `<span class="muted">${a}</span> → <b>${b}</b>`;
const numTxt = f => f.map(([k, a, b]) => `<div>${esc(k)}: <span class="mono">${arrow(esc(a || "–"), esc(b || "–"))}</span></div>`).join("");
const tab = (head, rows, h = "45vh", id = "") => `<div class="tablebox scroll" ${id ? `id="${id}"` : ""} style="max-height:${h}"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;

function startHtml() { const c = DB.cur, old = c && K.gwOld(c.at), a = c && K.gwAge(c.at), dis = DB.loading ? "disabled" : "";
  return box("", "GW-Bestellung der Woche", `${DB.cur === undefined ? '<p class="muted">… suche die letzte GW-Liste</p>' : c ? old ? `<div class="note"><b>Bitte zuerst die neue GW-Liste hochladen.</b> Die letzte ist vom ${day(c.at)} und damit ${a} Tage alt.</div>` : `<p>Die letzte GW-Liste ist vom <b>${day(c.at)}</b>${c.by ? ` (hochgeladen von ${esc(c.by)})` : ""}. Gibt es schon eine neue, lade sie hoch.</p>` : '<p>Lade die GW-Liste dieser Woche hoch. Alles Weitere macht die App.</p>'}
    ${DB.err ? `<p class="bad">${esc(DB.err)}</p>` : ""}${DB.loading ? '<p class="muted">… öffne die gemerkte Liste</p>' : ""}
    <div class="row" style="gap:12px;flex-wrap:wrap;align-items:center"><label class="gwwup">Neue GW-Liste hochladen <input type="file" id="gww-file" accept=".xlsx,.xlsm,.xls" ${dis}></label>${c && c.bin ? `<button type="button" id="gww-use" ${dis}>${old ? "Trotzdem mit der alten Liste arbeiten" : `Mit der Liste vom ${day(c.at)} arbeiten`}</button>` : ""}</div>${extOld() ? `<p class="muted">Für den grünen Knopf in etron braucht dieser PC die Erweiterung ${EXT_GW}: <a href="download/erweiterung-${EXT_GW}.zip" download>herunterladen</a>. Diese Seite geht auch ohne.</p>` : ""}`) + webHtml() + exclHtml() + advBtn(); } // darüber steht immer „Artikel neu anlegen“
const advBtn = () => `<p><button type="button" class="sm" id="gww-adv">${ART.gwAdv ? "Einzelne Schritte ausblenden" : "Einzelne Schritte und Einstellungen"}</button></p>`;

function diffHtml(G) { const W = G.wk, d = W.d; if (!d) return box(2, "Update zur Vorwoche", '<p class="muted">Es gibt noch keine ältere Liste zum Vergleichen. Ab der nächsten Woche steht hier, was sich geändert hat.</p>', { id: 1 });
  const L = (t, A, f, k) => `<details class="gwsec" data-gwwd="${k}" ${W.open?.[k] ?? (A.length > 0 && A.length <= 15) ? "open" : ""}><summary><b>${A.length}</b> ${t}</summary>${A.length ? tab(["Artikel", "SS-Code", ""], A.slice(0, 300).map(f), "35vh") : ""}${A.length > 300 ? `<p class="muted">… nur die ersten 300 angezeigt.</p>` : ""}</details>`, row = (r, x) => `<tr><td>${esc(r.n)}</td><td class="mono">${esc(r.ss)}</td><td>${x}</td></tr>`;
  return box(2, "Update zur Vorwoche", `<p class="muted">Verglichen mit der Liste vom ${day(W.base.at)}.</p>
    ${L("neu in euren Modulen", d.modNeu, x => row(x.r, x.ganz ? "neu in der Liste" : `war ${x.von ? "Modul " + esc(x.von) : "in keinem Modul"}, jetzt ${esc(x.r.m)}`), "d1")}
    ${L("aus euren Modulen verschwunden", d.modWeg, x => row(x.r, x.ganz ? "nicht mehr in der Liste" : `war ${esc(x.von)}, jetzt ${x.r.m ? esc(x.r.m) : "in keinem Modul"}`), "d2")}
    ${L("mit geänderten Nummern", d.num, x => row(x.r, numTxt(x.f) + (x.guess ? '<div class="muted">nur über den Namen erkannt</div>' : "")), "d3")}
    <p class="muted">Insgesamt ${d.neu.length} Artikel neu in der Liste, ${d.weg.length} nicht mehr dabei.</p>`, { id: 1 }); }

function edsHtml(G) { const W = G.wk, A = W.eds || []; if (!A.length) return ""; const dis = W.run ? "disabled" : "", open = A.filter(e => !e.done).length;
  const res = { neu: e => e.stopped ? "neuer Artikel angelegt, alter wird abverkauft" : "neuer Artikel (ganz oben zum Anlegen), alter wird abverkauft", nr: () => "nur die Nummer ändern (unten bei „Änderungen“)", anders: () => "nicht derselbe Artikel" };
  return box("!", `Neue Auflage? <span class="muted">${open ? `${open} offen` : "alle entschieden"}</span>`, `<p>GW führt diese Artikel mit neuen Nummern. Liegt noch die alte Schachtel im Lager, ändert die App nichts von selbst.</p>
    ${tab(["Artikel in etron", "Lager", "Was GW geändert hat", "Was soll passieren?"], A.map((e, i) => `<tr><td>${esc(e.old.name)}${artLink(e.old.id)}${e.kind === "name" ? `<div class="muted">GW-Liste: ${esc(e.r.name)} (nur ähnlicher Name)</div>` : ""}</td><td><b class="${e.old.qty > 0 ? "bad" : ""}">${e.old.qty}</b></td><td>${numTxt(e.f)}</td>
      <td>${e.done ? `<span class="ok">✓ ${res[e.done](e)}</span>${e.done === "anders" ? ` <button type="button" class="sm" data-gwed="${i}|" ${dis}>ändern</button>` : ""}` : `<div class="row" style="gap:6px;flex-wrap:wrap">${e.r.viaEan && e.kind === "gleich" ? "" : `<button type="button" class="${e.old.qty > 0 ? "pri" : ""}" data-gwed="${i}|neu" ${dis}>Neuen Artikel anlegen, alten abverkaufen</button>`}<button type="button" data-gwed="${i}|nr" ${dis}>Nur die Nummer ändern</button>${e.r.viaEan && e.kind === "gleich" ? '<span class="muted">gleiche EAN, also dieselbe Schachtel</span>' : ""}${e.kind !== "gleich" ? `<button type="button" data-gwed="${i}|anders" ${dis}>Nicht derselbe Artikel</button>` : ""}</div>`}</td></tr>`), "50vh", "gww-edt")}`, { id: "ed" }); }

function chHtml(G) { const W = G.wk, M = chRows(G, MAIN), X = chRows(G, EXTRA), T = todoRows(G).length, dis = W.run ? "disabled" : "";
  const cell = (r, k) => { if (!has(r, k)) return ""; const [a, b] = oldNew(r, k), on = W.pick.get(r)?.has(k); return `<label class="gwwf"><input type="checkbox" data-gwf="${G.rows.indexOf(r)}|${k}" ${on ? "checked" : ""} ${dis || (may(k) ? "" : "disabled")}> <span>${k === "SS" || k === "EAN" ? `<span class="mono">${arrow(a, b)}</span>` : a ? arrow(a, b) : b}</span></label>`; };
  const list = (A, ks, id) => { const use = ks.filter(k => A.some(r => has(r, k))); return tab(["Artikel", "Lager", ...use.map(k => `<label class="gwwf"><input type="checkbox" data-gwfa="${k}" ${A.filter(r => has(r, k)).every(r => W.pick.get(r)?.has(k)) ? "checked" : ""} ${dis || (may(k) ? "" : "disabled")} aria-label="${FIELDS.find(f => f[0] === k)[1]} bei allen"> ${FIELDS.find(f => f[0] === k)[1]}</label>`)], A.slice(0, W.show).map(r => `<tr><td>${esc(r.pv.name)}${artLink(r.pid)} <span class="mono muted">${esc(r.ss)}</span>${r.pv.active === false ? ' <span class="bad">archiviert</span>' : ""}${r.err ? `<div class="bad">${esc(r.err)}</div>` : ""}</td><td>${r.pv.stock}</td>${use.map(k => `<td>${cell(r, k)}</td>`).join("")}</tr>`), "55vh", id) + (A.length > W.show ? `<p class="muted">${W.show} von ${A.length} angezeigt. Angehakt sind trotzdem alle, siehe Knopf. <button type="button" class="sm" data-gwwmore>mehr anzeigen</button></p>` : ""); };
  return box(3, `Änderungen in etron <span class="muted">${M.length} Artikel</span>`, `${W.chSt ? `<div class="note">${W.chSt}</div>` : ""}<p class="muted">Links der Wert in etron, rechts der aus der GW-Liste. Übernommen wird nur, was angehakt ist.${can("preis") ? "" : " EK und VK siehst du nur: dafür fehlt das Recht „Preise ändern“."}</p>
    ${M.length ? list(M, MAIN, "gww-cht") : '<p class="ok">✓ Preise und Nummern in etron stimmen mit der Liste überein.</p>'}
    ${X.length ? `<details class="gwsec" data-gwwd="x" ${W.open?.x ? "open" : ""}><summary>${X.length} Artikel mit anderem Namen oder anderer Packungsgröße <span class="muted">(nicht angehakt)</span></summary><p class="muted">GW schreibt Namen groß, ohne Umlaute und teils abgekürzt, deshalb bleibt euer Name. Die Packungsgröße steht in etron als Mindestmenge beim Einkauf.</p>${W.open?.x ? list(X, EXTRA, "gww-cht2") : ""}</details>` : ""}
    <div class="row"><button type="button" class="pri" id="gww-ch" ${dis || !T ? "disabled" : ""}>${T} Artikel in etron ändern</button></div>`, { id: 2 }); }

const pubOpts = x => (ART.lists?.pub || []).filter(p => /games\s*workshop|warhammer/i.test(p.name)).map(p => `<option value="${p.id}" ${String(p.id) === String(x.pub) ? "selected" : ""}>${esc(p.name)}</option>`).join("");
// Name, Preise und „Fehlt noch“ einer neuen Zeile; i = Zeilennummer oder „one“ (Einzelanlage)
function neuCells(r, i, dis) { const x = r.lr, m = lrMiss(r), mg = artGwMarge({ ...r, vk: x.vk, ek: x.ek });
  return `<td><input data-gwnf="${i}|name" id="gwnf-${i}-name" value="${esc(x.name)}" aria-label="Name" style="width:100%;min-width:260px" ${dis}><div class="muted"><span class="mono">${esc(r.ss)}</span>${r.mod ? ` · Modul ${esc(r.mod)}${artGwModOn(r) ? "" : " (nicht gewählt)"}` : " · kein Modul"}${r.wkAdd ? " · neu seit letzter Liste" : ""}${r.ed?.done === "neu" ? " · neue Auflage" : ""}</div></td><td>${f2(x.ek)}</td><td>${f2(x.vk)}</td><td>${mg == null ? "–" : Math.round(mg * 100) + " %"}</td>
      <td>${m.includes("EAN") || r.wkE ? `<label>EAN <input data-gwnf="${i}|ean" id="gwnf-${i}-ean" value="${esc(x.ean || "")}" inputmode="numeric" style="width:10em" ${dis}></label> ` : ""}${m.includes("Webshop-Kategorie") || r.wkP ? `<label>Webshop <select data-gwnf="${i}|pub" id="gwnf-${i}-pub" style="max-width:16em" ${dis}><option value="">– wählen –</option>${pubOpts(x)}</select></label> ` : ""}${m.filter(y => y !== "EAN" && y !== "Webshop-Kategorie").map(y => `<span class="bad">${esc(y)}</span>`).join(", ")}${m.length ? "" : '<span class="ok">✓ alles da</span>'}</td>`; }
const NEUH = ["Artikel", "EK", "VK", "Marge", "Fehlt noch"];

function oneHtml() { const G = ART.G, W = G?.wk, c = DB.cur, has = !!G?.rows || !!c?.rows, art = can("art"), wait = !!W?.run || !!G?.busy && !ONE.make || DB.loading, dis = wait || ONE.make ? "disabled" : "", r = ONE.r, H = ONE.q.trim() && !r && !ONE.busy && !ONE.why ? oneHits() : [], miss = r ? lrMiss(r) : [];
  let b = "";
  if (ONE.busy) b = `<div class="note" role="status">⏳ ${esc(ONE.busy)}</div>`;
  if (r) { const e = r.ed; b += `${e ? `<div class="note${e.done ? "" : " bad"}"><b>Ist das die neue Auflage von diesem Artikel?</b><br>${esc(e.old.name)}${artLink(e.old.id)}, Lager <b>${e.old.qty}</b>${numTxt(e.f)}<div class="row" style="gap:8px;margin-top:8px">${[["neu", "Ja, alte nur noch abverkaufen"], ...(e.same ? [] : [["anders", "Nein, anderer Artikel"]])].map(([h, t]) => `<button type="button" class="sm ${e.done === h ? "pri" : ""}" data-gw1e="${h}" aria-pressed="${e.done === h}" ${dis}>${t}</button>`).join("")}</div><div class="muted">Soll nur die Nummer geändert werden, geht das im Wochenablauf bei „Neue Auflage?“.</div></div>` : ""}${K.gwSkipped(skipMap(), r) ? '<p class="muted">Dieser Artikel steht unten bei „Ausgeschlossen“ (nicht aufnehmen).</p>' : ""}
    ${tab(NEUH, [`<tr>${neuCells(r, "one", dis)}</tr>`], "none")}<p class="muted">${artGwMinQ(r) > 0 ? `Wird mit Mindestbestand ${artGwMinQ(r)} angelegt, weil das Modul gewählt ist.` : "Wird ohne Mindestbestand angelegt."} Noch nicht im Webshop.</p>
    <div class="row"><button type="button" class="pri" id="gww-1go" ${dis || ONE.busy || !art || miss.length || edOpen(r) ? "disabled" : ""}>Diesen Artikel anlegen</button></div>`; }
  else if (ONE.why) b = `<div class="note">${ONE.why}</div>`;
  else if (ONE.q.trim() && !ONE.busy) b = H.length ? tab(["Artikel", "SS-Code", "VK", "Modul", ""], H.slice(0, 12).map((x, i) => `<tr><td>${esc(x.name)}</td><td class="mono">${esc(x.ss)}</td><td>${f2(x.vk)}</td><td>${esc(x.mod || "–")}</td><td><button type="button" class="sm" data-gw1="${i}" ${dis}>Auswählen</button></td></tr>`), "none") + (H.length > 12 ? `<p class="muted">12 von ${H.length} Treffern. Tippe den SS-Code weiter.</p>` : "") : `<div class="note">Steht nicht in der GW-Liste${G || !c ? "" : ` vom ${day(c.at)}`}. ${G || !c ? "" : "Gibt es schon eine neuere, lade sie unten hoch."}</div>`;
  return box("", "Artikel neu anlegen", `${art ? "" : '<p class="note">Zum Anlegen fehlt das Recht „Artikel anlegen“. Tommy kann es unter Einstellungen → Mitarbeiter freischalten.</p>'}
    ${has ? `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0"><label for="gww-1q"><b>SS-Code</b></label><input type="search" id="gww-1q" value="${esc(ONE.q)}" placeholder="z. B. 48-30" autocomplete="off" style="width:min(16em,100%);font-size:18px" ${dis}>${ONE.q ? `<button type="button" class="sm" id="gww-1x" ${dis}>Leeren</button>` : ""}<span class="muted">${wait ? "Geht wieder, sobald der laufende Schritt fertig ist." : `Name oder EAN gehen auch.${G ? "" : ` GW-Liste vom ${day(c.at)}.`}`}</span></div>` : `<p class="muted">${DB.cur === undefined ? "… suche die letzte GW-Liste" : "Lade zuerst unten die GW-Liste hoch, daraus kommen Name, Preise und EAN."}</p>`}
    ${ONE.st ? `<div class="note" role="status">${ONE.st}</div>` : ""}${b}${W?.stage === "bereit" ? neuHtml(G) : ""}`, { id: 3 }); }

function neuHtml(G) { const W = G.wk, A = neuList(G), dis = W.run || ONE.busy ? "disabled" : "", ready = A.filter(r => r.nOn && !lrMiss(r).length).length, art = can("art"), st = W.neuSt ? `<div class="note">${W.neuSt}</div>` : ""; if (!A.length) return st + '<p class="ok">✓ Aus der neuen Liste ist nichts mehr anzulegen.</p>';
  return `${st}<details class="gwsec" data-gwwd="neu" ${neuOpen(W, A) ? "open" : ""}><summary><b>${A.length}</b> neue Artikel aus der Liste vom ${day(W.at)}</summary><p class="muted">Aus euren Modulen und neu seit der letzten Liste. Vollständige Modul-Artikel sind angehakt. Angelegt werden sie ohne Webshop-Freigabe.</p>
    ${tab(["", ...NEUH, ""], A.slice(0, W.show).map(r => { const i = G.rows.indexOf(r), m = lrMiss(r); return `<tr><td><input type="checkbox" data-gwna="${i}" aria-label="${esc(r.lr.name)} anlegen" ${r.nOn && !m.length ? "checked" : ""} ${dis || (m.length || !art ? "disabled" : "")}></td>
      ${neuCells(r, i, dis)}<td><button type="button" class="sm" data-gwskip="${i}" ${dis}>Nicht aufnehmen</button></td></tr>`; }), "55vh", "gww-neut")}${A.length > W.show ? `<p class="muted">${W.show} von ${A.length} angezeigt. <button type="button" class="sm" data-gwwmore>mehr anzeigen</button></p>` : ""}
    <div class="row"><button type="button" class="pri" id="gww-neu" ${dis || !ready || !art ? "disabled" : ""}>${ready} angehakte Artikel anlegen</button></div></details>`; }
const neuOpen = (W, A) => W.open?.neu ?? (W.open = { ...W.open, neu: A.length <= 15 }).neu; // lange Listen bleiben zu, einmal entschieden

function ordHtml(G) { const W = G.wk, dis = W.run ? "disabled" : ""; let b = "";
  if (W.run === "planer") b = `<div class="note" role="status" style="font-size:16px"><b>⏳ Der etron-Planer läuft (<span id="gww-sec">0:00</span>)</b><br>Er sucht alles, was nachbestellt werden muss. Bitte dieses Fenster offen lassen.</div>`;
  else if (W.ordErr) b = `<div class="note bad"><b>${W.plan === "" ? "Der etron-Planer ist nicht durchgelaufen." : "Die Bestellung konnte nicht gelesen werden."}</b> Artikel, die heute verkauft wurden, können fehlen.<br><span class="muted">${esc(W.ordErr)}</span><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="pri" id="gww-ord" ${dis}>Noch einmal versuchen</button>${W.plan === "" ? `<button type="button" id="gww-ordx" ${dis}>Ohne Planer weitermachen</button>` : ""}</div></div>`;
  else if (!W.ordStage) b = `<p>Startet den etron-Planer und zeigt dann, was bei GW bestellt werden soll.${neuList(G).some(r => r.nOn && !lrMiss(r).length) ? " <b>Oben sind noch neue Artikel angehakt.</b> Lege sie zuerst an, damit sie gleich dabei sind." : ""}${todoRows(G).some(r => W.pick.get(r)?.has("MIN") && has(r, "MIN")) ? " <b>Unten sind noch Änderungen beim Mindestbestand angehakt.</b> Übernimm sie zuerst, damit der Planer damit rechnet." : ""}</p><div class="row"><button type="button" class="pri" id="gww-ord" ${dis}>Bestellvorschlag holen</button></div>`;
  if (W.ordStage && !W.ordErr && G.ord) { const { C, P } = plan(), L = C.L.filter(e => e.ord > 0 || e.rfq || e.back || e.custNeed || e.man), n = L.filter(e => e.ord > 0), red = P.red.filter(x => x.on), sum = n.reduce((s, e) => s + e.ord * e.q * (e.r.ek || 0), 0), un = C.miss.filter(m => !m.stop && (m.rfq || m.cust)), wait = n.filter(e => edOpen(e.r));
    b += `${W.plan === "ok" ? `<p class="ok">✓ Planer fertig um ${new Date(W.planAt).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })}</p>` : W.plan === "ohne" ? '<p class="bad">Ohne Planer gelesen: Artikel von heute können fehlen.</p>' : ""}${W.ordWarn ? `<div class="note bad">${esc(W.ordWarn)}</div>` : ""}${W.fin ? `<div class="note" role="status">${W.fin}</div>` : ""}
    <p><b>${n.length} Artikel, ${n.reduce((s, e) => s + e.ord, 0)} Packungen</b>, Einkauf ca. ${f2(sum)} netto</p>
    ${L.length ? tab(["Artikel", "Packungen", "Warum", ""], L.map(e => `<tr${e.ord > 0 ? "" : ' class="dim"'}><td>${esc(e.r.name)}${artLink(e.pid)} <span class="mono muted">${esc(e.r.ss)}</span></td><td style="white-space:nowrap"><input data-gwq="${esc(gwManKey(e.r))}" id="gwq-${e.pid}" value="${e.ord}" inputmode="numeric" style="width:4em" aria-label="Packungen ${esc(e.r.name)}" ${dis}> <span class="muted">${e.q > 1 ? "à " + e.q : ""}</span>${e.man ? ` <button type="button" class="sm" data-gwqr="${esc(gwManKey(e.r))}" title="Zurück auf den Vorschlag (${e.auto})" ${dis}>↺</button>` : ""}</td>
      <td>${esc(gwArWhy({ rfq: e.stop ? 0 : e.rfq, pos: [...e.pos], back: e.stop ? 0 : e.back, need: e.stop ? K.gwStopNeed(e) : e.custNeed, sos: [...e.sos], man: e.man, auto: e.auto }))}${e.stop ? '<div class="bad">nicht mehr nachbestellen</div>' : ""}${edOpen(e.r) ? '<div class="bad">Neue Auflage? Bitte zuerst weiter unten entscheiden.</div>' : ""}</td><td>${e.stop ? `<button type="button" class="sm" data-gwst="${e.pid}|0" ${dis}>zurücknehmen</button>` : `<button type="button" class="sm" data-gwst="${e.pid}|1" ${dis}>Nicht mehr nachbestellen</button>`}</td></tr>`), "60vh", "gww-ordt") : '<p class="ok">✓ Es ist nichts zu bestellen.</p>'}
    ${un.length ? `<p class="bad">Nicht in der GW-Liste, bitte selbst klären: ${un.map(m => `${esc(m.pname)} (${[m.rfq ? m.rfq + " Stk. in der Anfrage" : "", m.cust ? m.cust + " Stk. Kundenauftrag" : ""].filter(Boolean).join(", ")})`).join(" · ")}</p>` : ""}
    <p class="muted">In etron wird eingetragen: ${P.add.length ? `${P.add.length} dazu (${P.add.slice(0, 6).map(a => `${esc(a.e.r.name)} ${a.qty} Stk.`).join(", ")}${P.add.length > 6 ? " …" : ""})` : "nichts dazu"}${red.length ? `, ${red.length} gekürzt oder gelöscht (${red.slice(0, 6).map(x => esc(x.e.r.name) + ": " + esc(x.lab)).join(", ")}${red.length > 6 ? " …" : ""})` : ""}. ${P.po ? `Ziel ist ${esc(P.tg.find(t => String(t.id) === P.po)?.name || "")}.` : P.add.length ? "Dafür wird eine neue Angebotsanfrage angelegt." : ""}</p>
    ${wait.length ? `<p class="bad">Bei ${wait.length} Artikel${wait.length > 1 ? "n" : ""} ist weiter unten noch „Neue Auflage?“ offen (${wait.slice(0, 4).map(e => esc(e.r.name)).join(", ")}${wait.length > 4 ? " …" : ""}). Bitte zuerst entscheiden, damit die richtige Schachtel bestellt wird.</p>` : ""}
    <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="pri" id="gww-fin" ${dis || wait.length || (!n.length && !red.length) ? "disabled" : ""}>In etron eintragen und Excel für GW herunterladen</button><button type="button" id="gww-ord" ${dis}>Vorschlag neu holen</button></div>`; }
  return box(1, "Bestellung", b, { id: 4 }); }

function webHtml() { const ids = Object.keys(webMap()), R = ART.gwWeb || [], dis = ART.gwWebBusy ? "disabled" : ""; if (!ids.length || !can("art")) return ""; const rows = R.filter(r => ids.includes(String(r.id)) && !r.pub), ok = rows.filter(r => !r.miss.length);
  return `<details class="panel gww" data-gwwd="web" ${ART.gwWebOpen ? "open" : ""}><summary><b>${ids.length} neue GW-Artikel noch nicht im Webshop</b></summary><p class="muted">Freigegeben wird erst, wenn Bild, Text, Kategorie, Preis und Herstellerangaben da sind. Fehlendes bitte in etron ergänzen.</p>${ART.gwWebErr ? `<p class="bad">${esc(ART.gwWebErr)}</p>` : ""}
    ${rows.length ? tab(["Artikel", "Fehlt noch"], rows.map(r => `<tr><td>${esc(r.name)}${artLink(r.id)}</td><td>${r.miss.length ? `<span class="bad">${esc(r.miss.join(", "))}</span>` : '<span class="ok">✓ alles da</span>'}</td></tr>`)) : ""}${ART.gwImgRun ? `<p role="status">⏳ ${esc(ART.gwImgRun.st)} <button type="button" class="sm" id="gww-imgx">Anhalten</button></p>` : ART.gwImgSt ? `<p>${ART.gwImgSt}</p>` : ""}<div class="row" style="gap:8px">${noImg().length && !ART.gwImgRun ? `<button type="button" id="gww-imgs" ${dis}>${noImg().length} fehlende Bilder bei GW holen</button>` : ""}<button type="button" id="gww-web" ${dis}>${dis ? "… prüfe" : "Jetzt prüfen"}</button>${ok.length ? `<button type="button" class="pri" id="gww-pub" ${dis}>${ok.length} im Webshop freigeben</button>` : ""}</div></details>`; }
function exclHtml() { const A = Object.entries(skipMap()), B = Object.entries(artGwNoMinMap()).filter(([, x]) => x.stop); if (!A.length && !B.length) return ""; const dis = wk()?.run ? "disabled" : "", info = x => `${x.at ? day(x.at) : ""}${x.by ? ", " + esc(x.by) : ""}`;
  return `<details class="panel gww" data-gwwd="ex" ${ART.gwExOpen ? "open" : ""}><summary><b>Ausgeschlossen:</b> ${A.length} nicht aufgenommen, ${B.length} nicht mehr nachbestellen</summary>${tab(["Artikel", "SS-Code", "Was", "Gesetzt", ""], [...A.map(([k, x]) => `<tr><td>${esc(x.name)}</td><td class="mono">${esc(x.ss)}</td><td>nicht aufnehmen</td><td>${info(x)}</td><td><button type="button" class="sm" data-gwunskip="${esc(k)}" ${dis}>zurücknehmen</button></td></tr>`), ...B.map(([k, x]) => `<tr><td>${esc(x.name)}${artLink(+k)}</td><td class="mono">${esc(x.ss || "")}</td><td>nicht mehr nachbestellen</td><td>${info(x)}</td><td><button type="button" class="sm" data-gwst="${esc(k)}|0" ${dis}>zurücknehmen</button></td></tr>`)])}</details>`; }

export function gwWkHtml() { const G = ART.G, W = G?.wk; if (!G) return oneHtml() + startHtml(); if (!W) return oneHtml(); // Liste über „Einzelne Schritte“ eingefügt
  const top = oneHtml() + `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><span>GW-Liste <b>${esc(G.src || "")}</b> vom ${day(W.at)}, ${G.rows.length} Artikel</span><button type="button" class="sm" id="gww-new" ${W.run ? "disabled" : ""}>Andere Liste</button></div>${W.warn.map(x => `<div class="note bad">${esc(x)}</div>`).join("")}
    ${W.run && W.run !== "planer" ? `<div class="note gwwrun" role="status"><b>⏳ ${esc(W.run)}</b>${G.busy && G.st && W.stage === "lauf" ? `<br><span class="muted">${G.st}</span>` : ""}</div>` : ""}`;
  if (W.stage === "fehler") return top + `<div class="note bad"><b>Der Abgleich ist abgebrochen.</b> ${esc(W.err)} In etron wurde nichts geändert.<div class="row" style="margin-top:8px"><button type="button" class="pri" id="gww-re">Noch einmal starten</button></div></div>`;
  if (W.stage !== "bereit") return top + diffHtml(G);
  return top + ordHtml(G) + xlHtml(W) + edsHtml(G) + diffHtml(G) + chHtml(G) + /* Bestellung gleich nach „Artikel neu anlegen“ (Tommy, 30.12.) */ webHtml() + exclHtml(); }

export function gwWkBind() { const G = ART.G, W = G?.wk, each = (s, f) => app.querySelectorAll(s).forEach(f), on = (s, f) => { const b = $(s); if (b) b.onclick = f; };
  if (DB.cur === undefined && !DB.busy && S.provider && S.config) loadDb().then(() => { gwDraw(); gwWkEnter(); }); else gwWkEnter();
  { const f = $("#gww-file"); if (f) f.onchange = () => upload(f.files[0]); } on("#gww-use", () => useStored(true)); on("#gww-adv", () => { ART.gwAdv = !ART.gwAdv; render(); });
  each("[data-gwwd]", d => d.ontoggle = () => { const k = d.dataset.gwwd; if (k === "web") { const n = d.open !== !!ART.gwWebOpen; ART.gwWebOpen = d.open; if (n && d.open && !ART.gwWeb) web(); } else if (k === "ex") ART.gwExOpen = d.open; else if (W && /^d\d$/.test(k)) W.open = { ...W.open, [k]: d.open }; else if (W && !!W.open?.[k] !== d.open) { W.open = { ...W.open, [k]: d.open }; gwDraw(); } });
  on("#gww-web", () => web()); on("#gww-imgs", webImgs); on("#gww-imgx", () => { if (ART.gwImgRun) ART.gwImgRun.stop = true; }); on("#gww-pub", () => web((ART.gwWeb || []).filter(r => !r.pub && !r.miss.length).map(r => r.id)));
  each("[data-gwunskip]", b => b.onclick = async () => { await setSkip(null, false, b.dataset.gwunskip); if (wk()?.stage === "bereit") news(ART.G); gwDraw(); });
  each("[data-gwst]", b => b.onclick = async () => { const [p, v] = b.dataset.gwst.split("|"), g = ART.G, r = g?.rows.find(x => String(x.pid) === p), m = artGwNoMinMap()[p]; if (wk()?.run) return; b.disabled = true; if (await setStop({ pid: +p, ss: r?.ss || m?.ss || "", name: r?.pv?.name || r?.name || m?.name || "" }, v === "1")) { if (r) gwManSet([gwManKey(r)], null); toast(v === "1" ? "Wird nicht mehr nachbestellt. Kundenaufträge kommen weiter in den Vorschlag." : "Zurückgenommen, die Nachbestellregel gilt wieder.", 5000); } gwDraw(); });
  { const q = $("#gww-1q"); if (q) q.oninput = () => { gwOneReset(); ONE.q = q.value; ONE.t = setTimeout(() => { const H = oneHits(); H.length === 1 && flat(ONE.q).length > 2 ? onePick(H[0].k) : gwDraw(); }, 450); }; }
  on("#gww-1x", () => { gwOneReset(); ONE.q = ""; gwDraw(); $("#gww-1q")?.focus({ preventScroll: true }); }); on("#gww-1go", oneGo);
  each("[data-gw1]", b => b.onclick = () => { const h = oneHits()[+b.dataset.gw1]; if (h) onePick(h.k); }); each("[data-gw1e]", b => b.onclick = () => { if (ONE.r?.ed) ONE.r.ed.done = b.dataset.gw1e; gwDraw(); });
  each("[data-gwnf]", c => c.onchange = () => { const [i, k] = c.dataset.gwnf.split("|"), one = i === "one", r = one ? ONE.r : G.rows[+i]; if (!r) return; const was = lrMiss(r).length; r.lr[k] = k === "ean" ? c.value.replace(/\D/g, "") : c.value.trim(); if (k === "ean") r.wkE = true; if (k === "pub") r.wkP = true; if (!one) memSet(W, `n|${oneKey(r)}|${k}`, r.lr[k]); if (!one && was && !lrMiss(r).length) r.nOn = artGwModOn(r) || r.ed?.done === "neu"; setTimeout(gwDraw, 0); });
  if (!W) return;
  on("#gww-new", () => { if (W.run || G.busy) return; gwOneReset(); ART.G = null; gwDraw(); }); on("#gww-re", () => gwWkStart({ at: W.at, neu: W.save }));
  each("[data-gwwmore]", b => b.onclick = () => { W.show += 300; gwDraw(); });
  each("[data-gwed]", b => b.onclick = () => { const [i, h] = b.dataset.gwed.split("|"), e = W.eds[+i]; if (h) edPick(e, h); else { e.done = ""; memSet(W, "e|" + oneKey(e.r), null); gwDraw(); } });
  each("[data-gwf]", c => c.onchange = () => { const [i, k] = c.dataset.gwf.split("|"), s = W.pick.get(G.rows[+i]); if (s) { c.checked ? s.add(k) : s.delete(k); memTick(W, G.rows[+i], k, c.checked); } gwDraw(); });
  each("[data-gwfa]", c => c.onchange = () => { const k = c.dataset.gwfa; for (const r of chRows(G, [k])) { const s = W.pick.get(r); if (s) { const v = c.checked && r.pv.active !== false; v ? s.add(k) : s.delete(k); memTick(W, r, k, v); } } gwDraw(); });
  on("#gww-ch", applyCh); on("#gww-xl", xlNow);
  each("[data-gwna]", c => c.onchange = () => { const r = G.rows[+c.dataset.gwna]; r.nOn = c.checked; memSet(W, `n|${oneKey(r)}|on`, c.checked); gwDraw(); });
  each("[data-gwskip]", b => b.onclick = async () => { const r = G.rows[+b.dataset.gwskip]; b.disabled = true; if (await setSkip(r, true)) { memSet(W, "e|" + oneKey(r), null); memSet(W, `n|${oneKey(r)}|on`, null); r.nOn = false; if (r.ed?.done === "neu") r.ed.done = ""; toast("Kommt nicht mehr in die Liste. Zurücknehmen geht unten bei „Ausgeschlossen“.", 4000); } gwDraw(); });
  on("#gww-neu", createNew); on("#gww-ord", () => order()); on("#gww-ordx", () => order(true)); on("#gww-fin", finish);
  each("[data-gwq]", i => i.onchange = () => { gwManSet([i.dataset.gwq], i.value.trim() === "" ? null : Math.max(0, parseInt(i.value, 10) || 0)); W.fin = ""; setTimeout(gwDraw, 0); });
  each("[data-gwqr]", b => b.onclick = () => { gwManSet([b.dataset.gwqr], null); gwDraw(); });
  if (W.run === "planer") { clearInterval(W.tick); const t = () => { const e = document.getElementById("gww-sec"); if (!e) return clearInterval(W.tick); const s = Math.floor((Date.now() - W.t0) / 1000); e.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }; t(); W.tick = setInterval(t, 1000); } }

// Aufruf vom grünen Knopf in etron: gemerkte Liste nehmen, wenn sie höchstens 7 Tage alt ist, sonst nach der neuen fragen
export function gwWkEnter() { const w = ART.gwWish; if (!w || DB.cur === undefined || DB.busy || ONE.make || ART.G?.busy && !ART.G.wk?.run) return; if (DB.key === w.key) { if (wk()) wk().po = w.po; return; } if (!etronOn()) return; DB.key = w.key;
  const G = ART.G; if (G?.wk) { G.wk.po = w.po; if (!G.wk.run && !K.gwOld(G.wk.at) && G.wk.stage === "bereit") { G.wk.ordStage = ""; G.wk.fin = ""; G.wk.ordErr = ""; setTimeout(gwDraw, 0); return; } if (G.wk.run) return; gwOneReset(); ART.G = null; }
  if (DB.cur && !K.gwOld(DB.cur.at)) setTimeout(() => useStored(), 0); else setTimeout(gwDraw, 0); }
