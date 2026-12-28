// Webshop „vorbestellbar“ (Tommy, 11.12.): In der etron-Produktliste steht unter dem Preis „lagernd“ / „nicht lagernd“
// (etron-Einstellung „Bestandsstatus anzeigen“). Artikel, die man trotzdem bestellen kann, sollen orange „vorbestellbar“ zeigen.
// etron kennt dafür keine eigene Anzeige. Darum setzt die App ein Band (product.ribbon) als Markierung, und ein kleines CSS
// in etron (Website → eigener Code im <head>) macht aus „nicht lagernd“ ein oranges „vorbestellbar“, solange der Artikel das
// Band hat UND nicht lagernd ist. Das Band selbst blendet das CSS aus. Kommt Ware rein, zeigt etron von selbst grün „lagernd“.
//
// Zwei Bänder (Klasse vb-vorbestellbar, damit das CSS sie erkennt):
//  - „Vorbestellbar“ (vb-hand): Artikel mit „Nicht vorrätig: Verkauf fortsetzen“ (von Hand gesetzt) oder etron-Vorbestellartikel.
//    Die App ändert an diesen Artikeln nur das Band, nie „Verkauf fortsetzen“.
//  - „Vorbestellbar (bestellt)“ (vb-auto): Artikel aus den gewählten Webshop-Kategorien (z. B. Zubehör, Games Workshop,
//    Brettspiele, The Army Painter), die ausverkauft sind und beim Händler bestellt (eingehende Menge > 0). Hier setzt die App
//    „Verkauf fortsetzen“ selbst und nimmt es nach Wareneingang (oder wenn die Bestellung weg ist) wieder weg. Am Band erkennt
//    sie, dass sie es selbst gesetzt hat. Von Hand gesetzte Einstellungen fasst sie nie an.
//  - „Vorbestellung“ (vb-pre, Tommy 18.12.): etron-Vorbestellartikel ohne echten Bestand (Lager ≤ 0). etron zählt bei
//    Vorbestellartikeln die bestellte Liefermenge schon als „Derzeit verfügbar“ und zeigt dann grün „lagernd“. Regel:
//    nur zugebuchte Ware ist „lagernd“, Ware aus einer Lieferantenbestellung ist „vorbestellbar“. Das CSS macht bei diesem
//    Band auch aus „lagernd“ ein oranges „vorbestellbar“. Ist echte Ware da, wechselt der Artikel zurück auf „Vorbestellbar“.
// Fremde Bänder (z. B. „Sale“) werden nie überschrieben. Es werden keine Kundendaten gelesen.

import { webRoots, withGw, gwLost, pinGw, planCatHide, MIN_BRETT } from "./webkat.js";

export const RIB_CLASS = "vb-vorbestellbar";
export const RIBBONS = {
  hand: { html: "Vorbestellbar", html_class: `${RIB_CLASS} vb-hand o_ribbon_left`, bg_color: "#fd7e14", text_color: "#ffffff" },
  auto: { html: "Vorbestellbar (bestellt)", html_class: `${RIB_CLASS} vb-auto o_ribbon_left`, bg_color: "#fd7e14", text_color: "#ffffff" },
  pre: { html: "Vorbestellung", html_class: `${RIB_CLASS} vb-pre o_ribbon_left`, bg_color: "#fd7e14", text_color: "#ffffff" },
};
const RIB_KEYS = ["hand", "auto", "pre"];
// etron-Vorbestellartikel ohne zugebuchten Bestand
export const isPre = p => !!p.is_preorder_product && p.qty_available != null && !(+p.qty_available > 0);
// Vorauswahl der Kategorien (Namen der obersten Webshop-Kategorien; Würfel liegen unter Zubehör)
export const DEFAULT_CATS = ["Zubehör", "Games Workshop", "Brettspiele", "The Army Painter"];

