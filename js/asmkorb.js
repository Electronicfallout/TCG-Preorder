import { restOf, backPlan, writeBack, backHtml, restBind } from './bestell.js';
import { ampel, isBoard, isRare, rareHtml, soldCell, reach, perYear, stopBtn, stopHtml, stopBind } from './ampel.js';
import { verLess } from './cardmarket.js';
// Asmodee-Warenkorb (Tommy, 23.12.): offene Asmodee-Bestellung aus etron lesen, Mengen auf volle VE vorschlagen
// (volle VE = 3 % mehr Rabatt) und über die Erweiterung in den Warenkorb von retail.asmodee.de legen.
// Bestellt wird nie automatisch: Die Erweiterung füllt nur den Warenkorb, absenden macht Tommy selbst.
// VE, Listenpreis und Lieferstatus kommen aus der Asmodee-Sortimentsliste (Excel), gespeichert in der Dropbox.
export const ASM_FILE = "asmodee-sortiment.json", ASM_EXT = "1.60";
const DEF = { months: 6, cheap: 25 };
const K = { pos: null, po: 0, lines: [], sup: 0, list: undefined, man: {}, off: {}, busy: "", st: "", res: null, wrote: "", pl: null, sure: "" };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Hilfen und Lese-/Schreibweg nutzt auch js/cgkorb.js (Cubegolem)
export const idOf = v => Array.isArray(v) ? +v[0] : +v || 0, nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";
export const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
export const eur = x => x == null ? "–" : x.toFixed(2).replace(".", ",") + " €";
export const OPEN = ["draft", "sent", "to approve"], WRITE = ["draft", "sent"];
// Die Liste führt rein numerische Nummern ohne führende Nullen (1602), Shop und etron mit (001602)
export const skuKey = s => { const t = String(s ?? "").trim().toUpperCase(); return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t; };
const shopSku = s => { const t = String(s ?? "").trim().toUpperCase(); return /^\d{1,5}$/.test(t) ? t.padStart(6, "0") : t; };
export const eanKey = s => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");

// Sortimentsliste (Zeilen inkl. Kopfzeile) → { sku: [VE, HNP, Lieferstatus, rabattfähig 1/0, EAN] }; null = falsche Datei
export function asmListParse(rows) {
  const h = rows.findIndex(r => (r || []).some(x => /^artikelnummer$/i.test(String(x ?? "").trim())) && (r || []).some(x => /^VE$/i.test(String(x ?? "").trim())));
  if (h < 0) return null;
  const H = rows[h].map(x => String(x ?? "").trim()), col = re => H.findIndex(x => re.test(x));
  const c = { sku: col(/^artikelnummer$/i), ve: col(/^VE$/i), hnp: col(/^HNP$/i), st: col(/^lieferstatus$/i), rab: col(/^rabattf/i), ean: col(/^EAN$/i) };
  const num = v => typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) || 0;
  const out = {}; let n = 0;
  for (const r of rows.slice(h + 1)) { const k = skuKey(r?.[c.sku]); if (!k) continue; n++;
    out[k] = [Math.max(1, Math.round(num(r[c.ve])) || 1), c.hnp >= 0 ? num(r[c.hnp]) : 0, c.st >= 0 ? String(r[c.st] ?? "").trim() : "", c.rab >= 0 && /^nein$/i.test(String(r[c.rab] ?? "").trim()) ? 0 : 1, c.ean >= 0 ? eanKey(r[c.ean]) : ""]; }
  return n ? out : null;
}

// Vorschlag für eine Zeile. l: {qty (etron, Stück), price (Listenpreis etron), sold (12 Monate), acc (Zubehör)}, a: Zeile der Sortimentsliste
export function asmSuggest(l, a, cfg = DEF) {
  const r = { qty: l.qty, ve: a ? a[0] : 0, unit: 1, why: "" };
  if (!a) return r;
  // etron führt manche Displays als Einzelbooster/-decks: Asmodee verkauft dann das Display, der Listenpreis ist ein Vielfaches
  const f = l.price > 0 && a[1] > 0 ? a[1] / l.price : 1;
  if (f >= 1.8) { r.unit = Math.round(f); r.qty = Math.ceil(l.qty / r.unit); r.why = `Asmodee verkauft hier vermutlich ein Display mit ${r.unit} Stück, bitte prüfen`; return r; }
  if (r.ve <= 1 || l.qty <= 0 || l.qty % r.ve === 0) return r;
  if (!a[3]) { r.why = "nicht rabattfähig, VE bringt nichts"; return r; }
  const full = Math.ceil(l.qty / r.ve) * r.ve, months = l.sold > 0 ? full / l.sold * 12 : Infinity, sum = full * (a[1] || l.price || 0);
  if (months <= cfg.months) { r.qty = full; r.why = `volle VE, reicht ca. ${Math.max(1, Math.round(months))} Monat${Math.round(months) > 1 ? "e" : ""}`; }
  else if (l.acc && sum > 0 && sum <= cfg.cheap) { r.qty = full; r.why = `volle VE, günstiges Zubehör (${eur(sum)})`; }
  return r;
}

