// Alte etron-Kunden archivieren (Tommy, 2.1.2027): vor dem Livegang am 2.1.2026 angelegt und seither nirgends verwendet.
// Läuft nur im Browser auf Tommys PC (nur mit seiner PIN). Kundendaten bleiben im Speicher dieser Seite, ins Protokoll kommen nur Nummern und Zähler.
// Gelöscht wird nie: archivieren = active false + Schlagwort TAG, zurückholen = active true und Schlagwort weg.
// Im Zweifel bleibt ein Kunde: JEDER Beleg zählt (auch stornierte), und kann eine wichtige Prüfung nicht gelesen werden, ist das Archivieren gesperrt.
import { norm, telKey } from './namen.js';
import { nameKey, mailKey, nameOf, cmRef } from './etkunden.js';

export const GOLIVE = "2026-01-01 23:00:00"; // 2.1.2026 0:00 in Österreich, etron rechnet in UTC
export const TAG = "Alte Kunden archiviert";
const KEEP_KEY = "vb.etaltKeep", PROBE_KEY = "vb.etaltProbe";
const MAX = 200, PROBE_MAX = 3, CH = 200, WCH = 50;
const ANY = ["active", "in", [true, false]];

// Warum ein Kunde bleibt (Reihenfolge = Anzeige)
export const REASONS = { guthaben: "Guthaben (Gutschein, E-Wallet, Gutschrift)", app: "Kunde in unserer App", auftrag: "Auftrag", rechnung: "Rechnung oder offene Buchung", kasse: "Kassenbeleg", lieferung: "Lieferung", sonst: "sonstiger Eintrag in etron",
  einkauf: "Lieferant oder Ankauf", firma: "Firma", gpsr: "Hersteller oder verantwortliche Person (GPSR)", mitarbeiter: "Mitarbeiter", webshop: "Webshop-Konto", cm: "Cardmarket-Name", neu: "neue Adresse seit dem Livegang", hand: "von dir auf „Bleibt“ gesetzt" };

// [Grund, Anzeige bei fehlendem Leserecht, Modell, Kontaktfelder, Zusatzbedingung, Pflicht]. Archivierte Einträge zählen überall mit (siehe hasActive)
export const SOURCES = [
  ["guthaben", "Guthaben", "loyalty.card", ["partner_id"], [["points", "!=", 0]], true],
  ["auftrag", "Aufträge", "sale.order", ["partner_id", "partner_invoice_id", "partner_shipping_id"], [], true],
  ["rechnung", "Rechnungen", "account.move", ["partner_id", "partner_shipping_id"], [], true],
  ["rechnung", "Buchungen", "account.move.line", ["partner_id"], [], true],
  ["kasse", "Kassenbelege", "pos.order", ["partner_id"], [], true],
  ["lieferung", "Lieferungen", "stock.picking", ["partner_id", "owner_id"], [], true],
  ["einkauf", "Einkaufsbestellungen", "purchase.order", ["partner_id"], [], true],
  ["einkauf", "Lieferanten bei Artikeln", "product.supplierinfo", ["partner_id"], [], true],
  ["gpsr", "Hersteller und GPSR bei Artikeln", "product.template", ["manufacturer_id", "responsible_partner_id", "product_provider_id"], [], true],
  ["rechnung", "Zahlungen", "account.payment", ["partner_id"], [], false],
  ["rechnung", "Online-Zahlungen", "payment.transaction", ["partner_id"], [], false],
  ["rechnung", "Gespeicherte Zahlungsarten", "payment.token", ["partner_id"], [], false],
  ["lieferung", "Lagerbewegungen", "stock.move", ["partner_id"], [], false],
  ["lieferung", "Eigentümer von Lagerware", "stock.quant", ["owner_id"], [], false],
  ["webshop", "Benutzer", "res.users", ["partner_id"], [], false],
  ["webshop", "Webshop-Merkliste", "product.wishlist", ["partner_id"], [], false],
  ["mitarbeiter", "Mitarbeiter", "hr.employee.public", ["work_contact_id", "address_id"], [], false],
  ["mitarbeiter", "Mitarbeiter (Privatadresse)", "hr.employee", ["address_home_id", "work_contact_id"], [], false],
  ["sonst", "Reparaturen", "repair.order", ["partner_id"], [], false],
  ["sonst", "Verkaufschancen", "crm.lead", ["partner_id"], [], false],
  ["sonst", "Kalender", "calendar.attendee", ["partner_id"], [], false],
  ["sonst", "Kassa-Knöpfe", "onr_pos.panel_button", ["customer_id"], [], false],
  ["sonst", "Lager", "stock.warehouse", ["partner_id"], [], false],
  ["firma", "Eigene Firma", "res.company", ["partner_id"], [], false],
  ["sonst", "Versandarten", "delivery.carrier", ["sender_address_id", "pickup_address_id"], [], false],
];
const PF = ["id", "name", "firstname", "lastname", "ref", "phone", "mobile", "email", "zip", "city", "create_date", "is_company", "parent_id", "supplier_rank", "manufacturer_rank", "partner_share", "employee", "user_ids", "active"];

