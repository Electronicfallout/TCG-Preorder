import { cmOrderStates, verLess } from './cardmarket.js';
// Abholungen (Tommy, 03.12.): etron-Aufträge, deren Ware reserviert („Bereit“) aber noch nicht ausgeliefert/abgeholt ist.
// Die App erinnert die Kunden: lokale Aufträge per WhatsApp (halbautomatisch, gesendet wird von Hand),
// Onlineshop-Aufträge ausschließlich per E-Mail über etron (Nachricht im Auftrag an den Kunden).
// Jede Erinnerung wird als interne Notiz „Abholerinnerung N per … am …“ im etron-Auftrag vermerkt. Daran zählt die App
// die Erinnerungen (kein Doppelversand, für alle Mitarbeiter sichtbar, auch in Hermes). In der App wird nichts gespeichert.
// Kundendaten werden nur im Browser angezeigt und nie ins Log geschrieben (nur Anzahlen und Auftrags-IDs).

const A = { data: null, busy: false, err: "", prog: "", show: "due", q: null, at: 0, badge: null };
const MARK = "Abholerinnerung";
export const PICK_DEFAULTS = { first: 7, again: 7, max: 2, skip: "P0026751" };
// Versandkosten-Artikel (z. B. „Hermes Österreich“ P0026751) werden nie abgeholt: Auftragszeilen mit is_delivery
// und Artikel aus der Liste „nicht berücksichtigen“ (Artikelnummer oder Namensteil) zählen nicht (Tommy, 03.12.)
const skipList = cfg => String(cfg.skip || "").split(/[,;\n]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
const skipProd = (name, list) => { const n = String(name || "").toLowerCase(), code = (n.match(/^\[([^\]]+)\]/) || [])[1] || ""; return list.some(x => x === code || n.includes(x)); };