const idOf = v => Array.isArray(v) ? +v[0] || 0 : +v || 0;
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// ---------- reine Planung (ohne etron testbar)
// rib: { hand: id, auto: id, pre: id }
// hand:   veröffentlichte Artikel mit „Verkauf fortsetzen“ oder Vorbestellartikel  [{id, website_ribbon_id, allow_out_of_stock_order}]
// elig:   veröffentlichte Lagerartikel in den Kategorien, ausverkauft + bestellt      [{id, website_ribbon_id, allow_out_of_stock_order}]
// marked: alle Artikel, die gerade eines unserer Bänder haben                         [{id, website_ribbon_id, allow_out_of_stock_order, is_preorder_product}]
// Ergebnis: Liste von Schreibvorgängen { vals, ids, why } plus Zähler
export function planRibbons(rib0, hand, elig, marked, { noUndo = false } = {}) {
  const rib = { hand: rib0.hand || -1, auto: rib0.auto || -2, pre: rib0.pre || -3 }; // Vorschau ohne Bänder: kein Treffer auf „0 = kein Band“
  const ours = new Set([rib.hand, rib.auto, rib.pre]);
  const eligIds = new Set(elig.map(p => p.id));
  const handIds = new Set(hand.map(p => p.id));
  const W = { setHand: [], setPre: [], setAuto: [], undoAuto: [], dropHand: [] }, foreign = new Set();
  const ribOf = p => idOf(p.website_ribbon_id);
  // 1) Von Hand „Verkauf fortsetzen“ / Vorbestellartikel → Band „Vorbestellbar“ (außer es ist schon unseres)
  //    Vorbestellartikel ohne echten Bestand → Band „Vorbestellung“; sobald echte Ware da ist, wieder „Vorbestellbar“.
  for (const p of hand) { const r = ribOf(p);
    if (r && !ours.has(r)) { foreign.add(p.id); continue; }
    if (r === rib.auto) continue; // „bestellt“ regelt Schritt 2/3 (App hat „Verkauf fortsetzen“ selbst gesetzt)
    if (isPre(p)) { if (r !== rib.pre) W.setPre.push(p.id); continue; }
    if (r === rib.pre || !r) W.setHand.push(p.id); }
  const step1 = new Set([...W.setHand, ...W.setPre]);
  // 2) Ausverkauft + beim Händler bestellt in den Kategorien → „Verkauf fortsetzen“ + Band „bestellt“
  //    (nur wenn „Verkauf fortsetzen“ noch nicht von Hand gesetzt ist; sonst gilt Schritt 1)
  //    Hat ein Artikel schon unser Band „bestellt“, aber „Verkauf fortsetzen“ fehlt (von Hand weggenommen), wird es wieder gesetzt,
  //    damit „vorbestellbar“ stimmt (in diesen Kategorien regelt die App das selbst).
  for (const p of elig) { const r = ribOf(p);
    if (r === rib.auto) { if (!p.allow_out_of_stock_order && !p.is_preorder_product) W.setAuto.push(p.id); continue; }
    if (p.allow_out_of_stock_order || p.is_preorder_product || handIds.has(p.id)) continue;
    if (r && !ours.has(r)) { foreign.add(p.id); continue; } W.setAuto.push(p.id); }
  const autoSet = new Set(W.setAuto);
  // 3) Unsere Bänder aufräumen
  for (const p of marked) {
    const r = ribOf(p);
    if (autoSet.has(p.id) || step1.has(p.id)) continue; // bekommt in diesem Lauf schon ein Band
    if (r === rib.auto && !eligIds.has(p.id)) {
      // Inzwischen etron-Vorbestellartikel: „Verkauf fortsetzen“ bleibt (sonst nicht mehr bestellbar), nur das Band wechselt
      if (p.is_preorder_product && p.allow_out_of_stock_order) (isPre(p) ? W.setPre : W.setHand).push(p.id);
      else if (!noUndo) W.undoAuto.push(p.id); } // Ware da oder Bestellung weg → zurück wie vorher
    else if ((r === rib.hand || r === rib.pre) && !handIds.has(p.id) && !p.allow_out_of_stock_order && !p.is_preorder_product) W.dropHand.push(p.id); // Haken von Hand entfernt
  }
  const ops = [];
  if (W.setHand.length) ops.push({ why: "Band „Vorbestellbar“ (Verkauf fortsetzen von Hand)", ids: W.setHand, vals: { website_ribbon_id: rib.hand } });
  if (W.setPre.length) ops.push({ why: "Band „Vorbestellung“ (Vorbestellartikel ohne zugebuchten Bestand)", ids: W.setPre, vals: { website_ribbon_id: rib.pre } });
  if (W.setAuto.length) ops.push({ why: "Beim Händler bestellt: Verkauf fortsetzen + Band", ids: W.setAuto, vals: { allow_out_of_stock_order: true, website_ribbon_id: rib.auto } });
  if (W.undoAuto.length) ops.push({ why: "Ware da / nicht mehr bestellt: Verkauf fortsetzen wieder aus, Band weg", ids: W.undoAuto, vals: { allow_out_of_stock_order: false, website_ribbon_id: false } });
  if (W.dropHand.length) ops.push({ why: "Verkauf fortsetzen nicht mehr gesetzt: Band weg", ids: W.dropHand, vals: { website_ribbon_id: false } });
  return { ops, foreign: [...foreign], n: { hand: hand.length, elig: elig.length, setHand: W.setHand.length, setPre: W.setPre.length, setAuto: W.setAuto.length, undoAuto: W.undoAuto.length, dropHand: W.dropHand.length, foreign: foreign.size } };
}