const cfgOf = X => { const c = X.config()?.asmkorb || {}; return { months: +c.months > 0 ? +c.months : DEF.months, cheap: c.cheap != null && +c.cheap >= 0 ? +c.cheap : DEF.cheap, at: c }; };
const listRow = l => { const L = K.list?.rows; if (!L) return null; return L[skuKey(l.sku)] || null; };
// Mindestabnahme (Tommy, 23.12.): nennt der Shop erst beim Hineinlegen und nur angemeldet („Die Mindestabnahmemenge … ist 3“) → merken und beim nächsten Mal gleich vorschlagen
const minOf = m => { const x = /mindest(?:abnahme|bestell)?menge.*\bist\s+(\d{1,4})\D*$/i.exec(m || ""); return x ? +x[1] : 0; };
// Regel (Tommy, 23.12.): Artikel unter 10 € (Listenpreis) haben bei Asmodee 3 Stück Mindestbestellmenge; nennt der Shop einen anderen Wert, gilt der
export const minRule = p => p > 0 && p < 10 ? 3 : 0;
// Tommy, 23.12.: höchstens 1× in 12 Monaten verkauft → nicht von selbst nachbestellen, sondern nachfragen. Nicht bei neuen Artikeln und offenem Kundenauftrag.
function calc(X) { const cfg = cfgOf(X);
  return K.lines.map(l => { const a = listRow(l), s = asmSuggest(l, a, cfg), own = +cfg.at["m_" + shopSku(l.sku)] || 0, min = own || minRule(a?.[1] || l.price), man = K.man[l.pid], qty = man != null ? man : s.unit === 1 && s.qty > 0 && min > s.qty ? min : s.qty; if (man == null && qty !== s.qty) s.why = own ? `Asmodee verlangt mindestens ${min}` : `unter 10 €: Asmodee verlangt mindestens ${min}`;
    const blocked = !l.sku ? "keine Asmodee-Nummer in etron" : "", rare = isRare(l), on = !blocked && qty > 0 && (K.off[l.pid] != null ? !K.off[l.pid] : s.unit === 1 && (!rare || man > 0)); // von Hand eingetippte Menge = gewollt
    const zero = !on && !blocked && l.qty > 0 && l.lqty === l.qty && (K.off[l.pid] === true || man === 0 || (rare && K.off[l.pid] == null)); // in etron auf 0, sonst gilt die Zeile nach dem Bestätigen als bestellt
    return { ...l, a, s, min, rare, zero, left: !on && !zero && l.qty > 0, qtyKorb: qty, isMan: man != null, blocked, on, full: !!(a && a[0] > 1 && qty > 0 && qty % a[0] === 0) }; }); }
// Gleiche Asmodee-Nummer bei mehreren Artikeln zusammenzählen
const cartItems = C => { const m = new Map(); for (const e of C) if (e.on) m.set(shopSku(e.sku), (m.get(shopSku(e.sku)) || 0) + e.qtyKorb); return [...m].map(([sku, qty]) => ({ sku, qty })); };
const diffs = C => C.filter(e => (e.on && e.s.unit === 1 && e.qtyKorb !== e.qty) || e.zero);

async function loadList(X) { if (K.list !== undefined) return; try { const r = await X.readFile(ASM_FILE); K.list = r?.data?.rows ? r.data : null; } catch (e) { K.listErr = String(e.message || e); K.list = null; } }