const idOf = v => Array.isArray(v) ? +v[0] : +v || 0;
const nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";
const day = s => String(s || "").slice(0, 10);
const daysSince = (d, today) => d ? Math.max(0, Math.round((Date.parse(today + "T12:00:00Z") - Date.parse(day(d) + "T12:00:00Z")) / 864e5)) : null;
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const PICKUP_RX = /abhol|pick.?up|selbst|im shop|click.?(&|and|und)?.?collect/i;
const stripHtml = h => String(h || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const htmlOf = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");
const waNum = tel => { let t = String(tel || "").replace(/[^\d+]/g, ""); if (!t) return ""; return t.startsWith("+") ? t.slice(1) : t.startsWith("00") ? t.slice(2) : t.startsWith("0") ? "43" + t.slice(1) : t; };

// vb-v361 (Tommy, 17.12.): Kundenreferenz (client_order_ref) zeigen. Die Sync-Software trägt dort die Cardmarket-Bestellnummer ein;
// reine Ziffern (6–12) werden ein Link zur Bestellung. Der Magic-Pfad öffnet Bestellungen aller Spiele (von Tommy getestet).
const CM_REF_RX = /^\s*(\d{6,12})\s*$/;
export function refHtml(ref, esc) { const r = String(ref || "").trim(); if (!r) return ""; const m = r.match(CM_REF_RX);
  return m ? `<a href="https://www.cardmarket.com/de/Magic/Orders/${m[1]}" target="_blank" rel="noopener" title="Cardmarket-Bestellung öffnen">CM ${m[1]} ↗</a>` : `<span class="muted" title="Kundenreferenz">Ref. ${esc(r)}</span>`; }
const orderUrl = id => A.base ? `${A.base}/web#id=${id}&model=sale.order&view_type=form` : "#abholungen";
export function pickCfg(X) { return { ...PICK_DEFAULTS, ...(X.config()?.abholung || {}) }; }

// Status eines Auftrags: fällig / wartet / nicht abgeholt (alle Erinnerungen verschickt)
function stateOf(o, cfg, today) {
  if (o.kind === "ship") return { k: "ship", t: "Versand offen" };
  const n = o.rem.length, last = n ? o.rem[n - 1].date : null, since = last ? daysSince(last, today) : null;
  if (n >= cfg.max) return since >= cfg.again ? { k: "gone", t: `nicht abgeholt (${n} Erinnerungen)` } : { k: "wait", t: `${n}. Erinnerung vor ${since} Tagen` };
  if (!n) return o.days >= cfg.first ? { k: "due", t: "1. Erinnerung fällig" } : { k: "wait", t: `1. Erinnerung in ${cfg.first - o.days} Tagen` };
  return since >= cfg.again ? { k: "due", t: `${n + 1}. Erinnerung fällig` } : { k: "wait", t: `${n + 1}. Erinnerung in ${cfg.again - since} Tagen` };
}

// ---------- etron lesen
export async function loadPickups(X, quiet) {
  if (A.busy) return; A.busy = true; A.err = ""; A.prog = "Anmelden …"; if (!quiet) X.rerender();
  const prog = t => { A.prog = t; const el = document.getElementById("ab-prog"); if (el) el.textContent = t; };
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    { let u = String(c.url || "").trim().replace(/\/+$/, ""); const i = u.indexOf("/api/"); if (i > 0) u = u.slice(0, i); A.base = u; }
    const call = (m, params) => X.ewCall(c, "GET", "/search_read/" + m, params).then(X.ewList);
    const fieldsOf = async m => { try { const r = await X.ewCall(c, "POST", `/call/${m}/fields_get`, null, { ids: [], args: [], kwargs: { attributes: ["type"] } }); const v = r?.result ?? r; return v && typeof v === "object" ? new Set(Object.keys(v)) : null; } catch (e) { return null; } };
    // 1) Warenausgänge zu Aufträgen mit reservierter Ware
    prog("Lieferungen lesen …");
    const mf = await fieldsOf("stock.move");
    const resF = ["reserved_availability", "quantity", "forecast_availability"].find(f => mf?.has(f)) || "reserved_availability";
    const mv = await call("stock.move", { domain: ["&", "&", "&", ["picking_code", "=", "outgoing"], ["state", "in", ["assigned", "partially_available"]], ["sale_line_id", "!=", false], ["picking_id", "!=", false]], fields: ["id", "product_id", "product_uom_qty", resF, "picking_id", "sale_line_id", "state"], limit: 3000 });
    const res = m => +m[resF] || (m.state === "assigned" ? +m.product_uom_qty || 0 : 0);
    // Versandkosten-Zeilen (sale.order.line.is_delivery) und Artikel aus „nicht berücksichtigen“ weglassen
    const slf = await fieldsOf("sale.order.line"), dl = new Set();
    if (slf?.has("is_delivery")) { const sl = [...new Set(mv.map(m => idOf(m.sale_line_id)))]; for (const ch of chunks(sl, 300)) for (const l of await call("sale.order.line", { domain: ["&", ["id", "in", ch], ["is_delivery", "=", true]], fields: ["id"], limit: 1000 })) dl.add(+l.id); }
    const skip = skipList(pickCfg(X)), mv0 = mv.filter(m => res(m) > 0);
    const moves = mv0.filter(m => !dl.has(idOf(m.sale_line_id)) && !skipProd(nameOf(m.product_id), skip));
    if (mv0.length > moves.length) X.dlog("INFO", `Abholungen: ${mv0.length - moves.length} Versandkosten-/ausgeschlossene Zeilen übersprungen`);
    // seit wann reserviert: ältestes Reservierungs-Detail (stock.move.line) je Bewegung
    prog(`Reservierungen lesen (${moves.length}) …`);
    const since = new Map();
    for (const ch of chunks(moves.map(m => m.id), 300)) for (const l of await call("stock.move.line", { domain: [["move_id", "in", ch]], fields: ["move_id", "create_date"], limit: 5000 })) {
      const k = idOf(l.move_id), d = day(l.create_date); if (d && (!since.has(k) || d < since.get(k))) since.set(k, d); }
    // 2) Lieferscheine → Auftrag
    const pkIds = [...new Set(moves.map(m => idOf(m.picking_id)))];
    const pk = new Map();
    for (const ch of chunks(pkIds, 300)) for (const p of await call("stock.picking", { domain: [["id", "in", ch]], fields: ["id", "name", "sale_id", "scheduled_date", "state"], limit: 1000 })) pk.set(+p.id, p);
    // 3) Aufträge
    prog("Aufträge lesen …");
    const sof = await fieldsOf("sale.order");
    const of = ["id", "name", "partner_id", "state", "date_order", ...["website_id", "carrier_id", "team_id", "client_order_ref"].filter(f => !sof || sof.has(f))];
    const soIds = [...new Set([...pk.values()].map(p => idOf(p.sale_id)).filter(Boolean))];
    const orders = new Map();
    for (const ch of chunks(soIds, 200)) for (const o of await call("sale.order", { domain: [["id", "in", ch]], fields: of, limit: 500 })) if (o.state === "sale" || o.state === "done") orders.set(+o.id, o);
    // 4) Kunden (Telefon/E-Mail nur für den Versand, nichts wird gespeichert)
    const ptIds = [...new Set([...orders.values()].map(o => idOf(o.partner_id)).filter(Boolean))];
    const partners = new Map(), pf = await fieldsOf("res.partner");
    const pfl = ["id", "name", "phone", "mobile", "email", ...["firstname", "lastname"].filter(f => pf?.has(f))];
    for (const ch of chunks(ptIds, 200)) for (const p of await call("res.partner", { domain: [["id", "in", ch]], fields: pfl, limit: 500 })) partners.set(+p.id, p);
    // 5) bisherige Erinnerungen (interne Notizen „Abholerinnerung …“)
    prog("Erinnerungen lesen …");
    const rem = new Map();
    for (const ch of chunks([...orders.keys()], 200)) for (const m of await call("mail.message", { domain: ["&", "&", ["model", "=", "sale.order"], ["res_id", "in", ch], ["body", "ilike", MARK]], fields: ["res_id", "date", "body"], limit: 2000, order: "date asc" })) {
      const t = stripHtml(m.body); if (!t.startsWith(MARK)) continue; const k = +m.res_id; if (!rem.has(k)) rem.set(k, []); rem.get(k).push({ date: day(m.date), via: /E-Mail/i.test(t) ? "E-Mail" : /WhatsApp/i.test(t) ? "WhatsApp" : "" }); }
    // zusammenbauen: je Auftrag
    const out = new Map(), today = X.today();
    for (const m of moves) {
      const p = pk.get(idOf(m.picking_id)); const so = p && orders.get(idOf(p.sale_id)); if (!so) continue;
      let o = out.get(so.id);
      if (!o) { const pt = partners.get(idOf(so.partner_id)) || {}; const carrier = nameOf(so.carrier_id), web = !!so.website_id && so.website_id !== false;
        const ship = !!carrier && !PICKUP_RX.test(carrier);
        o = { id: +so.id, name: so.name, ref: so.client_order_ref && so.client_order_ref !== false ? String(so.client_order_ref) : "", partnerId: idOf(so.partner_id), cust: pt.name || nameOf(so.partner_id), first: pt.firstname || String(pt.name || "").trim().split(/\s+/)[0] || "", last: pt.lastname || "",
          tel: [pt.mobile, pt.phone].find(x => x && x !== false) || "", mail: pt.email && pt.email !== false ? pt.email : "", web, carrier,
          kind: ship ? "ship" : web ? "mail" : "wa", items: [], since: null, rem: rem.get(+so.id) || [] };
        out.set(so.id, o); }
      const d = since.get(m.id) || day(p.scheduled_date); if (d && (!o.since || d < o.since)) o.since = d;
      const nm = nameOf(m.product_id).replace(/^\[[^\]]*\]\s*/, ""), q = res(m); const it = o.items.find(x => x.name === nm); if (it) it.qty += q; else o.items.push({ name: nm, qty: q });
    }
    for (const o of out.values()) { o.days = daysSince(o.since, today) ?? 0; if (o.kind === "wa" && !waNum(o.tel) && o.mail) o.kind = "mail"; }
    A.data = [...out.values()]; A.at = Date.now();
    X.dlog("INFO", `Abholungen: ${A.data.length} Aufträge mit bereiter Ware (${moves.length} Bewegungen, ${[...rem.values()].reduce((t, r) => t + r.length, 0)} Erinnerungen)`);
  } catch (e) { A.err = String(e.message || e); X.dlog("ERROR", "Abholungen laden: " + A.err.slice(0, 300)); }
  finally { A.busy = false; A.prog = ""; updateBadge(X); if (!quiet || X.isPage()) X.rerender(); }
}