// ---------- reine Helfer
export const m2o = v => +(Array.isArray(v) ? v[0] : v) || 0;
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const tels = p => [telKey(p.phone), telKey(p.mobile)].filter(Boolean);
export function appIndex(list) { const ids = new Set(), names = new Set(), tel = new Set(), mail = new Set();
  for (const a of list || []) { if (+a.etronId > 0) ids.add(+a.etronId); const k = nameKey(a.name); if (k) names.add(k); const t = telKey(a.phone); if (t) tel.add(t); const m = mailKey(a.email); if (m) mail.add(m); }
  return { ids, names, tel, mail }; }
// Gründe, die schon am Kontakt selbst zu sehen sind; "" = keiner
export function ownReason(p, ix) {
  if (p.is_company) return "firma";
  if (p.partner_share === false || p.employee) return "mitarbeiter";
  if (+p.supplier_rank > 0) return "einkauf";
  if (+p.manufacturer_rank > 0) return "gpsr";
  if (Array.isArray(p.user_ids) && p.user_ids.length) return "webshop";
  if (!(String(p.create_date || "") < GOLIVE) || !p.create_date) return "neu";
  if (cmRef(p.ref)) return "cm";
  if (ix.ids.has(+p.id) || ix.names.has(nameKey(nameOf(p))) || tels(p).some(t => ix.tel.has(t)) || ix.mail.has(mailKey(p.email))) return "app";
  return "";
}

// ---------- etron lesen
async function readAll(X, c, model, domain, fields, stop) { const out = []; let last = 0;
  for (let i = 0; i < 500; i++) { if (stop?.()) throw new Error("Abgebrochen.");
    const r = X.ewList(await X.ewCall(c, "GET", `/search_read/${model}`, { domain: [...domain, ["id", ">", last]], fields, limit: 1000, order: "id" }));
    if (!r.length) return out; out.push(...r); const n = Math.max(...r.map(x => +x.id)); if (!(n > last)) throw new Error(`etron liefert ${model} nicht weiter`); last = n; }
  throw new Error(`zu viele Einträge in ${model}`); }
const fieldsOf = async (X, c, model) => { const r = await X.ewCall(c, "POST", `/call/${model}/fields_get`, null, { args: [], kwargs: { attributes: ["type"] } }), F = r?.result ?? r ?? {}; if (!F.id) throw new Error(`Felder von ${model} nicht lesbar`); return F; };
// „Nur eigene Dokumente“ würde fremde Aufträge und Rechnungen still weglassen: dann lieber sperren
const SEE_ALL = "sales_team.group_sale_salesman_all_leads";
async function seesAll(X, c) { try { const r = await X.ewCall(c, "POST", "/call/res.users/has_group", null, { args: [SEE_ALL], kwargs: {} }); return (r?.result ?? r) === true; } catch (e) { X.dlog("WARN", "Alte Kunden: Rechte nicht lesbar: " + String(e.message || e).slice(0, 200)); return false; } }
const orDom = (fields, ids) => [...Array(fields.length - 1).fill("|"), ...fields.map(f => [f, "in", ids])];