// Webshop-Kategorien alphabetisch (Tommy, 11.12.): etron sortiert nach „Reihenfolge“ (sequence), dann Name.
// Neue Kategorien bekommen eine hohe Nummer und landen hinten. Darum setzt die App je Ebene (gleiche Oberkategorie)
// die Reihenfolge 10, 20, 30 … nach dem Namen. Ergebnis: Liste { seq, ids } nur für geänderte Kategorien.
const catKey = n => String(n || "").trim().replace(/^[^0-9A-Za-zÄÖÜäöüß]+/, "");
export function planCatOrder(cats) {
  const by = new Map(); for (const k of cats) { const p = k.parent || 0; if (!by.has(p)) by.set(p, []); by.get(p).push(k); }
  const want = new Map();
  for (const list of by.values()) {
    list.sort((a, b) => catKey(a.name).localeCompare(catKey(b.name), "de", { sensitivity: "base", numeric: true }) || a.id - b.id);
    list.forEach((k, i) => { const seq = (i + 1) * 10; if (+k.sequence !== seq) { if (!want.has(seq)) want.set(seq, []); want.get(seq).push(k.id); } });
  }
  return [...want.entries()].map(([seq, ids]) => ({ seq, ids }));
}

// ---------- etron
const WS = { busy: false, res: null, err: "", cats: null, catsErr: "" };
export function wsCfg(X) { return { on: true, cats: null, last: "", ...(X.config()?.webshop || {}) }; }

async function call(X, c, model, params) { return X.ewList(await X.ewCall(c, "GET", "/search_read/" + model, params)); }

// Bänder suchen, fehlende anlegen
async function ribbons(X, c, create) {
  const rows = await call(X, c, "product.ribbon", { domain: [["html_class", "ilike", RIB_CLASS]], fields: ["id", "html", "html_class"], limit: 20 });
  const find = k => rows.find(r => String(r.html_class || "").split(/\s+/).includes("vb-" + k))?.id || 0;
  const rib = { hand: find("hand"), auto: find("auto"), pre: find("pre") };
  for (const k of RIB_KEYS) if (!rib[k] && create) {
    const r = await X.ewCall(c, "POST", "/create/product.ribbon", null, { values: RIBBONS[k] });
    const v = r?.result ?? r; rib[k] = typeof v === "number" ? v : +(Array.isArray(v) ? v[0] : v?.id) || 0;
    if (!rib[k]) throw new Error("etron hat das Band „" + RIBBONS[k].html + "“ nicht angelegt");
    X.dlog("INFO", `Webshop: Band ${k} angelegt (ID ${rib[k]})`);
  }
  return rib;
}

// Kategorien: gespeicherte IDs, sonst die Vorauswahl nach Namen (oberste Ebene)
async function catIds(X, c, cfg) {
  WS.cats = null; // immer frisch: nach einem Umbau im Shop fehlten sonst Kategorien, und „vorbestellbar“ fiele weg
  const all = await loadCats(X, c);
  return withGw(all, Array.isArray(cfg.cats) ? cfg.cats.map(x => +x.id).filter(Boolean) : webRoots(all).filter(k => DEFAULT_CATS.some(n => n.toLowerCase() === k.name.toLowerCase())).map(k => k.id));
}
// Kategorien fest als IDs in der gemeinsamen Einstellung speichern (28.12.): Auch eine auf einem anderen PC noch offene ältere
// App-Version richtet sich danach. Sie suchte sonst nur auf der obersten Ebene und nähme „vorbestellbar“ nach dem Umbau zurück.
export async function pinCats(X, c) {
  if (!await X.freshConfig()) return false;
  const cfg = wsCfg(X); if (cfg.gw && Array.isArray(cfg.cats)) return true;
  const ids = await catIds(X, c, cfg), all = WS.cats, pin = pinGw(all, ids); if (!ids.length || gwLost(all)) return false;
  if (!await X.freshConfig()) return false;
  const now = wsCfg(X); if (now.gw && Array.isArray(now.cats)) return true;
  if (JSON.stringify(now.cats) !== JSON.stringify(cfg.cats)) return false; // gerade von Hand geändert: beim nächsten Mal
  if (!await X.writeConfig("webshop", { ...now, cats: all.filter(k => pin.includes(k.id)).map(k => ({ id: k.id, full: k.full })), gw: 1 })) return false;
  X.dlog("INFO", `Webshop: ${pin.length} Kategorien für „vorbestellbar“ fest gespeichert`); return true;
}
async function loadCats(X, c) {
  if (WS.cats) return WS.cats;
  const rows = await call(X, c, "product.public.category", { domain: [], fields: ["id", "name", "parent_id", "display_name"], limit: 1000 });
  WS.cats = rows.map(r => ({ id: +r.id, name: String(r.name || ""), full: String(r.display_name || r.name || ""), parent: idOf(r.parent_id) })).sort((a, b) => a.full.localeCompare(b.full, "de"));
  return WS.cats;
}