// etron-Planer (Nachbestellregeln, Tommy 23.12.): läuft vor jeder Übernahme, damit auch heute verkaufte Artikel in der Bestellung stehen.
// Startet dieselbe geplante Aktion wie etron selbst täglich um 13/14 Uhr. Dauert der Aufruf länger als die Verbindung hält, zeigt „lastcall“, wann er fertig ist.
// Anmeldung im Shop gleich am Anfang prüfen (Tommy, 29.12.), noch vor Planer und Liste. Fehlt sie: Login-Tab ist offen, die App wartet und macht nach dem Anmelden von selbst weiter.
// K.login steuert den Hinweis (loginHtml); shop = asm, de oder si. Antwort true = es wurde gewartet und jetzt angemeldet (nur dann lohnt ein zweiter Versuch). Ältere Erweiterungen kennen die Prüfung nicht → dann wie bisher erst beim Hineinlegen.
export const LOGIN_EXT = "1.65";
export async function ensureLogin(X, K, shop, host, draw) {
  const v = String(X.extVer() || ""); if (/^\d/.test(v) && verLess(v, LOGIN_EXT)) return;
  const no = t => Object.assign(new Error(t), { login: true }), ask = o => X.extSend({ type: "shoplogin", shop, ...o }), r = await ask({ open: true }).catch(() => null); if (!r?.login) return; // Fehler hier nicht wichtig: beim Hineinlegen wird noch einmal geprüft
  const me = K.login = { host, force: false, stop: false }; draw();
  try { for (const t0 = Date.now(); Date.now() - t0 < 10 * 60e3;) { for (let w = 0; w < 2000 && !me.force && !me.stop; w += 200) await sleep(200);
      if (me.stop) throw no("Abgebrochen, es wurde nichts übertragen."); const f = me.force; me.force = false; const a = await ask(f ? { force: true } : {}).catch(() => null);
      if (a?.ok) return true; if (a?.gone) throw no(`Der Tab von ${host} wurde geschlossen. Bitte noch einmal starten.`); if (f) { me.no = true; draw(); } }
    throw no(`Nach 10 Minuten noch nicht bei ${host} angemeldet. Bitte noch einmal starten.`); } finally { K.login = null; }
}
export const loginHtml = (K, esc) => K.login ? `<div class="note bad" role="status" style="font-size:17px;padding:16px;border:2px solid var(--bad)"><b>Bitte zuerst bei ${esc(K.login.host)} anmelden.</b><br>Der Tab ist offen. Nach dem Anmelden geht es hier von selbst weiter.${K.login.no ? ` <b>Noch nicht angemeldet.</b>` : ""}<div class="row" style="gap:8px;margin-top:8px"><button type="button" class="pri" data-lgok>Ich bin angemeldet</button><button type="button" data-lgno>Abbrechen</button></div></div>` : "";
export const loginBind = (K, app) => { const a = app.querySelector("[data-lgok]"), b = app.querySelector("[data-lgno]"); if (a) a.onclick = () => { if (K.login) K.login.force = true; }; if (b) b.onclick = () => { if (K.login) K.login.stop = true; }; };
export const PLAN_VALID = 30 * 60e3;
const PLAN_MAX = 10 * 60e3, BUSY_RE = /currently being executed|cannot be modified right now|momentan nicht|gerade ausgeführt|could not serialize|could not obtain lock/i;
// Lief der Planer gerade erst (egal ob über die App, einen anderen PC oder automatisch in etron), nicht bei jeder Bestellung noch einmal starten (Tommy, 29.12.).
// Antwort: Zeitpunkt des letzten Laufs oder 0 = bitte starten. „lastcall“ ist das Ende des Laufs in UTC. Neue Nachbestellregeln seither, unlesbare Zeit oder Fehler → starten.
export const PLAN_FRESH = 30 * 60e3;
export async function planerFresh(X, c, now = Date.now()) {
  try { const get = async (m, domain, fields) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + m, { domain, fields, limit: 5 }));
    const s = String((await get("ir.cron", [["model_id.model", "=", "procurement.group"]], ["id", "name", "lastcall"]))[0]?.lastcall || ""), m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?$/.exec(s); if (!m) return 0;
    const t = Date.parse(`${m[1]}T${m[2]}${m[3] || "Z"}`), age = now - t; if (!(age > -120e3 && age < PLAN_FRESH)) return 0;
    const u = new Date(t).toISOString().slice(0, 19).replace("T", " "); return (await get("stock.warehouse.orderpoint", [["create_date", ">", u]], ["id"])).length ? 0 : t;
  } catch (e) { return 0; }
}
export const planOkHtml = (pl, extra = "") => { const hm = t => new Date(t).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" }); return `<p class="ok">✓ ${pl.ran ? `Der Planer ist schon um ${hm(pl.ran)} gelaufen und wurde nicht noch einmal gestartet.` : `Planer fertig um ${hm(pl.t)}, die Bestellung ist aktuell.`}${extra}</p>`; };
export async function runPlaner(X, c, step = 3000) {
  const read = async () => X.ewList(await X.ewCall(c, "GET", "/search_read/ir.cron", { domain: [["model_id.model", "=", "procurement.group"]], fields: ["id", "name", "lastcall"], limit: 5 }))[0];
  const cr = await read(); if (!cr) throw new Error("Der Planer wurde in etron nicht gefunden.");
  const before = String(cr.lastcall || ""); // nur auf Änderung prüfen: unabhängig von PC-Uhr und Zeitzone
  let r = null, seen = false, miss = 0; X.ewCall(c, "POST", "/call/ir.cron/method_direct_trigger", null, { ids: [cr.id], args: [], kwargs: {} }).then(() => { r = { ok: true }; }, e => { r = { e }; });
  for (const t0 = Date.now(); Date.now() - t0 < PLAN_MAX;) { for (let w = 0; w < step && !(r && !seen); w += 250) await sleep(250);
    // Echte Absage von etron = Fehler. Verbindung weg (Chrome beendet die Erweiterung bei langen Aufrufen, meldet dann „nicht installiert“), 502–504 oder „läuft schon“ = weiter warten, nie ein zweites Mal starten.
    if (r?.ok) return; if (r?.e && !seen) { seen = true; const e = r.e; if (e.etron && ![502, 503, 504].includes(e.etron) && !BUSY_RE.test(e.message || "")) throw e; }
    try { const n = String((await read())?.lastcall || ""); miss = 0; if (n && n !== before) return; } catch (e) { if (++miss >= 20) throw e; /* etron gerade ausgelastet, weiter warten */ } }
  throw new Error("Der Planer ist nach 10 Minuten noch nicht fertig.");
}

// shop: { find: Name des Lieferanten in etron, name: Anzeige, own: Nummern nur vom Lieferanten dieser Bestellung, sets: Displays zu den Boostern mitlesen }. Liest offene Bestellungen und die Zeilen der gewählten samt Lager, Verkäufen (12 Monate) und Lieferantennummer. Nur lesen.
export async function loadOrders(X, shop, poWish, poCur, headOnly) { // headOnly: nur welche Bestellung, ohne Zeilen
  const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle).");
  const get = async (m, domain, fields, limit = 1000, order) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + m, { domain, fields, limit, ...(order ? { order } : {}) }));
  const all = async (m, dom, fields) => { const out = []; let last = 0; for (let i = 0; i < 100; i++) { const r = await get(m, [...dom, ["id", ">", last]], fields, 1000, "id"); out.push(...r); if (r.length < 1000) break; last = Math.max(...r.map(x => +x.id || 0)); } return out; };
  const sup = await get("res.partner", [["name", "ilike", shop.find], ["supplier_rank", ">", 0]], ["id", "name"], 10);
  if (!sup.length) throw new Error(`Lieferant „${shop.name}“ in etron nicht gefunden.`);
  const sids = sup.map(x => x.id), F = ["id", "name", "state", "date_order", "partner_id", "origin"];
  const pos = await get("purchase.order", [["partner_id", "in", sids], ["state", "in", OPEN]], F, 50, "id desc");
  if (poWish && !pos.some(p => p.id === poWish)) { const p = (await get("purchase.order", [["id", "=", poWish]], F, 1))[0];
    if (!p) throw new Error("Diese Bestellung gibt es in etron nicht."); if (!sids.includes(idOf(p.partner_id))) throw new Error(`${p.name} ist keine ${shop.name}-Bestellung.`); pos.unshift(p); }
  if (poWish && pos.find(p => p.id === poWish)?.state === "cancel") throw new Error("Diese Bestellung ist in etron storniert.");
  const po = pos.find(p => p.id === poWish) || pos.find(p => p.id === poCur) || pos.find(p => !restOf(p.origin)) || pos[0]; let lines = [];
  if (po && !headOnly) {
    const pl = (await all("purchase.order.line", [["order_id", "=", po.id]], ["id", "product_id", "product_qty", "price_unit"])).filter(l => idOf(l.product_id) && +l.product_qty > 0);
    const pids = [...new Set(pl.map(l => idOf(l.product_id)))], P = {}, SI = [], sold = {}, when = {}, sales = {};
    const d = new Date(); d.setFullYear(d.getFullYear() - 1); const since = d.toISOString().slice(0, 10) + " 00:00:00";
    for (const ch of chunks(pids, 150)) for (const p of await all("product.product", [["active", "in", [true, false]], ["id", "in", ch]], ["id", "barcode", "qty_available", "outgoing_qty", "create_date", "categ_id", "product_tmpl_id"])) P[p.id] = p;
    for (const ch of chunks([...new Set(Object.values(P).map(p => idOf(p.product_tmpl_id)))], 150)) SI.push(...await all("product.supplierinfo", [["partner_id", "in", shop.own ? [idOf(po.partner_id)] : sids], ["product_tmpl_id", "in", ch]], ["id", "product_tmpl_id", "product_id", "product_code", "price", "sequence"]));
    // Verkäufe der letzten 12 Monate: Kassa + Aufträge, an der Kassa bezahlte Aufträge nicht doppelt. Nur Artikel und Menge, keine Kundendaten.
    for (const ch of chunks(pids, 100)) { const [a, b] = await Promise.all([all("pos.order.line", [["product_id", "in", ch], ["order_id.date_order", ">=", since]], ["id", "product_id", "qty", "create_date"]),
        all("sale.order.line", [["product_id", "in", ch], ["state", "in", ["sale", "done"]], ["pos_order_line_ids", "=", false], ["order_id.date_order", ">=", since]], ["id", "product_id", "product_uom_qty", "create_date"])]);
      for (const x of [...a, ...b]) { const k = idOf(x.product_id), t = String(x.create_date || ""); if ((+x.qty || +x.product_uom_qty || 0) > 0) { (sales[k] ||= []).push(t); if (t > (when[k] || "")) when[k] = t; } }
      for (const x of a) sold[idOf(x.product_id)] = (sold[idOf(x.product_id)] || 0) + (+x.qty || 0); for (const x of b) sold[idOf(x.product_id)] = (sold[idOf(x.product_id)] || 0) + (+x.product_uom_qty || 0); }
    const by = new Map();
    for (const l of pl) { const pid = idOf(l.product_id), o = by.get(pid); if (o) { o.qty += +l.product_qty; continue; }
      const p = P[pid] || {}, si = SI.filter(s => idOf(s.product_tmpl_id) === idOf(p.product_tmpl_id) && (!idOf(s.product_id) || idOf(s.product_id) === pid)).sort((a, b) => (idOf(b.product_id) ? 1 : 0) - (idOf(a.product_id) ? 1 : 0) || (a.sequence || 0) - (b.sequence || 0));
      const s = si.find(x => x.product_code) || si[0] || {};
      by.set(pid, { pid, lid: l.id, lqty: +l.product_qty, name: nameOf(l.product_id).replace(/^\[[^\]]*\]\s*/, "").trim(), sku: String(s.product_code || "").trim(), ean: String(p.barcode || ""), qty: +l.product_qty, price: +s.price > 0 ? +s.price : +l.price_unit || 0, stock: +p.qty_available || 0, sold: Math.max(0, Math.round(sold[pid] || 0)), acc: /zubeh/i.test(nameOf(p.categ_id)), board: isBoard(nameOf(p.categ_id)), out: +p.outgoing_qty || 0, fresh: String(p.create_date || "9") > since }); }
    // Tommy 29.12.: bei selten verkauften Artikeln zeigen, wann verkauft und wann zuletzt eingekauft wurde. Wareneingang vom Lieferanten zählt auch ohne Bestellung, die Übernahme aus dem alten etron (Bestandskorrektur) nicht
    // Brettspiele bekommen damit die Ampel (js/ampel.js): erste Lieferung, Verkäufe, Tage bis zum Verkauf
    const seen = [...by.values()].filter(l => l.board || isRare(l)); for (const l of seen) l.soldAt = when[l.pid] || "";
    if (seen.length) try { const ins = {}, old = new Set(), dest = ["location_dest_id.usage", "=", "internal"]; for (const ch of chunks(seen.map(l => l.pid), 100)) { const base = [["product_id", "in", ch], ["state", "=", "done"], ["product_uom_qty", ">", 0], dest];
        const [a, b] = await Promise.all([all("stock.move", [...base, ["location_id.usage", "=", "supplier"]], ["id", "product_id", "date"]), all("stock.move", [...base, ["location_id.usage", "=", "inventory"], ["date", "<", "2026-01-03 00:00:00"]], ["id", "product_id"])]);
        for (const m of a) (ins[idOf(m.product_id)] ||= []).push(String(m.date || "")); for (const m of b) old.add(idOf(m.product_id)); }
      for (const l of seen) { const I = (ins[l.pid] || []).filter(Boolean).sort(); l.buyAt = I[I.length - 1] || ""; if (l.board) l.amp = ampel({ sold: l.sold, sales: sales[l.pid], ins: I, old: old.has(l.pid) }); } } catch (e) { X.dlog("WARN", `Wareneingänge nicht lesbar: ${String(e.message || e).slice(0, 120)}`); }
    // Tommy 29.12.: In etron-Bestellungen stehen nur Booster, der Shop verkauft Displays. Set-Artikel suchen, die nur aus diesem Artikel bestehen (Display = N Booster)
    if (shop.sets && pids.length) { const BL = "etron_bundle.bundle_line", bl = [], full = [], DP = {}, DS = []; for (const ch of chunks(pids, 150)) bl.push(...await all(BL, [["product_id", "in", ch]], ["id", "product_id", "bundle_product_id", "quantity"]));
      const dids = [...new Set(bl.map(b => idOf(b.bundle_product_id)).filter(Boolean))]; for (const ch of chunks(dids, 150)) { full.push(...await all(BL, [["bundle_product_id", "in", ch]], ["id", "bundle_product_id"])); for (const p of await all("product.product", [["active", "in", [true, false]], ["id", "in", ch]], ["id", "barcode", "product_tmpl_id"])) DP[p.id] = p; }
      for (const ch of chunks([...new Set(Object.values(DP).map(p => idOf(p.product_tmpl_id)))], 150)) DS.push(...await all("product.supplierinfo", [["partner_id", "=", idOf(po.partner_id)], ["product_tmpl_id", "in", ch]], ["id", "product_tmpl_id", "product_code"]));
      for (const b of bl) { const d = idOf(b.bundle_product_id), l = by.get(idOf(b.product_id)), p = DP[d], n = Math.round(+b.quantity); if (!l || !p || !(n > 1) || full.filter(x => idOf(x.bundle_product_id) === d).length !== 1) continue;
        (l.disp ||= []).push({ n, ean: String(p.barcode || ""), sku: String(DS.find(s => s.product_code && idOf(s.product_tmpl_id) === idOf(p.product_tmpl_id))?.product_code || "").trim() }); } }
    lines = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
  }
  return { pos: pos.map(p => ({ id: p.id, name: p.name, rest: restOf(p.origin), state: p.state, date: String(p.date_order || "").slice(0, 10), partner: nameOf(p.partner_id), pid: idOf(p.partner_id) })), po: po ? po.id : 0, lines, sup: sids };
}
async function load(X, poWish) { const r = await loadOrders(X, { find: "asmodee", name: "Asmodee" }, poWish, K.po); if (r.po !== K.po) { K.man = {}; K.off = {}; K.res = null; K.back = null; } Object.assign(K, r); }

