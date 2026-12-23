// Webshop: ausverkaufte Artikel automatisch herausnehmen (Tommy, 23.12.2026)
// Raus (nur die Webshop-Freigabe, nie archivieren oder löschen), wenn ausverkauft UND nichts mehr bestellt ist, bei
//  - TCG-Artikeln ohne Nachbestellregel, - Abverkaufsartikeln ohne Nachbestellregel, - Artikeln, die hier als „ausgelaufen“ markiert sind.
// Im Shop bleiben: alles mit Bestand oder Zulauf, Bestellentwürfe, offene Kundenaufträge, „Verkauf fortsetzen“, Vorbestellartikel,
// Artikel mit einem Band, Artikel auf der Liste „immer im Shop lassen“ und Artikel, die noch nie lagernd waren (Neuheiten).
// Displays (Sets): etron rechnet den Bestand aus den losen Boostern. Reichen sie nicht für ein ganzes Display, ist es ausverkauft;
// die losen Booster bleiben im Shop, solange welche da sind.
// Zurück: Kommt wieder Ware, gibt die App den Artikel wieder frei, aber nur, wenn sie ihn selbst herausgenommen hat. Das erkennt sie am
// unsichtbaren Band „vb-raus“ in etron UND an ihrer Liste (config.webshopAus.log). Würden mehr als AUS_MAX Artikel auf einmal fallen, fragt sie zuerst.
// Es werden keine Kundendaten gelesen (bei Kundenaufträgen nur, welcher Artikel noch offen ist).

export const AUS_MAX = 15;
const RIB = { html: "Aus dem Webshop (App)", html_class: "vb-raus d-none", bg_color: "#6c757d", text_color: "#ffffff" };
const TCG_CATEG = /^(Hive Games|Pok[eé]mon|TCGs|Yu-Gi-Oh)/; // etron-Produktkategorien der Sammelkartenspiele
const LIM = 5000;

const idOf = v => Array.isArray(v) ? +v[0] || 0 : +v || 0;
const nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const deDay = d => String(d || "").split("-").reverse().join(".");

// ---------- reine Planung (ohne etron testbar)
// S: { keep:Set, out:Set (ausgelaufen), abv:Set (Webshop-Kategorien „Abverkauf“) }
export function ausGroup(p, S) {
  if (S.out.has(p.id)) return "ausgelaufen";
  const cat = nameOf(p.categ_id);
  if (/abverkauf/i.test(cat) || (p.public_categ_ids || []).some(id => S.abv.has(id))) return "Abverkauf";
  return TCG_CATEG.test(cat) ? "TCG" : "";
}
// Kandidaten allein nach den Feldern am Artikel
export function preCand(items, S) {
  return items.filter(p => p.is_published && p.sale_ok && !(+p.qty_available > 0) && !(+p.incoming_qty > 0) && !(+p.outgoing_qty > 0)
    && !p.allow_out_of_stock_order && !p.is_preorder_product && !idOf(p.website_ribbon_id)
    && !S.keep.has(p.id) && ausGroup(p, S) && (S.out.has(p.id) || !(+p.reordering_min_qty > 0)));
}
// f: Artikel-IDs mit aktiver Regel / Bestellentwurf oder Zulauf / offenem Kundenauftrag / schon einmal lagernd
export function planDrop(cands, f, S) {
  return cands.filter(p => !f.po.has(p.id) && !f.so.has(p.id) && (S.out.has(p.id) || (!f.rule.has(p.id) && f.stocked.has(p.id))));
}
// Artikel mit unserem Band: back = Ware da, wieder freigeben; hand = jemand hat sie selbst freigegeben (Band weg), davon
// keep = ausverkauft freigegeben → bleibt künftig im Shop; adopt = fehlt in der Liste;
// lost = fehlt in der Liste und hat schon wieder Ware (nur anzeigen); clear = nicht von der App (z. B. Kopie eines Artikels)
export function planMarked(marked, logIds, stocked) {
  const r = { back: [], hand: [], keep: [], adopt: [], lost: [], clear: [] };
  for (const p of marked) {
    if (p.active === false) continue;
    const qty = +p.qty_available > 0;
    if (p.is_published) { r.hand.push(p); if (!qty && !p.allow_out_of_stock_order && !p.is_preorder_product) r.keep.push(p); }
    else if (logIds.has(p.id)) { if (qty && p.sale_ok) r.back.push(p); }
    else if (stocked.has(p.id)) (qty ? r.lost : r.adopt).push(p);
    else r.clear.push(p);
  }
  return r;
}