// Leere Kategorien aus-, gefüllte wieder einblenden (js/webkat.js). Mehrere PCs laufen nebeneinander, darum zuerst das Protokoll
// frisch aus der Dropbox, dann die Artikel, zuletzt die Kategorien. Das Protokoll wird vor dem Schreiben gespeichert:
// Bricht etwas ab, weiß die App trotzdem, welche Kategorien sie selbst ausgeblendet hat. Wirft nie.
async function syncCatHide(X, c, dry) {
  const out = { hide: [], show: [], err: "" }, stale = "Dropbox ist gerade nicht abgeglichen, nichts geändert";
  try {
    if (!await X.freshConfig()) throw new Error(stale);
    const read = () => { const o = X.config()?.webshopCats || {}; return { hid: o.hid || [], keep: o.keep || [], pend: o.pend || [] }; }, old = read(), dom = [["is_published", "=", true]];
    const pr = await call(X, c, "product.template", { domain: dom, fields: ["id", "public_categ_ids"], limit: 20000 });
    const total = Number(await X.ewCall(c, "GET", "/search_count/product.template", { domain: dom }).catch(() => NaN)); // Zählung nur als Gegenprobe
    if (pr.length < 200 || pr.length >= 20000 || total > pr.length + 5) throw new Error(`Artikel nicht vollständig lesbar (${pr.length})`); // sonst würden zu viele ausgeblendet
    const cat = domain => call(X, c, "product.public.category", { domain, fields: ["id", "name", "parent_id", "is_hidden"], limit: 2000 });
    const rows = await cat([]);
    if (!rows.length || rows.length >= 2000 || !("is_hidden" in rows[0])) throw new Error("Kategorien nicht vollständig lesbar");
    const cats = rows.map(r => ({ id: +r.id, name: String(r.name || ""), parent: idOf(r.parent_id), hidden: !!r.is_hidden }));
    const plan = planCatHide(cats, pr.map(p => (Array.isArray(p.public_categ_ids) ? p.public_categ_ids : []).map(idOf)), old);
    const nm = id => cats.find(k => k.id === id)?.name || "ID " + id; out.hide = plan.hide.map(nm); out.show = plan.show.map(nm);
    if (dry) return out;
    if (!plan.hide.length && !plan.show.length && JSON.stringify(plan.log) === JSON.stringify(old)) return out;
    if (!await X.freshConfig()) throw new Error(stale);
    if (JSON.stringify(read()) !== JSON.stringify(old)) { out.hide = []; out.show = []; return out; } // ein anderer PC war schneller
    const save = async v => { if (!(await X.writeConfig("webshopCats", v))) throw new Error("Protokoll nicht gespeichert"); };
    const wr = (ids, v) => X.ewCall(c, "POST", "/call/product.public.category/write", null, { ids, args: [{ is_hidden: v }], kwargs: {} });
    if (plan.hide.length || plan.show.length) {
      // pend = gerade in Arbeit: Bricht es ab, entscheidet beim nächsten Lauf der echte Stand in etron
      await save({ hid: [...new Set([...plan.log.hid, ...plan.show])], keep: plan.log.keep, pend: [...plan.hide, ...plan.show] });
      if (plan.hide.length) await wr(plan.hide, true);
      if (plan.show.length) await wr(plan.show, false);
    }
    await save(plan.log);
    if (plan.hide.length || plan.show.length) X.dlog("INFO", `Webshop-Kategorien ausgeblendet: ${out.hide.join(", ") || "-"}; eingeblendet: ${out.show.join(", ") || "-"}`);
  } catch (e) { out.err = String(e.message || e).slice(0, 160); X.dlog("WARN", "Webshop-Kategorien ausblenden: " + out.err); }
  return out;
}