// Hauptkontakte prüfen. Liefert je Kontakt: Unteradressen und Grund (leer = kann archiviert werden); miss = nicht lesbare Prüfungen
export async function evaluate(X, c, mains, { fields, say = () => {}, stop } = {}) {
  const info = new Map(mains.map(p => [+p.id, { p, kids: [], why: "" }])), root = new Map(mains.map(p => [+p.id, +p.id])), miss = [], lock = [];
  // Unteradressen (auch von Unteradressen) gehören zum Hauptkontakt. Schon archivierte werden mitgeprüft (könnten Belege haben), aber nicht verändert
  let level = [...info.keys()];
  while (level.length) { const next = []; say("Lese Unteradressen …");
    for (const part of chunks(level, CH)) for (const k of await readAll(X, c, "res.partner", [["parent_id", "in", part], ANY], fields, stop)) { const id = +k.id, r = root.get(m2o(k.parent_id)); if (!r || root.has(id)) continue; root.set(id, r); info.get(r).kids.push(k); next.push(id); }
    level = next; }
  const app = X.appCustomers(), ix = appIndex(app); if (!app.length) lock.push("Kunden unserer App"); if (!await seesAll(X, c)) lock.push("alle Aufträge (der API-Benutzer braucht in etron bei Verkauf „Alle Dokumente“)");
  for (const e of info.values()) for (const p of [e.p, ...e.kids]) e.why ||= ownReason(p, ix);
  for (const [i, [why, label, model, flds, extra, must]] of SOURCES.entries()) {
    const ids = [...root].filter(([, r]) => !info.get(r).why).map(([id]) => id); let ok = true;
    say(`Prüfe ${label} … (${i + 1}/${SOURCES.length})`);
    try { const hasActive = ids.length && (await fieldsOf(X, c, model)).active; for (const part of chunks(ids, Math.floor(CH / flds.length))) for (const r of await readAll(X, c, model, [...extra, ...(hasActive ? [ANY] : []), ...orDom(flds, part)], ["id", ...flds], stop)) for (const f of flds) { const e = info.get(root.get(m2o(r[f]))); if (e) e.why ||= why; } }
    catch (e) { if (stop?.()) throw new Error("Abgebrochen."); ok = false; X.dlog("WARN", `Alte Kunden: ${label} nicht lesbar: ${String(e.message || e).slice(0, 200)}`); }
    if (!ok) (must ? lock : miss).push(label); }
  return { info, miss, lock };
}
async function partnerFields(X, c) { const F = await fieldsOf(X, c, "res.partner");
  const f = PF.filter(k => F[k]); for (const k of ["create_date", "is_company", "parent_id", "supplier_rank", "partner_share", "user_ids", "ref"]) if (!f.includes(k)) throw new Error(`etron liefert das Feld „${k}“ nicht, Prüfung nicht möglich.`); return f; }