// ---------- etron
const AS = { busy: false, err: "", res: null, q: "", hits: null };
export function ausCfg(X) { return { on: true, keep: [], out: [], log: [], ask: null, ...(X.config()?.webshopAus || {}) }; }
// Nur die geänderten Felder speichern, damit Eingaben an einem anderen PC nicht überschrieben werden
const save = (X, v) => X.patchConfig("webshopAus", v);
const trimLog = L => { let n = 0; return L.filter(l => !l.back || ++n <= 200); }; // noch entfernte Artikel nie kürzen
const short = p => ({ id: p.id, name: String(p.name || "").slice(0, 120), ref: String(p.default_code || "") });
const F = ["id", "name", "default_code", "categ_id", "public_categ_ids", "qty_available", "incoming_qty", "outgoing_qty", "reordering_min_qty", "allow_out_of_stock_order", "is_preorder_product", "website_ribbon_id", "is_published", "sale_ok", "active", "bundle_line_ids"];

// Liste lesen; abgeschnitten = Fehler, damit nie mit halben Daten entschieden wird
async function read(X, c, model, domain, fields) {
  const r = await X.ewCall(c, "GET", "/search_read/" + model, { domain, fields, limit: LIM }); const rows = X.ewList(r);
  if (!Array.isArray(r) && !(r && (r.data || r.result || r.records))) throw new Error("unerwartete Antwort zu " + model);
  if (rows.length >= LIM) throw new Error("zu viele Einträge in " + model); return rows;
}
const readIds = async (X, c, model, field, ids, domain, fields) => { const o = []; for (const p of chunks([...new Set(ids)], 80)) o.push(...await read(X, c, model, [[field, "in", p], ...domain], fields)); return o; };
const write = (X, c, ids, vals) => X.ewCall(c, "POST", "/call/product.template/write", null, { ids, args: [vals], kwargs: {} });

async function ribbon(X, c, create) {
  const rows = (await read(X, c, "product.ribbon", [["html_class", "ilike", "vb-raus"]], ["id", "html_class"])).filter(r => String(r.html_class || "").split(/\s+/).includes("vb-raus"));
  if (rows.length || !create) return rows.map(r => +r.id);
  const r = await X.ewCall(c, "POST", "/create/product.ribbon", null, { values: RIB }), v = r?.result ?? r;
  const id = typeof v === "number" ? v : +(Array.isArray(v) ? v[0] : v?.id) || 0; if (!id) throw new Error("etron hat das Band nicht angelegt");
  X.dlog("INFO", `Webshop aus: Band angelegt (ID ${id})`); return [id];
}

// Fakten zu den Kandidaten. Bei Displays zählen auch die enthaltenen Booster (Regel, Zulauf, schon einmal lagernd).
async function facts(X, c, tmpls) {
  const f = { rule: new Set(), po: new Set(), so: new Set(), stocked: new Set() }; if (!tmpls.length) return f;
  const PF = ["id", "product_tmpl_id", "incoming_qty", "reordering_min_qty"], act = [["active", "in", [true, false]]];
  const own = await readIds(X, c, "product.product", "product_tmpl_id", tmpls.map(p => p.id), act, PF);
  const by = new Map(), add = (pid, tid) => { if (!by.has(pid)) by.set(pid, new Set()); by.get(pid).add(tid); };
  const tmplOf = new Map(own.map(p => [p.id, idOf(p.product_tmpl_id)])); for (const p of own) add(p.id, idOf(p.product_tmpl_id));
  const sets = tmpls.filter(p => (p.bundle_line_ids || []).length);
  if (sets.length) {
    const lineOf = new Map(sets.flatMap(p => p.bundle_line_ids.map(l => [l, p.id])));
    const lines = await readIds(X, c, "etron_bundle.bundle_line", "id", [...lineOf.keys()], [], ["id", "product_id"]);
    for (const l of lines) if (idOf(l.product_id)) add(idOf(l.product_id), lineOf.get(l.id));
    const comps = await readIds(X, c, "product.product", "id", lines.map(l => idOf(l.product_id)).filter(Boolean), act, PF);
    for (const p of comps) for (const t of by.get(p.id) || []) { if (+p.incoming_qty > 0) f.po.add(t); if (+p.reordering_min_qty > 0) f.rule.add(t); }
  }
  const pids = [...by.keys()], put = (set, rows) => { for (const r of rows) for (const t of by.get(idOf(r.product_id)) || []) set.add(t); };
  put(f.rule, await readIds(X, c, "stock.warehouse.orderpoint", "product_id", pids, [["active", "=", true], ["product_min_qty", ">", 0]], ["product_id"]));
  put(f.po, await readIds(X, c, "purchase.order.line", "product_id", pids, [["state", "in", ["draft", "sent", "to approve"]]], ["product_id"]));
  put(f.so, await readIds(X, c, "sale.order.line", "product_id", [...tmplOf.keys()], [["state", "=", "sale"], ["move_ids.state", "in", ["waiting", "confirmed", "partially_available", "assigned"]]], ["product_id"]));
  // schon einmal lagernd: erledigte Lagerbewegung ins Lager (je 20 Artikel, damit die Liste kurz bleibt)
  for (const p of chunks(pids, 20)) put(f.stocked, await read(X, c, "stock.move", [["product_id", "in", p], ["state", "=", "done"], ["location_dest_id.usage", "=", "internal"], ["location_id.usage", "!=", "internal"]], ["product_id"]));
  return f;
}