// Abgleich: dry = nur zählen und anzeigen
export async function syncWebshop(X, { dry = false, quiet = false } = {}) {
  if (WS.busy) return null; WS.busy = true; WS.err = ""; if (!quiet) X.rerender();
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    const cfg = wsCfg(X); const rib = await ribbons(X, c, !dry);
    const cats = await catIds(X, c, cfg);
    const F = ["id", "website_ribbon_id", "allow_out_of_stock_order", "is_preorder_product", "qty_available"];
    const pub = [["is_published", "=", true], ["sale_ok", "=", true]];
    const hand = await call(X, c, "product.template", { domain: ["&", "&", ...pub, "|", ["allow_out_of_stock_order", "=", true], ["is_preorder_product", "=", true]], fields: F, limit: 5000 });
    const elig = cats.length ? await call(X, c, "product.template", { domain: ["&", "&", "&", "&", "&", ...pub, ["type", "=", "product"], ["qty_available", "<=", 0], ["incoming_qty", ">", 0], ["public_categ_ids", "child_of", cats]], fields: F, limit: 5000 }) : [];
    const ourIds = [rib.hand, rib.auto, rib.pre].filter(Boolean);
    const marked = ourIds.length ? await call(X, c, "product.template", { domain: ["&", ["active", "in", [true, false]], ["website_ribbon_id", "in", ourIds]], fields: F, limit: 5000 }) : [];
    // Sicherheitsnetz: Liste abgeschnitten oder keine Kategorie gefunden → nichts zurücknehmen (sonst würden alle „bestellt“-Artikel zurückgesetzt)
    const noUndo = elig.length >= 5000 || gwLost(WS.cats || []) || (!cats.length && !Array.isArray(cfg.cats));
    if (noUndo) X.dlog("WARN", `Webshop: Zurücknehmen übersprungen (bestellt ${elig.length}, Kategorien ${cats.length})`);
    const plan = planRibbons(rib, hand, elig, marked, { noUndo });
    let done = 0, errs = [];
    if (!dry) for (const op of plan.ops) for (const ids of chunks(op.ids, 100)) {
      try { await X.ewCall(c, "POST", "/call/product.template/write", null, { ids, args: [op.vals], kwargs: {} }); done += ids.length; }
      catch (e) { errs.push(String(e.message || e).slice(0, 160)); }
    }
    // Kategorien alphabetisch sortieren (je Ebene)
    let catMoved = 0, catErr = "";
    try {
      const rows = await call(X, c, "product.public.category", { domain: [], fields: ["id", "name", "parent_id", "sequence"], limit: 2000 });
      const co = planCatOrder(rows.map(r => ({ id: +r.id, name: String(r.name || ""), parent: idOf(r.parent_id), sequence: +r.sequence || 0 })));
      catMoved = co.reduce((n, o) => n + o.ids.length, 0);
      if (rows.length >= 2000) { catErr = "zu viele Kategorien, nicht sortiert"; catMoved = 0; }
      else if (!dry) for (const o of co) for (const ids of chunks(o.ids, 200)) {
        try { await X.ewCall(c, "POST", "/call/product.public.category/write", null, { ids, args: [{ sequence: o.seq }], kwargs: {} }); }
        catch (e) { catErr = String(e.message || e).slice(0, 160); }
      }
    } catch (e) { catErr = "nicht lesbar: " + String(e.message || e).slice(0, 160); }
    const hide = await syncCatHide(X, c, dry);
    X.dlog(errs.length ? "WARN" : "INFO", `Webshop vorbestellbar ${dry ? "(Vorschau)" : ""}: ${JSON.stringify(plan.n)}, geschrieben ${done}, Kategorien umsortiert ${catMoved}${catErr ? " (Fehler: " + catErr + ")" : ""}${errs.length ? ", Fehler: " + errs.join(" | ") : ""}`);
    WS.res = { dry, at: new Date().toLocaleString("de-AT"), n: plan.n, ops: plan.ops.map(o => ({ why: o.why, count: o.ids.length, ids: o.ids.slice(0, 50) })), done, errs, cats: cats.length, catMoved, catErr, hide };
    if (!dry && !errs.length) { lastRun(Date.now()); if (cfg.last !== today()) await X.writeConfig("webshop", { ...wsCfg(X), last: today() }); }
    return WS.res;
  } catch (e) { WS.err = String(e.message || e); X.dlog("WARN", "Webshop vorbestellbar: " + WS.err); return null; }
  finally { WS.busy = false; if (!quiet) X.rerender(); }
}