async function findTag(X, c) { const r = X.ewList(await X.ewCall(c, "GET", "/search_read/res.partner.category", { domain: [["name", "=", TAG], ANY], fields: ["id", "name"], limit: 5 })); return +r[0]?.id || 0; }
const idOf = r => { const v = r?.result ?? r; if (typeof v === "number") return v; if (Array.isArray(v)) return idOf(v[0]); if (v && typeof v === "object") return idOf(v.id ?? v.data); return parseInt(v, 10) || 0; };
const activeOf = async (X, c, ids) => { const m = new Map(); for (const part of chunks(ids, CH)) for (const p of await readAll(X, c, "res.partner", [["id", "in", part], ANY], ["id", "active"])) m.set(+p.id, !!p.active); return m; };
const writeP = (X, c, ids, vals) => X.ewCall(c, "POST", "/call/res.partner/write", null, { ids, args: [vals], kwargs: {} });
// Gruppen (Kunde samt Unteradressen) schreiben; lehnt etron ein Paket ab, einzeln versuchen. Danach in etron nachlesen, was wirklich gilt.
async function writeGroups(X, c, groups, vals, want, { say, stop } = {}) {
  let n = 0; const errs = new Map(), tried = [];
  for (const part of chunks(groups, WCH)) { if (stop?.()) break; say?.(`${want ? "Hole zurück" : "Archiviere"} … ${n}/${groups.length}`); tried.push(...part);
    try { await writeP(X, c, part.flat(), vals); } catch (e) { const now = await activeOf(X, c, part.flat());
      for (const g of part) if (g.some(id => now.get(id) !== want)) { try { await writeP(X, c, g, vals); } catch (e2) { errs.set(g[0], String(e2.message || e2).slice(0, 200)); } } }
    n += part.length; }
  const now = await activeOf(X, c, tried.flat()), done = [], failed = [];
  for (const g of tried) (g.every(id => now.get(id) === want) ? done : failed).push(g[0]);
  return { done, failed, errs, left: groups.length - tried.length };
}

export async function archive(X, c, ids, { fields, say, stop } = {}) {
  // direkt vor dem Archivieren alles noch einmal frisch prüfen
  const fresh = []; for (const part of chunks(ids, CH)) fresh.push(...await readAll(X, c, "res.partner", [["id", "in", part], ["active", "=", true], ["parent_id", "=", false]], fields, stop));
  const ev = await evaluate(X, c, fresh, { fields, say, stop }); if (ev.lock.length) throw new Error(`Nicht archiviert, weil nicht lesbar: ${ev.lock.join(", ")}.`);
  const go = [...ev.info.values()].filter(e => !e.why), moved = [...ev.info.values()].filter(e => e.why);
  if (!go.length) return { done: [], failed: [], errs: new Map(), left: 0, moved, gone: ids.length - fresh.length };
  let tag = await findTag(X, c); if (!tag) tag = idOf(await X.ewCall(c, "POST", "/create/res.partner.category", null, { values: { name: TAG } }));
  if (!tag) throw new Error("Schlagwort konnte in etron nicht angelegt werden. Nichts archiviert.");
  const r = await writeGroups(X, c, go.map(e => [+e.p.id, ...e.kids.filter(k => k.active !== false).map(k => +k.id)]), { active: false, category_id: [[4, tag]] }, false, { say, stop });
  X.dlog("INFO", `Alte Kunden: ${r.done.length} archiviert, ${r.failed.length} nicht, ${moved.length} bleiben nach Prüfung`);
  return { ...r, moved, gone: ids.length - fresh.length };
}
// Nur was unser Schlagwort trägt (in etron liegen viele andere archivierte Kontakte)
export async function archived(X, c, fields) { const tag = await findTag(X, c); if (!tag) return [];
  const all = await readAll(X, c, "res.partner", [["category_id", "in", [tag]], ["active", "=", false]], fields), by = new Map(all.map(p => [+p.id, { p, kids: [] }])), rootOf = p => { let x = p; for (let i = 0; i < 6 && by.has(m2o(x.parent_id)); i++) x = by.get(m2o(x.parent_id)).p; return +x.id; };
  for (const p of all) { const r = rootOf(p); if (r !== +p.id) by.get(r).kids.push(p); } return [...by.values()].filter(e => rootOf(e.p) === +e.p.id); }