// Geänderte Mengen in die etron-Bestellung schreiben: vorher frisch prüfen (Lieferant, Status, Menge unverändert)
export async function writeQty(X, poId, sup, D, shopName) {
  const c = await X.ewCfg(), get = async (m, domain, fields, limit) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + m, { domain, fields, limit }));
  const po = (await get("purchase.order", [["id", "=", poId]], ["id", "name", "state", "partner_id"], 1))[0];
  if (!po || !sup.includes(idOf(po.partner_id)) || !WRITE.includes(po.state)) throw new Error("Die Bestellung ist in etron nicht mehr offen. Mengen bitte dort von Hand ändern.");
  const cur = await get("purchase.order.line", [["order_id", "=", poId], ["id", "in", D.map(e => e.lid)]], ["id", "product_qty"], D.length + 5); const out = { ok: 0, err: [] };
  for (const e of D) { const l = cur.find(x => x.id === e.lid), neu = e.zero ? 0 : e.lqty + (e.qtyKorb - e.qty);
    if (!l || Math.abs(+l.product_qty - e.lqty) > 0.001) { out.err.push(`${e.name}: Menge wurde in etron inzwischen geändert`); continue; } if (neu <= 0 && !e.zero) { out.err.push(`${e.name}: steht mehrfach in der Bestellung, bitte von Hand ändern`); continue; }
    try { await X.ewCall(c, "POST", "/call/purchase.order.line/write", null, { ids: [e.lid], args: [{ product_qty: neu }], kwargs: {} }); out.ok++; } catch (x) { out.err.push(`${e.name}: ${String(x.message || x).slice(0, 140)}`); } }
  X.dlog("INFO", `${shopName}-Warenkorb: ${out.ok} Mengen in ${po.name} geändert${out.err.length ? `, ${out.err.length} Fehler` : ""}`); return out;
}