// Hängende Webshop-Aufträge (Tommy, 22.12.): Der Kunde hat den Bestellvorgang abgeschlossen (Zahlung „offen“, „autorisiert“
// oder „erledigt“, z. B. „Bei Abholung bezahlen“), etron hat den Auftrag aber nicht bestätigt. Er bleibt dann „Angebot“ und
// reserviert nichts (passiert, wenn der Kunde die Bestätigungsseite nicht mehr lädt oder dort ein Fehler kommt).
// Abgebrochene Warenkörbe (keine Zahlung) und abgebrochene/fehlerhafte Online-Zahlungen zählen nicht.
// Die App zeigt nur eine Warnung; bestätigen oder stornieren macht Tommy in etron. Gelesen werden nur Nummer, Datum, Betrag.
export const STUCK_DOMAIN = ["&", "&", ["website_id", "!=", false], ["state", "in", ["draft", "sent"]], ["transaction_ids.state", "in", ["pending", "authorized", "done"]]];
const WSS = { busy: false, err: "", at: "" };
// etron liefert UTC („2026-12-02 05:35:40“) → Datum in Ortszeit
const locDay = d => { const t = new Date(String(d || "").replace(" ", "T") + "Z"); return isNaN(t) ? String(d || "").slice(0, 10) : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const utcAgo = min => new Date(Date.now() - min * 60000).toISOString().slice(0, 19).replace("T", " ");
export function stuckCfg(X) { return { day: "", list: [], ...(X.config()?.webshopStuck || {}) }; }
export async function checkStuck(X, { quiet = false } = {}) {
  if (WSS.busy) return null; WSS.busy = true; WSS.err = ""; if (!quiet) X.rerender();
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    // Gerade erst bezahlte Aufträge (etron bestätigt sie Sekunden bis Minuten später) nicht melden
    const rows = await call(X, c, "sale.order", { domain: ["&", ["date_order", "<", utcAgo(60)], ...STUCK_DOMAIN], fields: ["id", "name", "date_order", "amount_total"], limit: 200 });
    const list = rows.map(r => ({ id: +r.id, n: String(r.name || ""), d: locDay(r.date_order), a: +r.amount_total || 0 })).sort((a, b) => a.d.localeCompare(b.d) || a.n.localeCompare(b.n));
    let base = String(c.url || "").trim().replace(/\/+$/, ""); const i = base.indexOf("/api/"); if (i > 0) base = base.slice(0, i);
    WSS.at = new Date().toLocaleString("de-AT");
    const v = { day: today(), at: WSS.at, base, list };
    X.dlog(list.length ? "WARN" : "INFO", `Webshop: ${list.length} hängende Aufträge${list.length ? " (" + list.map(x => x.n).join(", ") + ")" : ""}`);
    const old = stuckCfg(X);
    if (old.day !== v.day || JSON.stringify(old.list) !== JSON.stringify(list) || old.base !== base) await X.writeConfig("webshopStuck", v);
    return v;
  } catch (e) { WSS.err = String(e.message || e).slice(0, 200); X.dlog("WARN", "Webshop hängende Aufträge: " + WSS.err); return null; }
  finally { WSS.busy = false; if (!quiet) X.rerender(); }
}
// Warnbalken (Produkte-Seite und Einstellungen)
export function stuckHtml(X, { panel = false } = {}) {
  const v = stuckCfg(X), esc = X.esc;
  const L = (Array.isArray(v.list) ? v.list : []).map(o => ({ id: +o?.id || 0, n: String(o?.n || ""), d: String(o?.d || ""), a: +o?.a || 0 }));
  const at = WSS.at || v.at || v.day || "";
  const link = o => v.base ? `<a href="${esc(v.base)}/web#id=${+o.id}&model=sale.order&view_type=form" target="_blank" rel="noopener">${esc(o.n)}</a>` : esc(o.n);
  const eur = a => a.toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const btn = X.canEdit() ? ` <button id="ws-stuck" class="sm" ${WSS.busy ? "disabled" : ""}>Jetzt prüfen</button>` : "";
  if (!L.length) return panel ? `<p class="muted">Hängende Webshop-Aufträge: ${v.day ? `keine (geprüft ${esc(at)})` : "noch nicht geprüft"}${WSS.busy ? " · läuft …" : ""}${btn}</p>${WSS.err ? `<div class="note bad">${esc(WSS.err)}</div>` : ""}` : "";
  return `<div class="note bad" style="margin:8px 0"><b>⚠ ${L.length === 1 ? "1 Webshop-Auftrag hängt" : L.length + " Webshop-Aufträge hängen"} als Angebot</b> (Kunde hat fertig bestellt und eine Zahlungsart gewählt, der Auftrag ist aber nicht bestätigt, nichts ist reserviert). Bitte in etron bestätigen oder stornieren:
    ${L.map(o => `<div>• ${link(o)} vom ${esc(o.d.split("-").reverse().join("."))}, ${esc(eur(o.a))}</div>`).join("")}
    <div class="muted" style="margin-top:4px">Geprüft ${esc(at)}${WSS.busy ? " · läuft …" : ""}${btn}</div>${WSS.err ? `<div>${esc(WSS.err)}</div>` : ""}</div>`;
}

// Letzter erfolgreicher Abgleich auf diesem PC (nur lokal, damit die gemeinsamen Einstellungen nicht stündlich geschrieben werden)
const lastRun = t => { try { if (t) localStorage.setItem("vb.wsLast", String(t)); return +localStorage.getItem("vb.wsLast") || 0; } catch (e) { return t || 0; } };
// Automatisch beim Öffnen der App und dann stündlich (Band „vorbestellbar“, Kategorien); hängende Aufträge einmal am Tag
export function webshopDaily(X) {
  try {
    if (!X.etronOn()) return;
    // Stündlich (Tommy 23.12.): neue Artikel mit „Verkauf fortsetzen“ bekommen ihr Band spätestens nach einer Stunde
    if (!(wsCfg(X).gw && Array.isArray(wsCfg(X).cats)) && !WS.busy && !WS.pin) { WS.pin = true; X.ewCfg().then(c => c?.key && pinCats(X, c)).then(ok => ok && X.rerender()).catch(e => X.dlog("WARN", "Webshop-Kategorien nicht gespeichert: " + String(e.message || e).slice(0, 160))).finally(() => { WS.pin = false; }); }
    const cfg = wsCfg(X); if (cfg.on && (cfg.last !== today() || Date.now() - lastRun() > 55 * 60000)) syncWebshop(X, { quiet: true });
    if (stuckCfg(X).day !== today()) checkStuck(X, { quiet: true });
  } catch (e) {}
}

// Nach der Artikelanlage: Artikel mit „Verkauf fortsetzen“ bekommt gleich das Band (Fehler nur ins Log)
export async function ribbonForNew(X, c, tmplId) {
  try { const rib = await ribbons(X, c, true); if (rib.hand) await X.ewCall(c, "POST", "/call/product.template/write", null, { ids: [tmplId], args: [{ website_ribbon_id: rib.hand }], kwargs: {} }); return true; }
  catch (e) { X.dlog("WARN", `Webshop: Band für Artikel ${tmplId} nicht gesetzt: ${String(e.message || e).slice(0, 160)}`); return false; }
}