// Abgleich. dry = nur zeigen; only = Set der freigegebenen IDs (Antwort „Ja“ auf die Rückfrage), dann ohne Obergrenze
export async function syncAus(X, { dry = false, quiet = false, only = null } = {}) {
  if (AS.busy) return null; AS.busy = true; AS.err = ""; const hadAsk = !!ausCfg(X).ask; if (!quiet) X.rerender();
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    if (!await X.freshConfig()) throw new Error("Dropbox ist gerade nicht abgeglichen, darum nichts geändert.");
    const cfg = ausCfg(X), S = { keep: new Set(cfg.keep.map(k => +k.id)), out: new Set(cfg.out.map(k => +k.id)), abv: new Set() };
    S.abv = new Set((await read(X, c, "product.public.category", [], ["id", "display_name"])).filter(k => /abverkauf/i.test(String(k.display_name || ""))).map(k => +k.id));
    let ribs = await ribbon(X, c, false);
    // 1) Schon herausgenommene Artikel: wieder Ware da? von Hand freigegeben?
    const marked = ribs.length ? await read(X, c, "product.template", [["active", "in", [true, false]], ["website_ribbon_id", "in", ribs]], F) : [];
    const logIds = new Set(cfg.log.filter(l => !l.back).map(l => +l.id));
    const unknown = marked.filter(p => !p.is_published && !logIds.has(p.id));
    const M = planMarked(marked, logIds, unknown.length ? (await facts(X, c, unknown)).stocked : new Set());
    // 2) Neu ausverkaufte Artikel. Sets findet etron über „Bestand ≤ 0“ nicht, darum extra lesen und hier prüfen.
    const pub = [["is_published", "=", true], ["sale_ok", "=", true]];
    const items = [...await read(X, c, "product.template", [...pub, ["type", "=", "product"], ["qty_available", "<=", 0], ["website_ribbon_id", "=", false]], F),
      ...await read(X, c, "product.template", [...pub, ["bundle_line_ids", "!=", false]], F)];
    const cands = preCand([...new Map(items.map(p => [p.id, p])).values()], S);
    let drop = planDrop(cands, await facts(X, c, cands), S); if (only) drop = drop.filter(p => only.has(p.id));
    const ask = !only && drop.length > AUS_MAX;
    const res = { dry, at: new Date().toLocaleString("de-AT"), nDrop: drop.length, nBack: M.back.length, nHand: M.hand.length, ask, drop: drop.map(p => ({ ...short(p), why: ausGroup(p, S) })), back: M.back.map(short), lost: M.lost.map(short) };
    if (!dry) {
      // Liste nach jedem Schreibvorgang gleich speichern, damit sie auch bei einem Abbruch stimmt
      const upd = async (ids, fn) => { const s = new Set(ids.map(p => p.id)); if (s.size) await save(X, { log: ausCfg(X).log.map(l => !l.back && s.has(+l.id) ? { ...l, ...fn } : l) }); };
      const addLog = async (L, why) => { if (!L.length) return; const s = new Set(L.map(p => p.id)); await save(X, { log: trimLog([...L.map(p => ({ ...short(p), at: today(), why: why(p) })), ...ausCfg(X).log.filter(l => l.back || !s.has(+l.id))]) }); };
      if (M.clear.length) { await write(X, c, M.clear.map(p => p.id), { website_ribbon_id: false }); X.dlog("WARN", "Webshop aus: Band bei fremden Artikeln entfernt: " + M.clear.map(p => p.id).join(", ")); }
      if (M.hand.length) { await write(X, c, M.hand.map(p => p.id), { website_ribbon_id: false }); await upd(M.hand, { back: today(), hand: true });
        const k = ausCfg(X).keep, n = M.keep.filter(p => !k.some(x => +x.id === p.id)); if (n.length) await save(X, { keep: [...k, ...n.map(short)] }); }
      if (M.back.length) { await write(X, c, M.back.map(p => p.id), { is_published: true, website_ribbon_id: false }); await upd(M.back, { back: today() }); }
      await addLog(M.adopt, () => "übernommen");
      if (ask) { const key = L => L.map(p => p.id).sort((a, b) => a - b).join(); if (!cfg.ask || key(cfg.ask.list) !== key(drop)) await save(X, { ask: { at: today(), list: drop.map(p => ({ ...short(p), why: ausGroup(p, S) })) } }); }
      else {
        if (drop.length) { if (!ribs.length) ribs = await ribbon(X, c, true);
          for (const P of chunks(drop, 100)) {
            // direkt vor dem Schreiben noch einmal lesen (jemand könnte den Artikel inzwischen geändert haben)
            const L = preCand(await read(X, c, "product.template", [["id", "in", P.map(p => p.id)]], F), S); if (!L.length) continue;
            await write(X, c, L.map(p => p.id), { is_published: false, website_ribbon_id: ribs[0] }); await addLog(L, p => ausGroup(p, S)); } }
        if (ausCfg(X).ask) await save(X, { ask: null });
      }
      lastRun(Date.now());
    }
    X.dlog("INFO", `Webshop aus${dry ? " (Vorschau)" : ""}: geprüft ${items.length}, Kandidaten ${cands.length}, raus ${ask ? "Rückfrage " : ""}${drop.length}, zurück ${M.back.length}${M.lost.length ? ", ohne Listeneintrag " + M.lost.map(p => p.id).join("/") : ""}, von Hand ${M.hand.length}`);
    return AS.res = res;
  } catch (e) { AS.err = String(e.message || e).slice(0, 300); X.dlog("WARN", "Webshop aus: " + AS.err); return null; }
  finally { AS.busy = false; if (!quiet || (AS.res?.ask && !hadAsk)) X.rerender(); }
}