function resHtml(X) { const R = K.res, esc = X.esc; if (!R) return "";
  const nm = s => K.lines.find(l => shopSku(l.sku) === s)?.name || R.names?.[s] || s, bad = R.rows.filter(r => r.got < r.want);
  return `<div class="note${bad.length ? "" : " ok"}"><b>${bad.length < R.rows.length ? "✓ " : ""}${bad.length ? `${R.rows.length - bad.length} von ${R.rows.length} Artikeln liegen im Asmodee-Warenkorb.` : `Alle ${R.rows.length} Artikel liegen im Asmodee-Warenkorb.`}</b> Bitte im Asmodee-Tab prüfen und selbst bestellen.${bad.length ? " Das fehlt noch:" : ""}
    ${bad.length ? `<ul>${bad.map(r => `<li>${esc(nm(r.sku))} <span class="mono">${esc(r.sku)}</span>: ${Math.max(0, r.got)} statt ${r.want}${r.msg ? ` (${esc(r.msg)})` : ""}${minOf(r.msg) > r.want ? ` <button type="button" class="sm" data-akmin="${esc(r.sku)}" data-n="${minOf(r.msg)}">${minOf(r.msg)} Stück nehmen</button>` : ""}</li>`).join("")}</ul>` : ""}
    ${R.other ? `<p>Im Warenkorb liegen außerdem ${R.other} andere Artikel, die nicht aus dieser Bestellung sind.</p>` : ""}</div>`; }

