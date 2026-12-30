// Nach dem Übertragen in den Lieferanten-Warenkorb (Tommy, 29.12.): wirkliche Mengen nach etron schreiben, nicht Bestelltes in eine eigene Angebotsanfrage verschieben
// und nachfragen, solange die Bestellung in etron nicht bestätigt ist. Bestätigen oder bestellen tut die App nie.
const DAY = 864e5, OPEN = ["draft", "sent"], idOf = v => Array.isArray(v) ? +v[0] || 0 : +v || 0;
export const restOf = origin => /^Nicht bestellt aus (\S+)/.exec(String(origin || ""))?.[1] || "";
export const PAGES = ["asmkorb", "cgkorb", "bskorb", "bfkorb", "pgkorb"];
// C: gerechnete Zeilen, rows: Antwort des Shops [{ got, want, msg }]. o: { row(e) → Antwortzeile, unit(e) Stück je Shop-Einheit, sure(e) Menge darf nach etron }
// D = Zeilen für writeQty, dev = Abweichungen als Text, rest = nicht bestellt, steht aber noch in der Bestellung
export function backPlan(C, o) {
  const D = [], dev = [], rest = [], grp = new Map(), left = (e, why) => rest.push({ pid: e.pid, lid: e.lid, lqty: e.lqty, multi: e.lqty !== e.qty, name: e.name, why });
  for (const e of C) { if (e.zero) { D.push({ ...e, qtyKorb: 0 }); continue; } if (!e.on) { const by = e.qty > 0 && o.shared?.(e); if (by) dev.push(`${e.name}: steckt im selben Display wie ${by}, Menge bitte in etron von Hand prüfen`); else if (e.qty > 0) left(e, e.gone ? "gibt es dort nicht mehr" : String(e.g?.ask || "").replace(/\.? *Trotzdem bestellen\?.*$/, "") || e.blocked || e.bad || "nicht angehakt"); continue; } const r = o.row(e); if (r) grp.set(r, [...(grp.get(r) || []), e]); else dev.push(`${e.name}: im Warenkorb nicht geprüft`); }
  for (const [r, L] of grp) { const got = Math.max(0, +r.got || 0);
    if (got > 0 && got < r.want && L.length > 1) { dev.push(`${L.map(e => e.name).join(" + ")}: ${got} statt ${r.want} im Warenkorb, Mengen bitte in etron von Hand eintragen`); continue; }
    if (got > r.want) dev.push(`${L[0].name}: im Warenkorb liegen ${got}, für diese Bestellung wären es ${r.want}`);
    if (got > 0 && got < r.want && !r.msg) { dev.push(`${L[0].name}: erst ${got} statt ${r.want} im Warenkorb, in etron nicht geändert. Ein zweiter Klick ergänzt den Rest`); continue; } // ohne Grund vom Shop: vielleicht nur eine Störung
    for (const e of L) { if (!got) { left(e, r.msg || "kam nicht in den Warenkorb"); continue; } const pcs = (got < r.want ? got : e.qtyKorb) * o.unit(e); if (pcs === e.qty) continue;
      if (!o.sure(e)) { dev.push(`${e.name}: Menge bitte in etron prüfen, die Stückzahl je Display ist nur vermutet`); continue; } D.push({ ...e, qtyKorb: pcs, part: got < r.want }); dev.push(`${e.name}: ${pcs} statt ${e.qty} Stück${got < r.want ? ` (${r.msg})` : ""}`); } }
  return { D, dev, rest };
}
export const backHtml = (K, esc, dis, name) => { const B = K.back; if (!B) return ""; const L = B.rest || [], mv = L.filter(e => !e.multi);
  return `<div class="note${B.err.length ? " bad" : !B.n && B.dev.length ? "" : " ok"}"><b>${B.err.length || (!B.n && B.dev.length) ? "⚠" : "✓"} ${B.n ? `${B.n} ${B.n > 1 ? "Mengen" : "Menge"} in ${esc(name)} an den Warenkorb angepasst.` : B.err.length || B.dev.length ? `Mengen in ${esc(name)} nicht geändert, bitte prüfen.` : `Die Mengen in ${esc(name)} stimmen mit dem Warenkorb überein.`}</b>${B.err.length ? `<ul>${B.err.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}${B.dev.length || B.zero ? `<ul>${B.dev.map(t => `<li>${esc(t)}</li>`).join("")}${B.zero ? `<li>${B.zero} Artikel auf 0 gesetzt, weil nicht bestellt: ${esc(B.zeroNames)}</li>` : ""}</ul>` : ""}</div>
  ${L.length ? `<div class="note bad"><b>${L.length} Artikel ${L.length > 1 ? "wurden" : "wurde"} nicht bestellt, ${L.length > 1 ? "stehen" : "steht"} aber noch in ${esc(name)}.</b> Nach dem Bestätigen würde etron sie als bestellt führen.<ul>${L.map(e => `<li>${esc(e.name)} <span class="muted">${esc(e.why)}${e.multi ? ", steht mehrfach in der Bestellung, bitte von Hand" : ""}</span></li>`).join("")}</ul>${mv.length ? `<button type="button" class="pri" data-rest ${dis}>${mv.length} Artikel in eine eigene Angebotsanfrage verschieben</button> <span class="muted">Sie gehen so nicht verloren, die neue Anfrage bestellst du später extra.</span>` : ""}</div>` : ""}`; };
const getter = (X, c) => async (m, domain, fields, limit = 1000, order) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + m, { domain, fields, limit, ...(order ? { order } : {}) }));
// Zeilen umhängen statt neu anlegen: so bleibt die Verbindung zu Kundenaufträgen erhalten
export async function moveRest(X, poId, sup, rest) {
  const c = await X.ewCfg(), get = getter(X, c), L = rest.filter(e => !e.multi), F = ["partner_id", "picking_type_id", "currency_id", "company_id", "fiscal_position_id", "payment_term_id", "incoterm_id", "user_id"];
  const po = (await get("purchase.order", [["id", "=", poId]], ["id", "name", "state", ...F], 1))[0]; if (!po || !sup.includes(idOf(po.partner_id)) || !OPEN.includes(po.state)) throw new Error("Die Bestellung ist in etron nicht mehr offen, es wurde nichts verschoben.");
  const cur = (await get("purchase.order.line", [["order_id", "=", poId]], ["id", "product_qty"])).filter(l => +l.product_qty > 0); if (L.some(e => { const l = cur.find(x => x.id === e.lid); return !l || Math.abs(+l.product_qty - e.lqty) > 0.001; })) throw new Error("Die Bestellung wurde in etron inzwischen geändert, es wurde nichts verschoben. Bitte neu lesen.");
  if (cur.length <= L.length) throw new Error("In der Bestellung bliebe nichts übrig, es wurde nichts verschoben.");
  const mark = `Nicht bestellt aus ${po.name} (${Date.now().toString(36)})`, values = { origin: mark }; for (const f of F) if (idOf(po[f])) values[f] = idOf(po[f]);
  await X.ewCall(c, "POST", "/create/purchase.order", null, { values }); const neu = (await get("purchase.order", [["origin", "=", mark]], ["id", "name", "state"], 1))[0]; if (!neu || neu.id === poId) throw new Error("Die neue Angebotsanfrage wurde in etron nicht gefunden, es wurde nichts verschoben.");
  const ids = L.map(e => e.lid); let err = ""; try { await X.ewCall(c, "POST", "/call/purchase.order.line/write", null, { ids, args: [{ order_id: neu.id }], kwargs: {} }); } catch (e) { err = String(e.message || e).slice(0, 160); }
  const there = await get("purchase.order.line", [["order_id", "=", neu.id]], ["id"]), ok = ids.filter(id => there.some(l => l.id === id)).length;
  X.dlog("INFO", `${ok} nicht bestellte Artikel aus ${po.name} nach ${neu.name} verschoben${err ? ", Fehler: " + err : ""}`);
  if (ok < ids.length) throw new Error(`${ok} von ${ids.length} Artikeln nach ${neu.name} verschoben. Bitte ${po.name} und ${neu.name} in etron ansehen.${err ? " etron meldet: " + err : ""}`); return { n: ok, name: neu.name, id: neu.id };
}
// Eine Stelle für alle Seiten. o: { page, name (Lieferant), plan, writeQty, reload }
export async function writeBack(X, K, o) {
  const poId = K.po, B = { n: 0, err: [], dev: o.plan.dev, rest: o.plan.rest, zero: 0, zeroNames: "" }; K.back = B; const Z = o.plan.D.filter(e => e.zero);
  if (o.can === false) { K.back = null; return; }
  if (o.plan.D.length) try { const r = await o.writeQty(o.plan.D); B.n = r.ok; B.err = r.err; } catch (e) { B.err = [String(e.message || e)]; }
  if (!B.n && B.err.length) B.dev = []; for (const e of o.plan.D) if (B.err.some(t => t.startsWith(e.name + ":"))) B.dev = B.dev.filter(t => !t.startsWith(e.name + ":")); const okZ = Z.filter(e => B.n && !B.err.some(t => t.startsWith(e.name + ":"))); B.zero = okZ.length; B.zeroNames = okZ.map(e => e.name).join(", ");
  for (const e of o.plan.D) if (e.part) delete K.man[e.pid];
  await X.patchConfig(o.page, { ["r" + poId]: B.rest.length, ["q" + poId]: 0, ["s" + poId]: 0, ["w" + poId]: await stamp(X, poId) }); await o.reload();
}
// Zeitstempel aus etron: ändert der Planer die Bestellung danach noch einmal, warnt die Nachfrage
async function stamp(X, id) { try { return String((await getter(X, await X.ewCfg())("purchase.order", [["id", "=", id]], ["id", "write_date"], 1))[0]?.write_date || ""); } catch (e) { return ""; } }
export const restBind = (app, X, K, o) => { const b = app.querySelector("[data-rest]"); if (b) b.onclick = () => o.run("Verschiebe die nicht bestellten Artikel in etron …", async () => { const poId = K.po, r = await moveRest(X, poId, K.sup, K.back.rest); K.back.rest = K.back.rest.filter(e => e.multi); await X.patchConfig(o.page, { ["r" + poId]: K.back.rest.length, ["w" + poId]: await stamp(X, poId) }); o.note(`${r.n} Artikel stehen jetzt in der eigenen Angebotsanfrage ${r.name}. Sie muss später extra bestellt werden.`); await o.reload(); }); };

// Nachfrage: übertragen, aber in etron nicht bestätigt? Alte Übertragungen über 45 Tage und beantwortete ruhen.
export const asked = (cfg, now = Date.now()) => PAGES.flatMap(page => Object.entries(cfg?.[page] || {}).flatMap(([k, t]) => { const m = /^l(\d+)$/.exec(k), at = cfg[page], id = m ? +m[1] : 0; return !id || !(+t > now - 45 * DAY) || +t > now - 5 * 60e3 || at["q" + id] || +at["s" + id] > now ? [] : [{ page, id, at: +t, rest: +at["r" + id] || 0, w: at["w" + id] || "" }]; }));
export async function openOrders(X) {
  const A = asked(X.config()); if (!A.length) return []; const c = await X.ewCfg(); if (!c) return []; const P = await getter(X, c)("purchase.order", [["id", "in", A.map(a => a.id)]], ["id", "name", "state", "partner_id", "write_date"], 200), out = [];
  for (const a of A) { const p = P.find(x => x.id === a.id); if (p && OPEN.includes(p.state)) out.push({ ...a, name: p.name, chg: !!a.w && !!p.write_date && String(p.write_date) !== a.w, partner: Array.isArray(p.partner_id) ? p.partner_id[1] : "" }); else if (p) await X.patchConfig(a.page, { ["q" + a.id]: 1 }); /* bestätigt oder storniert */ }
  return out.sort((a, b) => b.at - a.at);
}
export const askHtml = (L, esc, url) => !L.length ? "" : L.map(a => `<div class="note" style="margin-top:10px"><b>${esc(a.name)}${a.partner ? ` (${esc(a.partner)})` : ""}: schon beim Lieferanten bestellt?</b> In etron ist sie noch nicht bestätigt. In den Warenkorb gelegt am ${new Date(a.at).toLocaleString("de-AT", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}.${a.rest ? ` <span class="bad">Achtung: ${a.rest} Artikel ${a.rest > 1 ? "wurden" : "wurde"} nicht bestellt und ${a.rest > 1 ? "stehen" : "steht"} noch drin. Bitte vor dem Bestätigen herausnehmen.</span>` : ""}${a.chg ? ' <span class="bad">Sie wurde seit dem Übertragen in etron noch geändert (von dir, der App oder dem Planer). Bitte die Mengen vor dem Bestätigen prüfen.</span>' : ""}
  <div class="row" style="gap:8px;margin-top:8px"><a class="btn" href="${esc(url(a.id))}" target="_blank" rel="noopener">In etron öffnen</a><button type="button" class="sm" data-qs="${a.page}|${a.id}">Noch nicht bestellt, morgen erinnern</button><button type="button" class="sm" data-qx="${a.page}|${a.id}">Nicht mehr fragen</button></div></div>`).join("");
// Leiste über jeder Seite: beim Öffnen der App und beim Zurückkommen aufs Fenster, höchstens alle 30 Sekunden
export function bestellBar(el, X) {
  let base = ""; const url = id => `${base}/web#id=${id}&model=purchase.order&view_type=form`;
  let L = [], t = 0, on = false; const draw = () => { el.innerHTML = askHtml(L, X.esc, url); el.hidden = !L.length; const ans = (s, f) => el.querySelectorAll(s).forEach(b => b.onclick = async () => { const [page, id] = Object.values(b.dataset)[0].split("|"); if (await X.patchConfig(page, f(id)) === false) return; L = L.filter(a => !(a.page === page && a.id === +id)); draw(); });
    ans("[data-qs]", id => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return { ["s" + id]: +d }; }); ans("[data-qx]", id => ({ ["q" + id]: 1 })); };
  return async force => { if (on || !X.admin() || !asked(X.config()).length && !L.length || (!force && Date.now() - t < 30e3)) return; on = true; t = Date.now(); try { if (!X.etronOn() && !await X.extCheck()) { on = false; return; } const c = await X.ewCfg(); base = String(c?.url || "").trim().replace(/\/api\/.*$/, "").replace(/\/+$/, ""); L = await openOrders(X); draw(); } catch (e) { X.dlog("WARN", "Bestellung bestätigt? Nicht lesbar: " + String(e.message || e).slice(0, 120)); } on = false; };
}