// Antwort auf die Rückfrage: Ja = genau diese Artikel (soweit noch ausverkauft) heraus, Nein = alle auf „immer im Shop lassen“
export async function askAnswer(X, yes) {
  const L = ausCfg(X).ask?.list || []; if (!L.length) return null;
  if (yes) return syncAus(X, { only: new Set(L.map(p => +p.id)) });
  const k = ausCfg(X).keep; await save(X, { ask: null, keep: [...k, ...L.filter(p => !k.some(x => +x.id === +p.id)).map(({ id, name, ref }) => ({ id, name, ref }))] }); X.rerender(); return true;
}

// Stündlich, solange die App offen ist (letzter Lauf nur lokal auf diesem PC)
const lastRun = t => { try { if (t) localStorage.setItem("vb.wsAusLast", String(t)); return +localStorage.getItem("vb.wsAusLast") || 0; } catch (e) { return t || 0; } };
export function ausDaily(X) { try { if (X.etronOn() && ausCfg(X).on && Date.now() - lastRun() > 55 * 60000) syncAus(X, { quiet: true }); } catch (e) {} }

// ---------- Anzeige
// Rückfrage „ungewöhnlich viele“ (Seite Produkte und Einstellungen)
export function ausHtml(X) {
  const a = ausCfg(X).ask, esc = X.esc; if (!a?.list?.length) return "";
  return `<div class="note bad" style="margin:8px 0"><b>Webshop: ${a.list.length} ausverkaufte Artikel auf einmal, bitte prüfen.</b> Das ist ungewöhnlich viel, darum hat die App noch nichts herausgenommen.
    <details><summary>Artikel zeigen</summary>${a.list.map(p => `<div>• ${esc(p.name)} <span class="muted">${esc(p.ref)} · ${esc(p.why)}</span></div>`).join("")}</details>
    ${X.canEdit() ? `<div class="row" style="margin-top:6px;gap:6px"><button id="wa-yes" class="pri sm" ${AS.busy ? "disabled" : ""}>Ja, aus dem Webshop nehmen</button><button id="wa-no" class="sm" ${AS.busy ? "disabled" : ""}>Nein, alle immer im Shop lassen</button></div>` : ""}</div>`;
}
export function bindAusAsk(X) {
  const y = document.querySelector("#wa-yes"), n = document.querySelector("#wa-no"); if (!y) return;
  y.onclick = () => { if (!X.etronOn()) return X.toast("etron ist nicht verbunden (Erweiterung)."); askAnswer(X, true).then(r => X.toast(r ? `${r.nDrop} Artikel aus dem Webshop genommen` : "Nicht geklappt, siehe Einstellungen → Webshop")); };
  n.onclick = () => askAnswer(X, false).then(() => X.toast("Die Artikel bleiben im Shop"));
}
export function ausPanel(X) {
  const cfg = ausCfg(X), esc = X.esc, ed = X.canEdit(), r = AS.res, dis = AS.busy ? "disabled" : "";
  const pills = (L, k) => L.length ? L.map(p => `<span class="pill">${esc(p.name)}${ed ? ` <a href="#" data-wadel="${k}:${+p.id}" title="von der Liste nehmen">✕</a>` : ""}</span>`).join(" ") : `<span class="muted">keine</span>`;
  const row = p => `<div>• ${esc(p.name)} <span class="muted">${esc(p.ref)}${p.why ? " · " + esc(p.why) : ""}</span></div>`;
  const out = cfg.log.filter(l => !l.back), back = cfg.log.filter(l => l.back);
  const res = r ? `<div class="note" style="margin-top:8px"><b>${r.dry ? "Vorschau" : "Abgleich"} ${esc(r.at)}</b>: ${r.ask ? `<b>${r.nDrop}</b> Artikel wären ausverkauft, die App fragt zuerst` : `${r.dry ? "würde" : "✓"} <b>${r.nDrop}</b> herausnehmen`}, <b>${r.nBack}</b> wieder freigeben.${r.drop.map(row).join("")}${r.back.length ? `<div><b>Wieder da:</b></div>${r.back.map(row).join("")}` : ""}${r.lost.length ? `<div class="bad"><b>Haben wieder Ware, stehen aber nicht auf der Liste der App (bitte in etron selbst freigeben):</b></div>${r.lost.map(row).join("")}` : ""}</div>` : "";
  const hits = AS.hits ? (AS.hits.length ? AS.hits.map(p => `<div class="row" style="gap:6px;margin-top:4px"><span>${esc(p.name)} <span class="muted">${esc(p.ref)}</span></span><button class="sm" data-waadd="keep:${+p.id}">immer im Shop lassen</button><button class="sm" data-waadd="out:${+p.id}">ausgelaufen</button></div>`).join("") : `<div class="muted">Nichts gefunden.</div>`) : "";
  return `<div class="panel"><h2>Webshop: ausverkaufte Artikel</h2>
    <p class="muted">TCG- und Abverkaufsartikel ohne Nachbestellregel verschwinden aus dem Webshop, sobald sie ausverkauft sind und nichts mehr bestellt ist. Andere Artikel nur, wenn du sie unten als „ausgelaufen“ markierst.
      Kommt wieder Ware, gibt die App sie selbst wieder frei. In etron ändert sich nur die Webshop-Freigabe, archiviert oder gelöscht wird nichts.</p>
    <p class="muted">Im Shop bleiben Vorbestellungen, „Verkauf fortsetzen“, Artikel mit offener Bestellung oder offenem Kundenauftrag und Neuheiten, die noch nie lagernd waren. Sind es mehr als ${AUS_MAX} auf einmal, fragt die App zuerst. Läuft stündlich, solange die App offen ist.</p>
    ${ausHtml(X)}
    <div class="row" style="gap:6px;flex-wrap:wrap"><b>Immer im Shop lassen:</b> ${pills(cfg.keep, "keep")}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px"><b>Ausgelaufen:</b> ${pills(cfg.out, "out")}</div>
    ${ed ? `<form id="wa-find" class="row" style="gap:6px;margin-top:8px"><input id="wa-q" value="${esc(AS.q)}" placeholder="Artikelname, Nummer oder EAN"><button class="sm" ${dis}>Artikel suchen</button></form>${hits}` : ""}
    <div class="row" style="margin-top:8px"><button id="wa-dry" ${dis}>Vorschau</button>${ed ? `<button id="wa-run" class="pri" ${dis}>Jetzt abgleichen</button>` : ""}
      <label class="row" style="gap:6px"><input type="checkbox" id="wa-on" ${cfg.on ? "checked" : ""} ${ed ? "" : "disabled"}> automatisch (stündlich)</label>${AS.busy ? `<span class="muted">läuft …</span>` : ""}</div>
    ${AS.err ? `<div class="note bad">${esc(AS.err)}</div>` : ""}${res}
    <details style="margin-top:8px"><summary>Von der App herausgenommen: ${out.length}</summary>${out.map(p => `<div class="row" style="gap:6px"><span>${esc(deDay(p.at))} · ${esc(p.name)} <span class="muted">${esc(p.ref)} · ${esc(p.why)}</span></span>${ed ? `<button class="sm" data-waback="${+p.id}" ${dis}>zurück in den Shop</button>` : ""}</div>`).join("")}</details>
    ${back.length ? `<details><summary>Wieder im Shop: ${back.length}</summary>${back.map(p => `<div>${esc(deDay(p.back))} · ${esc(p.name)} <span class="muted">${esc(p.ref)}${p.hand ? " · von Hand" : ""}</span></div>`).join("")}</details>` : ""}</div>`;
}
export function bindAus(X) {
  const $ = s => document.querySelector(s), all = (s, f) => document.querySelectorAll(s).forEach(f); if (!$("#wa-dry")) return;
  const off = () => { if (X.etronOn()) return false; X.toast("etron ist nicht verbunden (Erweiterung)."); return true; };
  bindAusAsk(X);
  $("#wa-dry").onclick = () => { if (!off()) syncAus(X, { dry: true }); };
  if ($("#wa-run")) $("#wa-run").onclick = () => { if (!off()) syncAus(X).then(r => r && X.toast(r.ask ? "Ungewöhnlich viele, bitte zuerst bestätigen" : `${r.nDrop} herausgenommen, ${r.nBack} wieder freigegeben`)); };
  $("#wa-on").onchange = async e => { await save(X, { on: e.target.checked }); X.rerender(); };
  if ($("#wa-find")) $("#wa-find").onsubmit = async e => { e.preventDefault(); if (off()) return; const q = AS.q = $("#wa-q").value.trim(); if (q.length < 2) return; AS.err = "";
    try { const c = await X.ewCfg(); AS.hits = X.ewList(await X.ewCall(c, "GET", "/search_read/product.template", { domain: ["|", "|", ["name", "ilike", q], ["default_code", "=", q], ["barcode", "=", q]], fields: ["id", "name", "default_code"], limit: 15 })).map(short); }
    catch (x) { AS.err = "Suche: " + String(x.message || x).slice(0, 200); } X.rerender(); };
  all("[data-waadd]", b => b.onclick = async () => { const [k, id] = b.dataset.waadd.split(":"), p = (AS.hits || []).find(h => h.id === +id); if (!p) return; const cfg = ausCfg(X), o = k === "keep" ? "out" : "keep";
    await save(X, { [k]: [...cfg[k].filter(x => +x.id !== p.id), p], [o]: cfg[o].filter(x => +x.id !== p.id) }); AS.hits = null; AS.q = ""; X.rerender(); });
  all("[data-wadel]", a => a.onclick = async ev => { ev.preventDefault(); const [k, id] = a.dataset.wadel.split(":"); await save(X, { [k]: ausCfg(X)[k].filter(x => +x.id !== +id) }); X.rerender(); });
  all("[data-waback]", b => b.onclick = async () => { if (off()) return; b.disabled = true; try { await backByHand(X, +b.dataset.waback); X.toast("Wieder im Webshop, bleibt jetzt immer drin"); } catch (e) { AS.err = String(e.message || e).slice(0, 200); } X.rerender(); });
}
// Knopf „zurück in den Shop“: freigeben und auf „immer im Shop lassen“ (sonst fiele der Artikel gleich wieder heraus)
export async function backByHand(X, id) {
  const p = ausCfg(X).log.find(l => !l.back && +l.id === id); if (!p) return;
  const cfg = ausCfg(X); await save(X, { keep: [...cfg.keep.filter(x => +x.id !== id), { id, name: p.name, ref: p.ref }], out: cfg.out.filter(x => +x.id !== id) });
  await write(X, await X.ewCfg(), [id], { is_published: true, website_ribbon_id: false });
  await save(X, { log: ausCfg(X).log.map(l => !l.back && +l.id === id ? { ...l, back: today(), hand: true } : l) });
}