export async function restore(X, c, list, opt) { const tag = await findTag(X, c); if (!tag) throw new Error("Schlagwort in etron nicht gefunden.");
  const r = await writeGroups(X, c, list.map(e => [+e.p.id, ...e.kids.map(k => +k.id)]), { active: true, category_id: [[3, tag]] }, true, opt);
  X.dlog("INFO", `Alte Kunden: ${r.done.length} zurückgeholt, ${r.failed.length} nicht`); return r; }

// ---------- Seite
const fresh = () => ({ tab: "liste", rows: null, stay: new Map(), total: 0, other: 0, miss: [], lock: [], arch: null, sel: new Set(), selA: new Set(), ask: null, busy: "", err: "", msg: "", warn: false, q: "", stop: false, fields: null, base: "" });
let D = fresh(); export const reset = () => { D = fresh(); };
const keepSet = X => { try { return new Set(JSON.parse(X.store(KEEP_KEY) || "[]").map(Number)); } catch (e) { return new Set(); } };
const probeOk = X => X.store(PROBE_KEY) === "ok";
const byName = (a, b) => nameOf(a.p).localeCompare(nameOf(b.p), "de");
const fmtD = v => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };
const numS = (n, one, many) => `${n} ${n === 1 ? one : many}`, kd = n => numS(n, "Kunde", "Kunden"), kdn = n => numS(n, "Kunden", "Kunden");
const hit = (p, q, raw) => { const s = [nameOf(p), p.ref, p.email, p.city, p.zip, p.phone, p.mobile].filter(Boolean).join(" ").toLowerCase(); return !raw || s.includes(raw) || (q && norm(s).includes(q)) || String(p.id) === raw; };

async function conf(X) { const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle)."); D.base = String(c.url || "").trim().replace(/\/+$/, "").replace(/\/api\/.*$/, ""); D.fields ||= await partnerFields(X, c); return c; }
async function load(X, opt) { const c = await conf(X); opt.say("Lese alte Kunden aus etron …");
  const all = await readAll(X, c, "res.partner", [["create_date", "<", GOLIVE], ["active", "=", true]], D.fields, opt.stop), mains = all.filter(p => !m2o(p.parent_id));
  const ev = await evaluate(X, c, mains, { fields: D.fields, ...opt });
  const rows = [], stay = new Map(); for (const e of ev.info.values()) e.why ? stay.set(+e.p.id, e) : rows.push(e);
  Object.assign(D, { rows: rows.sort(byName), stay, total: mains.length, miss: ev.miss, lock: ev.lock, sel: new Set() }); }