// ---------- Einstellungen
export function webshopPanel(X) {
  const cfg = wsCfg(X), esc = X.esc, r = WS.res, canEdit = X.canEdit();
  const sel = Array.isArray(cfg.cats) ? cfg.cats : null;
  const catsHtml = sel ? (sel.length ? sel.map(k => `<span class="pill">${esc(k.full || k.name)}${canEdit ? ` <a href="#" data-wsdel="${+k.id}" title="entfernen">✕</a>` : ""}</span>`).join(" ") : `<span class="muted">keine (nur Artikel mit „Verkauf fortsetzen“ von Hand)</span>`)
    : `<span class="muted">Vorauswahl: ${DEFAULT_CATS.map(esc).join(", ")} (mit allen Unterkategorien, z. B. Würfel unter Zubehör)</span>`;
  const add = WS.cats && canEdit ? `<select id="ws-add"><option value="">Kategorie hinzufügen …</option>${WS.cats.filter(k => !(sel || []).some(s => +s.id === k.id)).map(k => `<option value="${k.id}">${esc(k.full)}</option>`).join("")}</select>` : canEdit ? `<button id="ws-cats" class="sm">Kategorien ändern</button>` : "";
  const res = r ? `<div class="note ${r.errs.length ? "bad" : ""}" style="margin-top:8px"><b>${r.dry ? "Vorschau" : "Abgleich"} ${esc(r.at)}</b>: ${r.n.hand} Artikel mit „Verkauf fortsetzen“/Vorbestellung, ${r.n.elig} ausverkauft + beim Händler bestellt in ${r.cats} Kategorien.<br>
      ${r.ops.length ? r.ops.map(o => `${r.dry ? "würde" : "✓"} ${esc(o.why)}: <b>${o.count}</b>`).join("<br>") : "Alles aktuell, nichts zu ändern."}
      <br>Webshop-Kategorien alphabetisch: ${r.catErr ? `<span class="bad">Fehler: ${esc(r.catErr)}</span>` : r.catMoved ? `${r.dry ? "würde" : "✓"} <b>${r.catMoved}</b> umsortieren` : "schon richtig sortiert"}
      <br>Leere Kategorien: ${r.hide?.err ? `<span class="bad">Fehler: ${esc(r.hide.err)}</span>` : [r.hide?.hide.length && `${r.dry ? "würde" : "✓"} <b>${r.hide.hide.length}</b> ausblenden (${esc(r.hide.hide.join(", "))})`, r.hide?.show.length && `${r.dry ? "würde" : "✓"} <b>${r.hide.show.length}</b> wieder einblenden (${esc(r.hide.show.join(", "))})`].filter(Boolean).join(", ") || "nichts zu ändern"}
      ${r.n.foreign ? `<br>${r.n.foreign} Artikel haben ein anderes Band (z. B. „Sale“) und bleiben unverändert.` : ""}
      ${r.errs.length ? `<br>Fehler: ${r.errs.map(esc).join("<br>")}` : ""}</div>` : "";
  return `<div class="panel"><h2>Webshop: „vorbestellbar“</h2>
    <p class="muted">Im etron-Webshop steht unter dem Preis grün „lagernd“ oder rot „nicht lagernd“. Artikel, die man trotzdem bestellen kann, zeigen orange „vorbestellbar“:</p>
    <ul class="muted"><li>Artikel mit „Nicht vorrätig: Verkauf fortsetzen“ (von Hand gesetzt) oder etron-Vorbestellartikel, in jeder Kategorie.
      Vorbestellartikel zeigen „vorbestellbar“, solange keine Ware zugebucht ist, auch wenn etron die bestellte Menge schon als verfügbar zählt.</li>
      <li>Artikel aus den Kategorien unten, die ausverkauft und beim Händler bestellt sind: Die App setzt „Verkauf fortsetzen“ selbst und nimmt es nach dem Wareneingang wieder weg.</li></ul>
    <p class="muted">Außerdem sortiert der Abgleich die Webshop-Kategorien alphabetisch, jede Ebene für sich. Neue Kategorien sind spätestens am nächsten Tag richtig einsortiert. Leere Kategorien blendet er aus und wieder ein, sobald ein Artikel darin steht (Brettspiel-Unterkategorien ab ${MIN_BRETT} Artikeln). Von Hand ausgeblendete bleiben ausgeblendet.</p>
    <p class="muted">Läuft automatisch beim Öffnen der App und dann stündlich, solange sie offen ist${cfg.last ? ` (zuletzt ${esc(cfg.last.split("-").reverse().join("."))})` : ""}. Kommt Ware rein, zeigt der Shop sofort grün „lagernd“ (Vorbestellartikel ab dem nächsten Abgleich in der Liste; auf der Produktseite zeigen Vorbestellartikel „vorbestellbar“, solange sie in etron als Vorbestellung markiert sind).</p>
    ${stuckHtml(X, { panel: true })}
    <div class="row" style="gap:6px;flex-wrap:wrap"><b>Kategorien:</b> ${catsHtml} ${add}</div>
    ${WS.catsErr ? `<div class="note bad">${esc(WS.catsErr)}</div>` : ""}
    <div class="row" style="margin-top:8px"><button id="ws-dry" ${WS.busy ? "disabled" : ""}>Vorschau</button>${canEdit ? `<button id="ws-run" class="pri" ${WS.busy ? "disabled" : ""}>Jetzt abgleichen</button>` : ""}
      <label class="row" style="gap:6px"><input type="checkbox" id="ws-on" ${cfg.on ? "checked" : ""} ${canEdit ? "" : "disabled"}> automatisch (stündlich)</label>${WS.busy ? `<span class="muted">läuft …</span>` : ""}</div>
    ${WS.err ? `<div class="note bad">${esc(WS.err)}</div>` : ""}${res}</div>`;
}