export function renderAsmkorb(app, X, arg) {
  const esc = X.esc, draw = () => X.rerender(), cfg = cfgOf(X), m = /^(\d{1,9})/.exec(arg || ""), wish = m ? +m[1] : 0;
  const run = async (txt, fn) => { if (K.busy) return; K.busy = txt; K.st = ""; draw(); try { await fn(); } catch (e) { K.st = `<span class="bad">✗ ${esc(e.message || e)}</span>`; } K.busy = ""; draw(); };
  const read = w => run("Lese die Bestellung aus etron …", async () => { await loadList(X); await load(X, w); });
  const old = () => !K.pl?.t || Date.now() - K.pl.t > PLAN_VALID;
  // Neuer Bestellvorgang: erst Planer, dann frisch lesen. Scheitert der Planer, wird nichts still mit alten Mengen weitergemacht.
  const start = async (w, force) => { if (K.busy) return; K.pl = { on: true, t: Date.now(), wish: w }; K.res = null; K.back = null; K.wrote = ""; K.sure = ""; Object.assign(K, { lines: [], pos: null, man: {}, off: {} }); /* alte Mengen nie stehen lassen */ const tell = on => X.extSend({ type: "asm_state", on }).catch(() => {});
    await run("planer", async () => { try { if (!await X.extCheck()) throw new Error("Die Chrome-Erweiterung ist nicht installiert oder ausgeschaltet."); tell(true); /* Knopf in etron schon jetzt sperren: ein zweiter Klick ginge sonst verloren */ K.pl.chk = true; draw(); await ensureLogin(X, K, "asm", "retail.asmodee.de", draw); const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle)."); await X.freshConfig().catch(() => {}); const ran = force ? 0 : await planerFresh(X, c);
      if (!ran) { K.pl.chk = false; K.pl.t = Date.now(); draw(); tell(true); await runPlaner(X, c); } K.pl = { ok: true, t: Date.now(), ran, wish: w }; X.dlog("INFO", `Asmodee-Warenkorb: etron-Planer ${ran ? "lief gerade erst, nicht neu gestartet" : "fertig"}`); }
      catch (e) { if (e.login) { K.pl = null; if (w) K.po = w; throw e; } K.pl = { err: String(e.message || e), t: Date.now(), wish: w }; X.dlog("WARN", "Asmodee-Warenkorb: Planer " + K.pl.err); } finally { tell(false); } });
    if (K.pl?.ok) await read(w); };
  // Aufruf vom Knopf in etron (#asmkorb-430.<Zeit>): jeder Klick ist ein neuer Bestellvorgang
  if (X.etronOn() && !K.busy && wish && arg !== K.arg) { K.arg = arg; setTimeout(() => start(wish), 0); }
  if (K.list === undefined && !K.busy && !K.listP) K.listP = loadList(X).then(draw);
  const C = calc(X), items = cartItems(C), D = diffs(C), po = (K.pos || []).find(p => p.id === K.po), ext = X.extVer(), extOld = ext && ext !== "true" && ext !== "false" && verLess(ext, ASM_EXT), dis = K.busy ? "disabled" : "", ready = !!(K.pl?.ok || K.pl?.skip), last = cfg.at["l" + K.po], lock = cfg.at["o" + K.po] ? "Die Artikelnummern im Asmodee-Warenkorb sehen anders aus als erwartet. Bitte den Warenkorb von Hand prüfen, sonst liegen Mengen doppelt drin." : "", ask = K.lines.length && (last || (po && !OPEN.includes(po.state)));
  const stand = K.list?.at ? new Date(K.list.at) : null, oldDays = stand ? Math.floor((Date.now() - stand) / 864e5) : 0;
  const cost = C.filter(e => e.on).reduce((s, e) => { const p = e.a?.[1] || e.price * e.s.unit; return s + p * e.qtyKorb * (e.a && !e.a[3] ? 1 : e.full ? 0.86 : 0.89); }, 0);
  app.innerHTML = `<div><h1>Asmodee-Warenkorb</h1><p class="sub">Legt die offene Asmodee-Bestellung aus etron in den Warenkorb von retail.asmodee.de. Bestellt wird dabei nichts, das machst du im Asmodee-Shop selbst.</p></div>
  ${!X.etronOn() ? '<div class="note bad">etron ist nicht verbunden (Einstellungen → etron-Schnittstelle).</div>' : ""}
  ${extOld ? `<div class="note bad">Zum Befüllen braucht die Chrome-Erweiterung Version ${ASM_EXT} (jetzt: ${esc(ext)}). <a href="download/erweiterung-${ASM_EXT}.zip">Erweiterung ${ASM_EXT} herunterladen</a>, den Inhalt über den alten Ordner kopieren und unter chrome://extensions auf „Neu laden“ klicken.</div>` : ""}
  <div class="panel"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
    ${K.pos?.length ? `<label>Bestellung <select id="ak-po" ${dis}>${K.pos.map(p => `<option value="${p.id}" ${p.id === K.po ? "selected" : ""}>${esc(p.name)}${p.rest ? ` (Rest aus ${esc(p.rest)})` : ""}${OPEN.includes(p.state) ? "" : " (bestätigt)"}</option>`).join("")}</select></label>` : ""}
    <button type="button" id="ak-load" class="${K.pos ? "" : "pri"}" ${dis} title="Startet zuerst den etron-Planer, damit auch heute verkaufte Artikel dabei sind">${K.pos ? "Planer starten und neu lesen" : "Bestellung holen"}</button>
    <label>Asmodee-Sortimentsliste (Excel) <input type="file" id="ak-file" accept=".xlsx,.xls,.csv" ${dis}></label></div>
    <p class="muted">${K.list ? `VE und Lieferstatus aus der Liste vom ${stand ? stand.toLocaleDateString("de-AT") : "?"} (${Object.keys(K.list.rows).length} Artikel).${oldDays > 45 ? ` <span class="bad">Die Liste ist ${oldDays} Tage alt, bitte eine neue hochladen.</span>` : ""}` : K.list === null ? `<span class="bad">${K.listErr ? "Sortimentsliste nicht lesbar: " + esc(K.listErr) : "Noch keine Sortimentsliste geladen. Ohne sie kennt die App die VE nicht und rundet nichts auf."}</span>` : ""}</p>
    <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span>Auf volle VE aufrunden, wenn sie in höchstens</span><input id="ak-mon" value="${cfg.months}" inputmode="numeric" style="width:3.5em" ${dis}><span>Monaten verkauft ist, oder bei Zubehör, wenn sie höchstens</span><input id="ak-cheap" value="${cfg.cheap}" inputmode="decimal" style="width:4em" ${dis}><span>€ kostet.</span></div></div>
  ${!extOld && /^\d/.test(ext) && verLess(ext, LOGIN_EXT) ? `<p class="muted">Mit der <a href="download/erweiterung-${LOGIN_EXT}.zip">Chrome-Erweiterung ${LOGIN_EXT}</a> prüft die App die Anmeldung bei Asmodee gleich am Anfang.</p>` : ""}${loginHtml(K, esc)}
  ${K.pl?.on && K.pl.chk && !K.login ? `<div class="note" role="status">… Prüfe die Anmeldung bei Asmodee …</div>` : ""}
  ${K.pl?.on && !K.pl.chk && !K.login ? `<div class="note" id="ak-plan" role="status" style="font-size:17px;padding:16px;border:2px solid var(--warn)"><b>⏳ Der etron-Planer läuft (<span id="ak-sec">0:00</span>)</b><br>Er sucht alle Artikel, die nachbestellt werden müssen, auch die von heute. Bitte warten und dieses Fenster offen lassen. Danach erscheint die Bestellung von selbst.</div>` : ""}
  ${K.pl?.err ? `<div class="note bad" style="font-size:16px"><b>Der etron-Planer ist nicht durchgelaufen.</b> Artikel, die heute verkauft wurden, können in der Bestellung fehlen.<br><span class="muted">${esc(K.pl.err)}</span><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="pri" id="ak-plre" ${dis}>Planer noch einmal starten</button><button type="button" id="ak-plskip" ${dis}>Ohne Planer weitermachen</button></div></div>` : ""}
  ${K.pl?.ok && K.pos ? planOkHtml(K.pl) : K.pl?.skip ? '<p class="bad">Ohne Planer gelesen: Artikel von heute können fehlen.</p>' : ""}
  ${K.busy && !K.pl?.on && !K.login ? `<div class="note">… ${esc(K.busy)}</div>` : ""}${K.st ? `<div class="note">${K.st}</div>` : ""}${K.wrote ? `<div class="note${K.wrote.includes('class="ok"') ? " ok" : ""}">${K.wrote}</div>` : ""}${resHtml(X)}${backHtml(K, esc, dis, po?.name || "etron")}
  ${stopHtml(X, "asmkorb", esc, dis)}
  ${K.pos && !K.pos.length ? '<div class="note">In etron gibt es gerade keine offene Asmodee-Angebotsanfrage.</div>' : ""}
  ${K.lines.length ? `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><button type="button" class="pri" id="ak-go" ${K.busy || !ready || !items.length || extOld || lock ? "disabled" : ""}>${K.sure === "go" ? "Wirklich noch einmal hineinlegen?" : `${items.length} Artikel in den Asmodee-Warenkorb legen`}</button>
    ${po && WRITE.includes(po.state) ? `<button type="button" id="ak-write" ${K.busy || !D.length ? "disabled" : ""}>${D.length ? `${D.length} geänderte Mengen in ${esc(po.name)} eintragen${D.some(e => e.zero) ? ` (${D.filter(e => e.zero).length} davon auf 0)` : ""}` : "Mengen stimmen mit etron überein"}</button>` : ""}
    <span class="muted">Einkauf ca. ${eur(cost)} netto (11 % Rabatt, volle VE 14 %)</span></div>
  ${lock ? `<div class="note bad">${esc(lock)}</div>` : ""}${ask ? `<p class="bad">${last ? `Diese Bestellung wurde am ${new Date(last).toLocaleString("de-AT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} schon in den Warenkorb gelegt.` : `${esc(po.name)} ist in etron schon bestätigt.`} Bitte nur weitermachen, wenn sie bei Asmodee noch nicht bestellt ist.</p>` : ""}
  ${C.some(e => e.zero) ? `<p class="muted">${C.filter(e => e.zero).length} Artikel werden nicht bestellt. Damit sie in etron nicht als bestellt gelten, setzt die App sie nach dem Übertragen dort auf 0.</p>` : ""}
  <div class="tablebox scroll" style="max-height:65vh"><table><thead><tr><th></th><th>Artikel</th><th>Asmodee-Nr.</th><th>Lager</th><th>Verkauft 12 Monate</th><th>VE</th><th>Menge etron</th><th>Menge Warenkorb</th><th>Lieferstatus</th></tr></thead><tbody>
    ${C.map(e => `<tr${e.on ? "" : ' class="dim"'}><td><input type="checkbox" data-akon="${e.pid}" aria-label="${esc(e.name)} mitnehmen" ${e.on ? "checked" : ""} ${e.blocked || K.busy ? "disabled" : ""}></td><td>${esc(e.name)}${e.blocked ? ` <span class="bad">${esc(e.blocked)}</span>` : ""}${e.rare ? rareHtml(e, esc) + stopBtn(e, X, dis) : ""}${e.left ? ' <span class="muted">Steht weiter in der etron-Bestellung, bei Bedarf dort von Hand ändern.</span>' : ""}</td><td class="mono">${esc(e.sku)}</td><td>${e.stock}</td><td>${soldCell(e, esc)}</td><td>${e.s.ve || '<span class="muted">?</span>'}</td><td>${e.qty}</td>
      <td><input data-akq="${e.pid}" id="ak-q-${e.pid}" value="${e.qtyKorb}" inputmode="numeric" style="width:4em" ${dis}>${e.full ? ' <span class="ok" title="volle VE">14 %</span>' : ""} <span class="muted">${e.isMan ? "von Hand" : esc(e.s.why)}${reach(e.qtyKorb * e.s.unit, perYear(e)) && !/reicht/.test(e.isMan ? "" : e.s.why) ? `<br>${reach(e.qtyKorb * e.s.unit, perYear(e))}` : ""}</span>${e.isMan ? ` <button type="button" class="sm" data-akr="${e.pid}" title="Zurück auf den Vorschlag" ${dis}>↺</button>` : ""}</td>
      <td>${e.a ? esc(e.a[2] || "–") : K.list ? '<span class="muted">nicht in der Liste</span>' : "–"}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  stopBind(app, X, { K, page: "asmkorb", run, po, canCut: !!po && WRITE.includes(po.state), note: (ok, t) => { K.wrote = `<span class="${ok ? "ok" : "bad"}">${ok ? "✓" : "⚠"} ${esc(t)}</span>`; }, reload: () => load(X, K.po),
    take: async l => { const r = await writeQty(X, K.po, K.sup, [{ ...l, zero: true, qtyKorb: 0 }], "Asmodee"); return r.err.join(" · "); } });
  restBind(app, X, K, { page: "asmkorb", run, note: t => { K.wrote = `<span class="ok">✓ ${esc(t)}</span>`; }, reload: () => load(X, K.po) });
  loginBind(K, app); const $ = s => app.querySelector(s), each = (s, f) => app.querySelectorAll(s).forEach(f);
  { const b = $("#ak-load"); if (b) b.onclick = () => start(K.po, !!K.pos); } { const s = $("#ak-po"); if (s) s.onchange = () => { K.sure = ""; if (old()) start(+s.value); else read(+s.value); }; }
  { const b = $("#ak-plre"); if (b) b.onclick = () => start(K.pl.wish, true); } { const b = $("#ak-plskip"); if (b) b.onclick = () => { const w = K.pl.wish; K.pl = { skip: true, t: Date.now(), wish: w }; read(w); }; }
  if (K.pl?.on) { clearInterval(K.tick); const tick = () => { const e = document.getElementById("ak-sec"); if (!e || !K.pl?.on) return clearInterval(K.tick); const s = Math.floor((Date.now() - K.pl.t) / 1000); e.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }; tick(); K.tick = setInterval(tick, 1000); }
  each("[data-akon]", c => c.onchange = () => { K.off[c.dataset.akon] = !c.checked; draw(); });
  each("[data-akq]", i => i.onchange = () => { const n = parseInt(i.value, 10); if (i.value.trim() === "") delete K.man[i.dataset.akq]; else K.man[i.dataset.akq] = Number.isFinite(n) ? Math.min(9999, Math.max(0, n)) : 0; setTimeout(draw, 0); });
  each("[data-akmin]", b => b.onclick = () => { if (K.busy) return; const l = K.lines.filter(x => shopSku(x.sku) === b.dataset.akmin); if (l.length !== 1) return X.toast("Der Artikel steht mehrfach in der Bestellung, bitte die Menge in der Liste ändern."); K.man[l[0].pid] = +b.dataset.n; K.res = null; K.wrote = ""; X.toast("Menge geändert. Jetzt noch einmal in den Warenkorb legen, es kommt nur dazu, was fehlt."); draw(); });
  each("[data-akr]", b => b.onclick = () => { delete K.man[b.dataset.akr]; draw(); });
  const setCfg = async () => { const n = v => parseFloat(String(v).replace(",", ".")), mo = n($("#ak-mon").value), ch = n($("#ak-cheap").value); if (!(mo > 0) || !(ch >= 0)) { X.toast("Bitte Zahlen eingeben."); return draw(); } await X.patchConfig("asmkorb", { months: mo, cheap: ch }); draw(); };
  for (const s of ["#ak-mon", "#ak-cheap"]) { const i = $(s); if (i) i.onchange = setCfg; }
  { const f = $("#ak-file"); if (f) f.onchange = () => { const file = f.files[0]; if (!file) return; run("Lese die Sortimentsliste …", async () => { await X.loadXlsx(); const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" }); let rows = null;
      for (const n of wb.SheetNames) { rows = asmListParse(window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" })); if (rows) break; }
      if (!rows) throw new Error("In der Datei fehlen die Spalten „Artikelnummer“ und „VE“. Bitte die Asmodee-Sortimentsliste nehmen.");
      const data = { v: 1, at: Date.now(), file: file.name, rows }; const cur = await X.readFile(ASM_FILE); await X.writeFile(ASM_FILE, data, cur?.rev); K.list = data; K.listErr = "";
      K.st = `<span class="ok">✓ Sortimentsliste gespeichert (${Object.keys(rows).length} Artikel).</span>`; }); }; }
  { const w = $("#ak-write"); if (w) w.onclick = () => { const L = diffs(calc(X)); /* frisch rechnen: eine gerade getippte Menge ist beim Klick noch nicht neu gezeichnet */ run("Trage die Mengen in etron ein …", async () => { const r = await writeQty(X, K.po, K.sup, L, "Asmodee"); await load(X, K.po); /* Handwerte bleiben: Vorschlag und etron stimmen danach überein */
      K.wrote = `<span class="${r.err.length ? "bad" : "ok"}">${r.err.length ? "⚠" : "✓"} ${r.ok} Mengen in etron geändert.${r.err.length ? " " + r.err.map(esc).join(" · ") : ""}</span>`; }); }; }
  { const g = $("#ak-go"); if (g) g.onclick = () => { if (K.busy) return; const L = cartItems(calc(X)), poId = K.po; if (!L.length) return;
    if (old()) { X.toast("Die Bestellung wurde vor über 30 Minuten gelesen. Sie wird neu gelesen, bitte danach kurz prüfen."); return start(poId); }
    if (ask && K.sure !== "go") { K.sure = "go"; g.textContent = "Wirklich noch einmal hineinlegen?"; return; } K.sure = ""; K.res = null; K.back = null; const plan0 = calc(X), can = WRITE.includes(po?.state);
    run("Fülle den Asmodee-Warenkorb, das dauert ein paar Sekunden. Bitte nichts anklicken.", async () => {
      if (!await X.extCheck()) throw new Error("Die Chrome-Erweiterung ist nicht installiert oder ausgeschaltet."); const mark = k => X.patchConfig("asmkorb", { [k + poId]: Date.now() }); let r; try { r = await X.extSend({ type: "asmcart", items: L }); if (r?.login && await ensureLogin(X, K, "asm", "retail.asmodee.de", draw)) { draw(); r = await X.extSend({ type: "asmcart", items: L }); } } catch (e) { if (e.login) throw e; await mark("l"); throw new Error("Die Verbindung zur Chrome-Erweiterung ist abgebrochen. Bitte im Asmodee-Warenkorb nachsehen, was schon drin liegt. Ein zweiter Klick ergänzt nur, was fehlt."); }
      if (r?.odd) { await mark("o"); await mark("l"); return; }
      if (r?.error) throw new Error(/^(unbekannt|Adresse nicht)/i.test(r.error) ? `Bitte die Chrome-Erweiterung ${ASM_EXT} installieren.` : r.error);
      if (r?.login) throw new Error("Du bist in diesem Chrome nicht bei retail.asmodee.de angemeldet. Bitte dort einloggen (der Tab ist offen) und noch einmal klicken.");
      K.res = r; X.dlog("INFO", `Asmodee-Warenkorb: ${r.rows.filter(x => x.got >= x.want).length} von ${r.rows.length} Artikeln im Warenkorb`);
      { const mn = Object.fromEntries(r.rows.filter(x => minOf(x.msg) > 1).map(x => ["m_" + x.sku, minOf(x.msg)])); if (Object.keys(mn).length) await X.patchConfig("asmkorb", mn); }
      if (r.rows.some(x => x.got > 0) && await mark("l") === false) X.toast("Konnte nicht speichern, dass diese Bestellung schon im Warenkorb liegt.");
      if (r.rows.some(x => x.got > 0)) { r.names = Object.fromEntries(K.lines.map(l => [shopSku(l.sku), l.name])); K.busy = "Trage die Mengen in etron ein …"; draw();
        await writeBack(X, K, { page: "asmkorb", can, plan: backPlan(plan0, { row: e => r.rows.find(x => x.sku === shopSku(e.sku)), unit: e => e.s.unit, sure: e => e.s.unit === 1 }), writeQty: D => writeQty(X, poId, K.sup, D, "Asmodee"), reload: () => load(X, poId) }); }
    }); }; }
}