export function renderEtAlt(app, X) {
  const { esc } = X, $ = s => app.querySelector(s);
  if (!X.isBoss()) { D.stop = true; if (!D.busy) D = fresh(); else D.wipe = true; app.innerHTML = `<div class="panel"><h1>Alte Kunden</h1><p class="muted">Diese Seite kann nur Tommy (TU, mit PIN) öffnen.</p></div>`; return; }
  if (!X.etronOn()) { app.innerHTML = `<div class="panel"><h1>Alte Kunden</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; X.extCheck().then(v => v && X.rerender()); return; }
  const keep = keepSet(X), raw = D.q.trim().toLowerCase(), q = norm(D.q), probe = !probeOk(X), max = probe ? PROBE_MAX : MAX, A = D.tab === "archiv", dis = D.busy ? "disabled" : "";
  const open = (D.rows || []).filter(e => !keep.has(+e.p.id)), src = A ? D.arch || [] : open, vis = src.filter(e => [e.p, ...e.kids].some(p => hit(p, q, raw))), shown = vis.slice(0, MAX), sel = A ? D.selA : D.sel;
  const url = id => { const t = X.customerUrl(); return /^https?:\/\//.test(t) && t.includes("{Nr}") ? t.replace(/\{Nr\}/g, id) : D.base ? `${D.base}/web#id=${id}&model=res.partner&view_type=form` : ""; };
  const row = e => { const p = e.p, id = +p.id, u = url(id), tel = [...new Set([p.phone, p.mobile].filter(Boolean))].join(" / ");
    return `<tr><td><input type="checkbox" data-eaid="${id}" aria-label="${esc(nameOf(p))} auswählen" ${sel.has(id) ? "checked" : ""} ${dis}></td><td><b>${esc(nameOf(p) || "(ohne Name)")}</b>${(e.kids.length) ? ` <span class="muted">+ ${numS(e.kids.length, "Adresse", "Adressen")}</span>` : ""}</td><td>${esc([p.zip, p.city].filter(Boolean).join(" "))}</td><td>${esc(tel)}</td><td>${esc(p.email || "")}</td><td>${fmtD(p.create_date)}</td><td class="mono">${id}${u ? ` <a href="${esc(u)}" target="_blank" rel="noopener">öffnen ↗</a>` : ""}</td>${A ? "" : `<td><button class="sm" data-eakeep="${id}" title="Diesen Kunden nicht mehr vorschlagen" ${dis}>Bleibt</button></td>`}</tr>`; };
  const cnt = new Map(); for (const e of D.stay.values()) cnt.set(e.why, (cnt.get(e.why) || 0) + 1); const nKeep = (D.rows || []).length - open.length; if (nKeep) cnt.set("hand", nKeep);
  const stays = !A && raw ? [...[...D.stay.values()].filter(e => hit(e.p, q, raw)), ...(D.rows || []).filter(e => keep.has(+e.p.id) && hit(e.p, q, raw)).map(e => ({ ...e, why: "hand" }))].sort(byName) : [];
  const ask = D.ask, n = sel.size;
  app.innerHTML = `<div class="grau" style="display:grid;gap:18px"><div class="panel"><h1>Alte Kunden archivieren</h1>
    <p class="muted" style="margin:0">Kunden, die vor dem 2.1.2026 angelegt wurden und seither nirgends vorkommen. Gelöscht wird nichts, du kannst jeden zurückholen.</p>
    <div class="row" role="group" aria-label="Ansicht"><button class="sm${A ? "" : " pri"}" id="ea-t1" aria-pressed="${!A}" ${dis}>Zum Archivieren${D.rows ? ` (${open.length})` : ""}</button><button class="sm${A ? " pri" : ""}" id="ea-t2" aria-pressed="${A}" ${dis}>Zurückholen${D.arch ? ` (${D.arch.length})` : ""}</button></div>
    <div class="row"><button class="sm${src.length ? "" : " pri"}" id="ea-load" ${dis}>${A ? (D.arch ? "↻ Neu laden" : "Archivierte laden") : D.rows ? "↻ Neu aus etron laden" : "Alte Kunden suchen"}</button>${D.busy ? `<span class="muted" role="status">${esc(D.busy)}</span> <button class="sm" id="ea-stop">Stopp</button>` : ""}
      ${(A ? D.arch : D.rows) ? `<input id="ea-q" class="search" placeholder="Suchen (Name, Ort, E-Mail, Telefon, etron-Nr.)" value="${esc(D.q)}" style="flex:0 1 320px">` : ""}</div>
    ${D.err ? `<div class="note bad" role="alert">${esc(D.err)}</div>` : ""}${D.msg ? `<div class="note${D.warn ? "" : " ok"}" role="status">${esc(D.msg)}</div>` : ""}
    ${!A && D.lock.length ? `<div class="note bad"><b>Archivieren gesperrt.</b> Nicht lesbar: ${esc(D.lock.join(", "))}. Ohne diese Prüfung könnte ein Kunde mit Guthaben oder Belegen verschwinden.</div>` : ""}
    ${!A && D.miss.length ? `<p class="muted" style="margin:0">Nicht geprüft, weil nicht lesbar: ${esc(D.miss.join(", "))}.</p>` : ""}
    ${!A && D.rows ? `<details${D.det ? " open" : ""} id="ea-det"><summary>${kd(D.total)} von vor dem Livegang, ${D.stay.size + nKeep} davon bleiben</summary><table style="width:auto"><tbody>${Object.entries(REASONS).filter(([k]) => cnt.get(k)).map(([k, t]) => `<tr><td>${esc(t)}</td><td class="n">${cnt.get(k)}</td></tr>`).join("")}</tbody></table>${nKeep ? `<button class="sm" id="ea-unkeep" ${dis}>„Bleibt“ für alle aufheben</button>` : ""}</details>` : ""}</div>
  ${(A ? D.arch : D.rows) ? `<div class="panel"><div class="row">
      <button class="sm" id="ea-mark" ${dis || (shown.length ? "" : "disabled")}>${kd(Math.min(max, shown.length))} markieren</button><button class="sm" id="ea-none" ${dis || (n ? "" : "disabled")}>Auswahl aufheben</button>
      ${ask ? `<span><b>${A ? `${kd(ask.length)} zurückholen?` : `${kd(ask.length)} archivieren?`}</b></span><button class="sm pri" id="ea-yes" ${dis}>Ja, ${A ? "zurückholen" : "archivieren"}</button><button class="sm" id="ea-no" ${dis}>Abbrechen</button>` : `<button class="sm pri" id="ea-go" ${dis || (n && n <= max && (A || !D.lock.length) ? "" : "disabled")}>${A ? "Zurückholen" : "Archivieren"} (${n})</button>`}
      ${n > max ? `<span class="muted">Höchstens ${max} auf einmal.</span>` : ""}</div>
    ${probe ? `<p class="muted" style="margin:0">Probe: zuerst höchstens ${PROBE_MAX} Kunden archivieren und einen davon zurückholen. Danach gehen bis zu ${MAX} auf einmal.</p>` : ""}
    ${shown.length ? `<div class="tablebox"><table><thead><tr><th></th><th>Name</th><th>Ort</th><th>Telefon</th><th>E-Mail</th><th>angelegt</th><th>etron-Nr.</th>${A ? "" : "<th></th>"}</tr></thead><tbody>${shown.map(row).join("")}</tbody></table></div>${vis.length > shown.length ? `<p class="muted">${vis.length - shown.length} weitere. Sie rücken nach, sobald die oberen erledigt sind.</p>` : ""}` : `<p class="muted">${raw ? "Kein Treffer in dieser Liste." : A ? "Hier ist noch niemand archiviert." : "Niemand mehr zum Archivieren."}</p>`}
    ${stays.length ? `<h2>Bleiben (Suche)</h2><table style="width:auto"><tbody>${stays.slice(0, 20).map(e => `<tr><td>${esc(nameOf(e.p))}</td><td class="muted">${esc(REASONS[e.why])}</td></tr>`).join("")}</tbody></table>${stays.length > 20 ? `<p class="muted">${stays.length - 20} weitere, bitte genauer suchen.</p>` : ""}` : ""}</div>` : ""}</div>`;

  const run = async f => { if (D.busy) return; const me = D; me.err = me.msg = ""; me.warn = me.stop = false; me.busy = "Verbinde mit etron …"; X.rerender();
    try { await f({ say: t => { me.busy = t; X.rerender(); }, stop: () => me.stop }); } catch (e) { me.err = String(e.message || e); X.dlog("ERROR", "Alte Kunden: " + me.err.slice(0, 300)); } finally { me.busy = ""; if (me.wipe && D === me) D = fresh(); X.rerender(); } };
  const on = (s, f) => { const b = $(s); if (b) b.onclick = f; }, tab = t => () => { D.tab = t; D.ask = null; D.q = ""; D.msg = D.err = ""; X.rerender(); };
  const loadA = async () => { const c = await conf(X); D.arch = (await archived(X, c, D.fields)).sort(byName); D.selA = new Set(); };
  on("#ea-t1", tab("liste")); on("#ea-t2", tab("archiv"));
  on("#ea-load", () => { D.ask = null; run(opt => A ? loadA() : load(X, opt)); });
  on("#ea-stop", () => { D.stop = true; });
  on("#ea-mark", () => { sel.clear(); shown.slice(0, max).forEach(e => sel.add(+e.p.id)); D.ask = null; X.rerender(); });
  on("#ea-none", () => { sel.clear(); D.ask = null; X.rerender(); });
  on("#ea-go", () => { D.ask = [...sel]; X.rerender(); }); on("#ea-no", () => { D.ask = null; X.rerender(); });
  on("#ea-unkeep", () => { X.store(KEEP_KEY, "[]"); X.rerender(); });
  on("#ea-yes", () => { const ids = D.ask || []; D.ask = null; if (!ids.length || ids.length > max || !X.isBoss()) return;
    if (!A) return run(async opt => { const c = await conf(X), r = await archive(X, c, ids, { fields: D.fields, ...opt }), ok = new Set(r.done), mv = new Map(r.moved.map(e => [+e.p.id, e]));
      for (const [id, e] of mv) D.stay.set(id, e); D.rows = D.rows.filter(e => !ok.has(+e.p.id) && !mv.has(+e.p.id)); D.total -= ok.size; D.arch = null; D.sel = new Set();
      D.warn = !!(r.failed.length || r.moved.length || r.gone || r.left);
      D.msg = [`${kd(ok.size)} archiviert.`, r.moved.length ? `${kd(r.moved.length)} nicht, weil inzwischen etwas dazugekommen ist.` : "", r.failed.length ? `${kd(r.failed.length)} hat etron abgelehnt (Nr. ${r.failed.slice(0, 5).join(", ")}${r.failed.length > 5 ? " …" : ""}): ${[...r.errs.values()][0] || "ohne Begründung"}` : "", r.gone ? `${kdn(r.gone)} gab es aktiv nicht mehr, bitte neu laden.` : "", r.left ? `Gestoppt, ${r.left} nicht bearbeitet.` : ""].filter(Boolean).join(" "); });
    run(async opt => { const c = await conf(X), list = D.arch.filter(e => ids.includes(+e.p.id)), r = await restore(X, c, list, opt), ok = new Set(r.done);
      if (D.rows) D.rows = [...D.rows, ...D.arch.filter(e => ok.has(+e.p.id))].sort(byName); D.total += D.rows ? ok.size : 0; D.arch = D.arch.filter(e => !ok.has(+e.p.id)); D.selA = new Set(); if (ok.size) X.store(PROBE_KEY, "ok");
      D.warn = !!(r.failed.length || r.left); D.msg = [`${kd(ok.size)} zurückgeholt.`, r.failed.length ? `${kd(r.failed.length)} hat etron abgelehnt: ${[...r.errs.values()][0] || "ohne Begründung"}` : "", r.left ? `Gestoppt, ${r.left} nicht bearbeitet.` : ""].filter(Boolean).join(" "); }); });
  const det = $("#ea-det"); if (det) det.ontoggle = () => { D.det = det.open; };
  const Q = $("#ea-q"); if (Q) Q.oninput = e => { D.q = e.target.value; clearTimeout(D.qt); D.qt = setTimeout(() => { X.rerender(); const i = app.querySelector("#ea-q"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); };
  app.querySelectorAll("[data-eaid]").forEach(b => b.onchange = () => { const id = +b.dataset.eaid; b.checked ? sel.add(id) : sel.delete(id); D.ask = null; X.rerender(); });
  app.querySelectorAll("[data-eakeep]").forEach(b => b.onclick = () => { const s = keepSet(X), id = +b.dataset.eakeep; s.add(id); D.sel.delete(id); D.ask = null; X.store(KEEP_KEY, JSON.stringify([...s])); X.rerender(); });
}