export function bindWebshop(X) {
  const $ = s => document.querySelector(s); if (!$("#ws-dry")) return;
  const save = async v => { await X.writeConfig("webshop", { ...wsCfg(X), ...v }); X.rerender(); };
  $("#ws-dry").onclick = () => { if (!X.etronOn()) return X.toast("etron ist nicht verbunden (Erweiterung)."); syncWebshop(X, { dry: true }); };
  if ($("#ws-run")) $("#ws-run").onclick = () => { if (!X.etronOn()) return X.toast("etron ist nicht verbunden (Erweiterung)."); syncWebshop(X).then(r => r && X.toast(`Webshop abgeglichen: ${r.done} Artikel geändert`)); };
  if ($("#ws-stuck")) $("#ws-stuck").onclick = () => { if (!X.etronOn()) return X.toast("etron ist nicht verbunden (Erweiterung)."); checkStuck(X); };
  if ($("#ws-on")) $("#ws-on").onchange = e => save({ on: e.target.checked });
  if ($("#ws-cats")) $("#ws-cats").onclick = async () => { WS.catsErr = ""; try { const c = await X.ewCfg(); const all = await loadCats(X, c); const cfg = wsCfg(X);
    if (!Array.isArray(cfg.cats)) { const ids = await catIds(X, c, cfg); await save({ cats: all.filter(k => ids.includes(k.id)).map(k => ({ id: k.id, full: k.full })) }); } else X.rerender(); } catch (e) { WS.catsErr = "Kategorien nicht lesbar: " + String(e.message || e).slice(0, 160); X.rerender(); } };
  if ($("#ws-add")) $("#ws-add").onchange = e => { const k = (WS.cats || []).find(x => x.id === +e.target.value); if (k) save({ cats: [...(wsCfg(X).cats || []), { id: k.id, full: k.full }] }); };
  document.querySelectorAll("[data-wsdel]").forEach(a => a.onclick = ev => { ev.preventDefault(); const id = +a.dataset.wsdel; save({ cats: (wsCfg(X).cats || []).filter(k => +k.id !== id) }); });
}

// CSS für etron (Website → eigener Code im <head>), hier zum Nachschlagen; eingetragen am 11.12.
export const SHOP_CSS = `<style id="vb-vorbestellbar">
/* TCG Vorbestellungen (vb): Band „Vorbestellbar“ ausblenden, statt „nicht lagernd“ orange „vorbestellbar“ */
.o_ribbon.${RIB_CLASS}{display:none!important}
.oe_product_cart:has(.o_ribbon.${RIB_CLASS}) .onr_stock_status_dot--out{background:#fd7e14!important}
.oe_product_cart:has(.o_ribbon.${RIB_CLASS}) .onr_stock_status:has(.onr_stock_status_dot--out)>span:last-child{font-size:0}
.oe_product_cart:has(.o_ribbon.${RIB_CLASS}) .onr_stock_status:has(.onr_stock_status_dot--out)>span:last-child::after{content:"vorbestellbar";font-size:.9rem;color:#fd7e14}
/* Vorbestellartikel ohne zugebuchten Bestand (Band vb-pre / Vorbestell-Hinweis auf der Produktseite): auch „lagernd“ → „vorbestellbar“ */
.oe_product_cart:has(.o_ribbon.vb-pre) .onr_stock_status_dot--in,.onr_price_tiers+.text-muted~.availability_messages .onr_stock_status_dot--in{background:#fd7e14!important}
.oe_product_cart:has(.o_ribbon.vb-pre) .onr_stock_status:has(.onr_stock_status_dot--in)>span:last-child,.onr_price_tiers+.text-muted~.availability_messages .onr_stock_status:has(.onr_stock_status_dot--in)>span:last-child{font-size:0}
.oe_product_cart:has(.o_ribbon.vb-pre) .onr_stock_status:has(.onr_stock_status_dot--in)>span:last-child::after,.onr_price_tiers+.text-muted~.availability_messages .onr_stock_status:has(.onr_stock_status_dot--in)>span:last-child::after{content:"vorbestellbar";font-size:.9rem;color:#fd7e14}
</style>`;