export function updateBadge(X) {
  const a = document.querySelector('#nav a[data-v="abholungen"]'); if (!a) return;
  const cfg = pickCfg(X), today = X.today(), n = (A.data || []).filter(o => stateOf(o, cfg, today).k === "due").length;
  a.innerHTML = `Abholungen${n ? ` <span class="pill s-Warteliste" title="${n} Abhol-Erinnerungen fällig" style="font-size:11px;padding:0 6px">${n}</span>` : ""}`;
}

// ---------- Text
function tplOf(X) { const t = X.templates(); return t.find(x => x.id === "t-erinnerung-auftrag") || t.find(x => x.id === "t-erinnerung"); }
function fill(X, text, o) {
  const items = o.items.map(i => `${i.qty % 1 ? i.qty : Math.round(i.qty)}x ${i.name}`).join(", ");
  const total = o.items.reduce((t, i) => t + i.qty, 0);
  const map = { Vorname: o.first, Nachname: o.last, Name: o.cust, Produkt: items, Artikel: items, "Stück": String(total), Stueck: String(total), Menge: String(total), Spiel: "", Auftrag: o.name, Tage: String(o.days), Seit: X.fmtDate(o.since), Mitarbeiter: X.staffName(), Datum: X.fmtDate(X.today()), Tag: X.fmtDate(X.today()) };
  // „{Stück}x {Spiel} {Produkt}“ aus der Vorbestellungs-Vorlage → Artikelliste mit Mengen
  return String(text).replace(/\{St(?:ü|ue)ck\}\s*x\s*\{Spiel\}\s*\{Produkt\}/g, items).replace(/\{([\wÄÖÜäöüß]+)\}/g, (m, k) => k in map ? map[k] : m)
    .replace(/ {2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"); }

// ---------- in etron vermerken / E-Mail senden
async function post(X, oid, kw) { const c = await X.ewCfg(); return X.ewCall(c, "POST", "/call/sale.order/message_post", null, { ids: [oid], args: [], kwargs: kw }); }
async function note(X, o, via) { const n = o.rem.length + 1; const txt = `${MARK} ${n} per ${via} am ${X.fmtDate(X.today())}${X.staffName() ? " (" + X.staffName() + ")" : ""}`;
  await post(X, o.id, { body: htmlOf(txt), message_type: "comment", subtype_xmlid: "mail.mt_note" }); o.rem.push({ date: X.today(), via }); X.dlog("INFO", `Abholerinnerung ${n} per ${via} vermerkt (Auftrag ${o.id})`); }
async function sendMail(X, o, text) {
  if (!o.partnerId) throw new Error("Auftrag ohne Kunde");
  await post(X, o.id, { body: htmlOf(text), subject: `Erinnerung: Deine Bestellung ${o.name} liegt zur Abholung bereit`, message_type: "comment", subtype_xmlid: "mail.mt_comment", partner_ids: [o.partnerId] });
  X.dlog("INFO", `Abholerinnerung per E-Mail über etron gesendet (Auftrag ${o.id})`); }

// ---------- vb-v362 (Tommy, 17.12.): Reiter „Stornierte CM-Aufträge“, nur lesen.
// Auf Cardmarket stornierte Bestellungen, bei denen in etron noch etwas offen ist: Auftrag nicht storniert, Lieferung offen
// oder Rechnung gebucht. Kandidaten aus etron (damit nicht jede Cardmarket-Bestellung abgefragt werden muss):
//  a) Aufträge mit offener Ausgangslieferung (auch stornierte Aufträge), b) nicht stornierte Aufträge ganz ohne Lieferung,
//  c) stornierte Aufträge mit gebuchter Rechnung, d) nicht stornierte mit stornierter Lieferung. Nicht gefunden wird: nicht stornierter Auftrag mit erledigter Lieferung.
// Danach je Kandidat der Cardmarket-Status (Erweiterung, wie „Offene Aufträge“). Stornieren geht über Hermes.
const CS = { rows: null, busy: false, err: "", prog: "", at: 0, cand: 0, asked: 0 };
const SO_STATE = { draft: "Angebot", sent: "Angebot gesendet", sale: "Auftrag", done: "Gesperrt", cancel: "Storniert" };
const PK_STATE = { draft: "Entwurf", waiting: "wartet auf andere", confirmed: "wartet", assigned: "bereit", done: "erledigt", cancel: "storniert" };
const PAY_DE = { paid: "bezahlt", in_payment: "in Zahlung", not_paid: "nicht bezahlt", partial: "teilweise bezahlt", reversed: "gutgeschrieben" };
// Was ist in etron noch offen? o {state, inv}, pks [{name,state,code}], mv Map id → {name,type,state,pay}
export function cancelFlags(o, pks, mv) {
  const out = (pks || []).filter(p => !p.code || p.code === "outgoing");
  const open = out.filter(p => p.state !== "done" && p.state !== "cancel"), done = out.filter(p => p.state === "done");
  const inv = (o.inv || []).map(i => mv.get(i)).filter(m => m && m.type === "out_invoice" && m.state !== "cancel");
  const posted = inv.filter(m => m.state === "posted" && m.pay !== "reversed"), draft = inv.filter(m => m.state === "draft");
  const orderOpen = o.state !== "cancel";
  return { open, done, posted, draft, orderOpen, todo: orderOpen || open.length > 0 || posted.length > 0 };
}
async function loadCancelled(X) {
  if (CS.busy) return; CS.busy = true; CS.err = ""; CS.prog = "etron lesen …"; X.rerender();
  const prog = t => { CS.prog = t; const el = document.getElementById("cs-prog"); if (el) el.textContent = t; };
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    { let u = String(c.url || "").trim().replace(/\/+$/, ""); const i = u.indexOf("/api/"); if (i > 0) u = u.slice(0, i); A.base = u; }
    const call = (m, params) => X.ewCall(c, "GET", "/search_read/" + m, params).then(X.ewList);
    const ids = new Set();
    // a) offene Ausgangslieferungen mit Auftrag
    for (const p of await call("stock.picking", { domain: ["&", "&", ["picking_type_code", "=", "outgoing"], ["state", "not in", ["done", "cancel"]], ["sale_id.client_order_ref", "!=", false]], fields: ["sale_id"], limit: 20000 })) ids.add(idOf(p.sale_id));
    // b) nicht stornierte Cardmarket-Aufträge ohne Lieferung, c) stornierte mit gebuchter Rechnung
    for (const o of await call("sale.order", { domain: ["&", "&", ["client_order_ref", "!=", false], ["state", "in", ["draft", "sent", "sale", "done"]], ["picking_ids", "=", false]], fields: ["id"], limit: 20000 })) ids.add(+o.id);
    for (const o of await call("sale.order", { domain: ["&", "&", ["client_order_ref", "!=", false], ["state", "=", "cancel"], ["invoice_ids.state", "=", "posted"]], fields: ["id"], limit: 20000 })) ids.add(+o.id);
    // d) nicht stornierte Aufträge, deren Lieferung von Hand storniert wurde
    for (const p of await call("stock.picking", { domain: ["&", "&", "&", ["picking_type_code", "=", "outgoing"], ["state", "=", "cancel"], ["sale_id.state", "in", ["draft", "sent", "sale", "done"]], ["sale_id.client_order_ref", "!=", false]], fields: ["sale_id"], limit: 20000 })) ids.add(idOf(p.sale_id));
    prog("Aufträge lesen …");
    const orders = [];
    for (const ch of chunks([...ids].filter(Boolean), 200)) for (const o of await call("sale.order", { domain: [["id", "in", ch]], fields: ["id", "name", "state", "client_order_ref", "date_order", "amount_total", "invoice_ids"], limit: 500 })) {
      const ref = (String(o.client_order_ref || "").match(CM_REF_RX) || [])[1]; if (ref) orders.push({ id: +o.id, name: String(o.name || ""), state: o.state, ref, date: day(o.date_order), amount: +o.amount_total || 0, inv: (o.invoice_ids || []).map(Number) }); }
    prog(`Lieferungen und Rechnungen lesen (${orders.length}) …`);
    const pk = new Map();
    for (const ch of chunks(orders.map(o => o.id), 200)) for (const p of await call("stock.picking", { domain: [["sale_id", "in", ch]], fields: ["sale_id", "name", "state", "picking_type_code"], limit: 5000 })) { const k = idOf(p.sale_id); if (!pk.has(k)) pk.set(k, []); pk.get(k).push({ name: String(p.name || ""), state: p.state, code: p.picking_type_code }); }
    const mv = new Map();
    for (const ch of chunks([...new Set(orders.flatMap(o => o.inv))], 200)) for (const m of await call("account.move", { domain: [["id", "in", ch]], fields: ["id", "name", "move_type", "state", "payment_state"], limit: 1000 })) mv.set(+m.id, { name: String(m.name || ""), type: m.move_type, state: m.state, pay: m.payment_state });
    const cand = orders.map(o => ({ ...o, pks: pk.get(o.id) || [], ...cancelFlags(o, pk.get(o.id), mv) })).filter(o => o.todo);
    CS.cand = cand.length;
    // Cardmarket-Status, eine Anfrage je Bestellung (gemerkte stornierte/angekommene ohne Anfrage)
    const refs = [...new Set(cand.map(o => o.ref))];
    const r = await cmOrderStates(X, refs, prog, () => !X.isPage());
    if (refs.length && !r.states.size) throw new Error(r.err || "Abgebrochen (Seite verlassen?), nichts geprüft. Bitte neu laden.");
    CS.asked = r.asked; if (r.err) CS.err = r.err;
    CS.rows = cand.filter(o => r.states.get(o.ref) === "cancelled").sort((a, b) => a.date.localeCompare(b.date));
    CS.unknown = refs.filter(x => !r.states.has(x)).length;
    CS.at = Date.now();
    X.dlog("INFO", `Stornierte CM-Aufträge: ${CS.rows.length} von ${cand.length} Kandidaten (${r.asked} Cardmarket-Anfragen)`);
  } catch (e) { CS.err = String(e.message || e); X.dlog("ERROR", "Stornierte CM-Aufträge: " + CS.err.slice(0, 300)); }
  finally { CS.busy = false; CS.prog = ""; X.rerender(); }
}
function csHtml(X) {
  const { esc } = X, L = CS.rows;
  const intro = `<div class="note">Auf Cardmarket stornierte Bestellungen, bei denen in etron noch etwas offen ist: Auftrag nicht storniert, Lieferung offen oder Rechnung gebucht. Zum Erledigen auf die Cardmarket-Nummer klicken: Hermes zeigt dort „In etron stornieren“. Ist eine Rechnung gebucht, bitte selbst prüfen (Gutschrift). Die App ändert hier nichts.</div>`;
  const ext = X.extVer(), extLow = ext && ext !== "true" && verLess(ext, "1.52");
  const btn = `${extLow ? `<div class="note bad">Für den Cardmarket-Status braucht es die Chrome-Erweiterung 1.52 (jetzt ${esc(ext)}), siehe etron ▾ → Cardmarket → Cardmarket-Abgleich.</div>` : ""}<div class="row" style="gap:6px;margin:6px 0"><button class="sm ${L ? "" : "pri"}" id="cs-load" ${CS.busy || extLow ? "disabled" : ""}>${CS.busy ? "Lädt …" : L ? "↻ Neu laden" : "Laden"}</button>${CS.busy ? `<span class="muted" id="cs-prog">${esc(CS.prog)}</span>` : ""}</div>${CS.err ? `<div class="note bad">${esc(CS.err)}</div>` : ""}`;
  if (!L) return intro + btn + `<p class="muted">Fragt für jeden offenen Cardmarket-Auftrag den Cardmarket-Status ab (ca. 2 s je Auftrag, gemerkte Stornos ohne Anfrage).</p>`;
  const fmt = d => d ? d.split("-").reverse().join(".") : "";
  const pks = o => o.pks.filter(p => !p.code || p.code === "outgoing").map(p => `${esc(p.name)} <span class="${p.state !== "done" && p.state !== "cancel" ? "bad" : "muted"}">(${esc(PK_STATE[p.state] || p.state)})</span>`).join("<br>") || `<span class="muted">keine</span>`;
  const invs = o => [...o.posted.map(m => `<span class="bad">${esc(m.name)} gebucht, ${esc(PAY_DE[m.pay] || m.pay)}</span>`), ...o.draft.map(m => `${esc(m.name || "Entwurf")} <span class="muted">(Entwurf)</span>`)].join("<br>") || `<span class="muted">keine</span>`;
  const todo = o => o.posted.length ? "Rechnung gebucht: Gutschrift prüfen" : o.done.length ? "Lieferung schon erledigt: von Hand prüfen" : "auf Cardmarket „In etron stornieren“";
  return intro + btn + `<p class="muted" style="font-size:.85em">${CS.cand} offene Cardmarket-Aufträge geprüft, ${L.length} davon auf Cardmarket storniert${CS.asked ? ` (${CS.asked} Cardmarket-Anfragen)` : ""}${CS.unknown ? `, ${CS.unknown} ohne Cardmarket-Status (abgebrochen)` : ""}. Stand ${new Date(CS.at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })}.</p>
    ${CS.unknown ? `<div class="note bad">Unvollständig: ${CS.unknown} Bestellungen ohne Cardmarket-Status. Bitte neu laden.</div>` : ""}
    ${L.length ? `<div class="tablebox"><table><thead><tr><th>etron-Auftrag</th><th>Cardmarket</th><th>Datum</th><th class="n">Betrag</th><th>Auftrag</th><th>Lieferung</th><th>Rechnung</th><th>Zu tun</th></tr></thead><tbody>${L.map(o => `<tr>
      <td><a href="${esc(orderUrl(o.id))}" target="_blank" rel="noopener">${esc(o.name)}</a></td><td>${refHtml(o.ref, esc)}</td><td>${esc(fmt(o.date))}</td><td class="n">${o.amount.toFixed(2).replace(".", ",")} €</td>
      <td class="${o.orderOpen ? "bad" : ""}">${esc(SO_STATE[o.state] || o.state)}</td><td>${pks(o)}</td><td>${invs(o)}</td><td>${esc(todo(o))}</td></tr>`).join("")}</tbody></table></div>` : (CS.unknown ? "" : `<p class="muted">Keine: alle auf Cardmarket stornierten Bestellungen sind in etron sauber storniert.</p>`)}`;
}

// ---------- Seite
export function renderAbholungen(app, X) {
  const { esc } = X;
  if (!X.etronOn()) { app.innerHTML = `<div class="panel"><h1>Abholungen</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; X.extCheck().then(v => v && X.rerender()); return; }
  if (!A.data && !A.busy && !A.err) { loadPickups(X); }
  const cfg = pickCfg(X), today = X.today();
  const rows = (A.data || []).map(o => ({ o, s: stateOf(o, cfg, today) }));
  const cnt = k => rows.filter(r => r.s.k === k).length;
  const TABS = [["due", "Fällig"], ["wait", "Wartet noch"], ["gone", "Nicht abgeholt"], ["ship", "Versand offen"], ["all", "Alle"]];
  let list = A.show === "all" ? rows : rows.filter(r => r.s.k === A.show);
  list.sort((a, b) => b.o.days - a.o.days || a.o.name.localeCompare(b.o.name));
  const via = o => o.kind === "wa" ? "📱 WhatsApp" : o.kind === "mail" ? "✉ E-Mail" : "Versand";
  const remTxt = o => o.rem.length ? o.rem.map((r, i) => `${i + 1}. ${X.fmtDate(r.date)}${r.via ? " " + r.via : ""}`).join("<br>") : `<span class="muted">noch keine</span>`;
  const act = r => r.s.k === "ship" ? `<span class="muted" title="Onlineshop-Auftrag mit Versand (${esc(r.o.carrier)}): der Kunde holt nicht ab">verschicken</span>`
    : `<button class="sm${r.s.k === "due" ? " pri" : ""}" data-abone="${r.o.id}">${r.o.kind === "wa" ? "📱 Erinnern" : "✉ Erinnern"}</button>`;
  const dueN = cnt("due");
  app.innerHTML = `<div class="panel"><div class="row spread"><div><h1>Abholungen</h1><p class="sub">etron-Aufträge, deren Ware bereitliegt (reserviert), aber noch nicht abgeholt ist.${A.at ? ` Stand ${new Date(A.at).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })}.` : ""}</p></div>
    <span class="row" style="gap:6px">${dueN ? `<button class="pri" id="ab-go">🔔 Alle fälligen nacheinander (${dueN})</button>` : ""}<button id="ab-load" ${A.busy ? "disabled" : ""}>${A.busy ? "Lädt …" : "Neu laden"}</button></span></div>
    ${A.busy ? `<p class="muted" id="ab-prog">${esc(A.prog)}</p>` : ""}${A.err ? `<div class="note bad">${esc(A.err)}</div>` : ""}
    <div id="ab-q">${qHtml(X)}</div>
    <div class="row" style="gap:4px;flex-wrap:wrap">${TABS.map(([k, t]) => `<button class="sm${A.show === k ? " pri" : ""}" data-abtab="${k}">${t} (${k === "all" ? rows.length : cnt(k)})</button>`).join("")}<button class="sm${A.show === "cmstorno" ? " pri" : ""}" data-abtab="cmstorno">Stornierte CM-Aufträge${CS.rows ? ` (${CS.rows.length}${CS.unknown ? "+?" : ""})` : ""}</button></div>
    ${A.show === "cmstorno" ? csHtml(X) : A.data ? (list.length ? `<div class="tablebox"><table><thead><tr><th>Auftrag</th><th>Kunde</th><th>Bereit</th><th class="n">Tage</th><th>Kanal</th><th>Erinnerungen</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map(r => `<tr><td><a href="${esc(orderUrl(r.o.id))}" target="_blank" rel="noopener">${esc(r.o.name)}</a>${r.o.web ? ` <span class="pill" title="Onlineshop">Web</span>` : ""}${r.o.ref ? `<br>${refHtml(r.o.ref, esc)}` : ""}</td><td>${esc(r.o.cust)}<br><span class="muted">${esc(r.o.kind === "mail" ? r.o.mail : r.o.tel)}</span></td>
        <td>${r.o.items.map(i => `${i.qty % 1 ? i.qty : Math.round(i.qty)}x ${esc(i.name)}`).join("<br>")}</td><td class="n">${r.o.days}</td><td>${via(r.o)}</td><td>${remTxt(r.o)}</td><td>${esc(r.s.t)}</td><td>${act(r)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">Keine Aufträge in dieser Ansicht.</p>`) : ""}
    <p class="muted">Lokale Aufträge bekommen WhatsApp (ohne Handynummer E-Mail), Onlineshop-Aufträge nur E-Mail über etron. Onlineshop-Aufträge mit Versand (nicht Abholung) werden nicht erinnert. Jede Erinnerung steht als interne Notiz im etron-Auftrag. Vorlage: „${esc(tplOf(X)?.name || "-")}“ (Einstellungen → Nachrichtenvorlagen, Platzhalter {Vorname} {Produkt} {Auftrag} {Tage} {Mitarbeiter}).</p>
    <details class="muted"><summary>Einstellungen: 1. Erinnerung nach ${cfg.first} Tagen, dann alle ${cfg.again} Tage, höchstens ${cfg.max}${skipList(cfg).length ? ` · ohne ${esc(cfg.skip)}` : ""}</summary>
      <div class="row"><label>1. Erinnerung nach <input type="number" min="0" max="60" id="ab-first" value="${cfg.first}" style="width:60px"> Tagen</label>
      <label>weitere nach <input type="number" min="1" max="60" id="ab-again" value="${cfg.again}" style="width:60px"> Tagen</label>
      <label>höchstens <input type="number" min="1" max="10" id="ab-max" value="${cfg.max}" style="width:60px"> Erinnerungen</label></div>
      <label>Nicht berücksichtigen (Artikelnummern oder Namensteile, mit Komma getrennt, z. B. Versandkosten): <input id="ab-skip" value="${esc(cfg.skip || "")}" style="width:100%"></label>
      <p>Danach steht der Auftrag unter „Nicht abgeholt“, damit du entscheidest (anrufen, stornieren, Ware freigeben). Gilt für alle PCs.</p></details></div>`;
  bind(app, X, rows);
}

function startQ(X, os) { A.q = { list: os.map(o => o.id), i: 0, sent: 0, skip: 0, txt: null, txtI: -1, fb: "" }; }
function qCur() { const q = A.q; if (!q || q.i >= q.list.length) return null; return (A.data || []).find(o => o.id === q.list[q.i]) || null; }
function qHtml(X) {
  const q = A.q, { esc } = X; if (!q) return "";
  if (q.i >= q.list.length) return `<div class="panel"><div class="row spread"><h2>Abhol-Erinnerung: fertig</h2><button class="sm" id="abq-x">Schließen</button></div><p>${q.sent} erinnert und in etron vermerkt${q.skip ? `, ${q.skip} übersprungen` : ""}.</p></div>`;
  const o = qCur(); if (!o) { q.i++; return qHtml(X); }
  const t = tplOf(X); if (q.txtI !== q.i) { q.txt = t ? fill(X, t.text, o) : ""; q.txtI = q.i; }
  const wa = o.kind === "wa" ? waNum(o.tel) : "";
  return `<div class="panel"><div class="row spread"><h2>🔔 Abhol-Erinnerung${q.list.length > 1 ? ` · ${q.i + 1} von ${q.list.length}` : ""}</h2><button class="sm" id="abq-x">Beenden</button></div>
    <p><b>${esc(o.cust)}</b> <span class="muted">${esc(o.name)}${o.ref ? ` · ${refHtml(o.ref, esc)}` : ""} · ${o.days} Tage bereit · ${o.rem.length + 1}. Erinnerung per ${o.kind === "wa" ? "WhatsApp" : "E-Mail über etron"} · ${esc(o.kind === "wa" ? o.tel : o.mail || "keine E-Mail")}</span></p>
    ${o.kind === "mail" && !o.mail ? `<div class="note bad">Beim Kunden ist keine E-Mail-Adresse hinterlegt. Bitte anrufen und überspringen.</div>` : ""}
    <textarea id="abq-t" rows="7" style="width:100%">${esc(q.txt)}</textarea>
    <div class="row">${wa ? `<a class="btn pri" id="abq-wa" href="${esc(X.waLink(wa, q.txt))}" ${X.waTarget()}>WhatsApp öffnen</a>` : o.kind === "mail" && o.mail ? `<button class="pri" id="abq-mail">E-Mail über etron senden und weiter</button>` : ""}
      ${wa ? `<button id="abq-ok" ${q.fb === "opened" ? 'class="pri"' : ""}>Gesendet: in etron vermerken und weiter</button>` : ""}<button id="abq-skip">Überspringen</button>
      <span class="muted">${wa ? "In WhatsApp auf Senden drücken, dann hier „Gesendet“." : "Die E-Mail geht über etron an den Kunden und steht im Auftrag."}</span></div><div id="abq-fb"></div></div>`; }

function bind(app, X, rows) {
  const $ = s => app.querySelector(s); const redraw = () => X.rerender();
  app.querySelectorAll("[data-abtab]").forEach(b => b.onclick = () => { A.show = b.dataset.abtab; redraw(); });
  const ld = $("#ab-load"); if (ld) ld.onclick = () => loadPickups(X);
  const cs = $("#cs-load"); if (cs) cs.onclick = () => loadCancelled(X);
  const go = $("#ab-go"); if (go) go.onclick = () => { if (X.needStaff()) return; startQ(X, rows.filter(r => r.s.k === "due").map(r => r.o)); X.dlog("INFO", `Abhol-Erinnerung nacheinander: ${A.q.list.length}`); redraw(); };
  app.querySelectorAll("[data-abone]").forEach(b => b.onclick = () => { if (X.needStaff()) return; const o = (A.data || []).find(x => x.id === +b.dataset.abone); if (o) { startQ(X, [o]); redraw(); scrollTo(0, 0); } });
  const save = async () => { const v = id => Math.max(id === "ab-again" || id === "ab-max" ? 1 : 0, Math.min(60, parseInt($("#" + id).value, 10) || 0));
    const skipOld = pickCfg(X).skip, skip = $("#ab-skip").value.trim();
    await X.writeConfig("abholung", { first: v("ab-first"), again: v("ab-again"), max: v("ab-max"), skip }); X.toast("Gespeichert"); if (skip !== skipOld) loadPickups(X); else updateBadge(X); };
  ["#ab-first", "#ab-again", "#ab-max", "#ab-skip"].forEach(s => { const el = $(s); if (el) el.onchange = () => { if (X.needStaff()) return; save(); }; });
  const q = A.q; if (!q) return;
  const x = $("#abq-x"); if (x) x.onclick = () => { A.q = null; redraw(); };
  if (q.i >= q.list.length) return;
  const o = qCur(); if (!o) return;
  const ta = $("#abq-t"), wa = $("#abq-wa"), fb = $("#abq-fb");
  if (ta) ta.oninput = () => { q.txt = ta.value; if (wa) wa.href = X.waLink(waNum(o.tel), ta.value); };
  const next = () => { q.i++; q.fb = ""; updateBadge(X); redraw(); };
  const busy = (b, on) => { if (b) { b.disabled = on; if (on) b.textContent = "Bitte warten …"; } };
  if (wa) wa.onclick = e => { q.fb = "opened"; X.waTab(e, wa.href); const ok = $("#abq-ok"); if (ok) ok.classList.add("pri"); };
  const ok = $("#abq-ok"); if (ok) ok.onclick = async () => { busy(ok, true); try { await note(X, o, "WhatsApp"); q.sent++; next(); } catch (e) { busy(ok, false); ok.textContent = "Gesendet: in etron vermerken und weiter"; fb.innerHTML = `<div class="note bad">In etron nicht vermerkt: ${X.esc(e.message || e)}</div>`; } };
  const ml = $("#abq-mail"); if (ml) ml.onclick = async () => { busy(ml, true); try { await sendMail(X, o, q.txt); await note(X, o, "E-Mail"); q.sent++; next(); } catch (e) { busy(ml, false); ml.textContent = "E-Mail über etron senden und weiter"; fb.innerHTML = `<div class="note bad">Nicht gesendet: ${X.esc(e.message || e)}</div>`; } };
  const sk = $("#abq-skip"); if (sk) sk.onclick = () => { q.skip++; next(); };
}
