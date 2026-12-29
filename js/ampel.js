// Verkaufs-Ampel und „Nicht mehr nachbestellen“ für alle Lieferanten-Warenkörbe (Tommy, 29.12.)
// Tommys Maß für Brettspiele: ab 4 Verkäufen im Jahr gut, bis 2 „eher meh“. Es zählt, seit wann der Artikel da ist („erst im Oktober gekommen und nur 1× verkauft ist okay“), Grenze 6 Monate.
export const OLD_DAY = "2026-01-02"; // Übernahme aus dem alten etron: echtes Lieferdatum unbekannt, also „mindestens seit“
const DAY = 864e5, T = s => Date.parse(String(s || "").slice(0, 10) + "T12:00:00Z");
export const dayAt = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ""); return m ? `${+m[3]}.${+m[2]}.${m[1]}` : ""; };
export const isBoard = categ => /brettspiel/i.test(categ || "") && !/zubeh|farbe/i.test(categ || "");
// l: { sold, sales: Verkaufstage, ins: Wareneingänge vom Lieferanten, old: war schon im alten etron }
export function ampel(l, now = Date.now()) {
  const ins = [...(l.ins || [])].sort(), first = l.old ? OLD_DAY : ins[0] || "", soldAt = [...(l.sales || [])].sort().pop() || ""; if (!first) return null;
  const days = Math.max(0, Math.round((now - T(first)) / DAY)), mon = Math.min(12, Math.max(1, days / 30.4)), rate = l.sold / mon * 12, before = soldAt ? ins.filter(d => d.slice(0, 10) <= soldAt.slice(0, 10)).pop() : "", lag = before ? Math.round((T(soldAt) - T(before)) / DAY) : null;
  const neu = days < 182, r = Math.round(rate), c = neu ? (rate >= 4 ? "g" : "n") : r >= 4 ? "g" : r >= 3 || (l.sold > 0 && lag != null && lag <= 92 && now - T(soldAt) < 182 * DAY) ? "y" : "r";
  return { c, neu, first, old: !!l.old, rate, mon, soldAt, buyAt: ins[ins.length - 1] || "", lag };
}
const DOT = { g: ["#1a7f37", "gut"], y: ["#d4a100", "in Ordnung"], r: ["#c62828", "eher meh"], n: ["#8a94a6", "noch neu"] };
export const ampTxt = (a, sold) => [`da seit ${a.old ? "mindestens " : ""}${dayAt(a.first)}`, sold > 0 && a.soldAt ? `zuletzt verkauft ${dayAt(a.soldAt)}${a.lag != null ? `, ${a.lag < 1 ? "am Liefertag" : `${a.lag} Tag${a.lag > 1 ? "e" : ""} nach Lieferung`}` : ""}` : "", a.buyAt && a.buyAt.slice(0, 10) !== a.first.slice(0, 10) ? `letzter Einkauf ${dayAt(a.buyAt)}` : ""].filter(Boolean).join(" · ");
export const soldCell = (e, esc) => e.amp ? `<span style="white-space:nowrap"><span aria-hidden="true" style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${DOT[e.amp.c][0]};margin-right:5px"></span><b>${e.sold}×</b> ${DOT[e.amp.c][1]}</span><br><span class="muted" style="font-size:.85em">${esc(ampTxt(e.amp, e.sold))}</span>` : String(e.sold);
// Reichweite: bei Brettspielen auf die Zeit gerechnet, seit der Artikel da ist
export const perYear = l => l.amp ? l.amp.rate : l.sold;
export const reach = (pcs, sold) => { if (!(pcs > 0) || !(sold > 0)) return ""; const m = pcs / sold * 12; return m < 1 ? `reicht ca. ${Math.max(1, Math.round(m * 30))} Tag${Math.round(m * 30) > 1 ? "e" : ""}` : m >= 24 ? `reicht ca. ${Math.round(m / 12)} Jahre` : `reicht ca. ${Math.round(m)} Monat${Math.round(m) > 1 ? "e" : ""}`; };
export const rareTxt = l => [l.sold > 0 && l.soldAt ? `verkauft am ${dayAt(l.soldAt)}` : "", l.buyAt ? `letzter Einkauf ${dayAt(l.buyAt)}` : l.buyAt === "" ? "kein Einkauf seit dem Umstieg auf das neue etron" : ""].filter(Boolean).join(", ");
export const isRare = l => !(l.out > 0) && (l.amp ? l.amp.c === "r" : l.sold <= 1 && !l.fresh);
export const rareHtml = (e, esc) => ` <span class="bad">${e.sold ? `nur ${e.sold}×` : "nie"} verkauft in 12 Monaten${!e.amp && rareTxt(e) ? ` (${esc(rareTxt(e))})` : ""}: wirklich nachbestellen? Dann Haken setzen.</span>`;

// „Nicht mehr nachbestellen“: Mindestmenge der Nachbestellregel auf 0 (wie am 24.12. bei den Ladenhütern), der Planer bestellt dann nur noch für Kundenaufträge. Alte Werte stehen in config/korbstop, nur Tommy (isAdmin).
const OP = "stock.warehouse.orderpoint", stops = X => X.config()?.korbstop || {};
export const stopBtn = (e, X, dis) => X.admin?.() ? ` <button type="button" class="sm" data-stop="${e.pid}" title="Setzt die Mindestmenge der Nachbestellregel auf 0${e.out > 0 ? "" : " und nimmt den Artikel aus dieser Bestellung"}. Lässt sich zurücknehmen." ${dis}>Nicht mehr nachbestellen</button>` : "";
export const stopList = (X, page) => Object.entries(stops(X)).filter(([k, s]) => /^k\d+$/.test(k) && s?.at && s.page === page && Date.now() - s.at < 30 * DAY).map(([k, s]) => ({ pid: +k.slice(1), ...s })).sort((a, b) => b.at - a.at);
export const stopHtml = (X, page, esc, dis) => { const L = stopList(X, page); return !L.length ? "" : `<details class="note"><summary><b>${L.length} Artikel ${L.length > 1 ? "werden" : "wird"} nicht mehr nachbestellt</b></summary><ul>${L.map(s => `<li>${esc(s.name)} <span class="muted">seit ${new Date(s.at).toLocaleDateString("de-AT")}, Mindestmenge vorher ${esc((s.ops || []).map(o => o.min).join(", ") || "keine Regel")}</span>${X.admin?.() ? ` <button type="button" class="sm" data-unstop="${s.pid}" ${dis}>zurücknehmen</button>` : ""}</li>`).join("")}</ul></details>`; };
const rules = async (X, c, pid) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + OP, { domain: [["active", "=", true], ["product_id", "=", pid]], fields: ["id", "product_min_qty"], limit: 20 }));
const setMin = (X, c, id, min) => X.ewCall(c, "POST", `/call/${OP}/write`, null, { ids: [id], args: [{ product_min_qty: min }], kwargs: {} });
const fresh = async X => { if (await X.freshConfig() === false) throw new Error("Die App ist gerade nicht mit der Dropbox abgeglichen, es wurde nichts geändert. Bitte gleich noch einmal."); }; // sonst gingen auf einem zweiten PC gespeicherte alte Werte verloren
// take(l) nimmt die Zeile aus der Bestellung (Menge 0) und meldet Fehler als Text
export async function stopOn(X, page, l, po, take) {
  if (!X.admin?.()) throw new Error("Nachbestellregeln darf nur Tommy ändern."); await fresh(X); const c = await X.ewCfg(), k = "k" + l.pid, all = await rules(X, c, l.pid), ops = all.filter(o => +o.product_min_qty > 0).map(o => ({ id: o.id, min: +o.product_min_qty })), cur = stops(X)[k];
  const keep = [...ops, ...(cur?.at ? (cur.ops || []).filter(o => !ops.some(n => n.id === o.id)) : [])]; // zweiter Klick darf die alten Werte nicht verlieren
  if (await X.patchConfig("korbstop", { [k]: { name: l.name, page, at: Date.now(), ops: keep, ...(cur?.at && cur.cut ? { po: cur.po, lid: cur.lid, qty: cur.qty, cut: true } : { po: 0, lid: 0, qty: 0, cut: false }) } }) === false) throw new Error("Die alten Werte konnten nicht gespeichert werden, es wurde nichts geändert.");
  for (const o of ops) await setMin(X, c, o.id, 0);
  let err = "", cut = false; if (!(l.out > 0) && take) { try { err = await take(l); } catch (e) { err = String(e.message || e); } cut = !err; if (cut) await X.patchConfig("korbstop", { [k]: { ...stops(X)[k], po: po?.id || 0, lid: l.lid, qty: l.lqty, cut: true } }); }
  X.dlog("INFO", `Nicht mehr nachbestellen: ${l.name}, ${ops.length} Regel(n) auf 0`); return { n: ops.length, any: all.length, cut, err };
}
export async function stopOff(X, pid) {
  if (!X.admin?.()) throw new Error("Nachbestellregeln darf nur Tommy ändern."); await fresh(X); const c = await X.ewCfg(), s = stops(X)["k" + pid]; if (!s?.at) throw new Error("Schon zurückgenommen."); const now = await rules(X, c, pid); let n = 0, back = false; const lost = (s.ops || []).filter(o => !now.some(x => x.id === o.id));
  for (const o of s.ops || []) { const r = now.find(x => x.id === o.id); if (r && +r.product_min_qty === 0) { await setMin(X, c, o.id, o.min); n++; } } // inzwischen von Hand geändert → so lassen
  if (s.cut && s.po && s.lid && s.qty > 0) { const get = async (m, d, f) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + m, { domain: d, fields: f, limit: 1 }))[0]; const po = await get("purchase.order", [["id", "=", s.po]], ["id", "state"]), L = await get("purchase.order.line", [["id", "=", s.lid], ["order_id", "=", s.po]], ["id", "product_qty", "product_id"]);
    if (po && ["draft", "sent"].includes(po.state) && L && +L.product_qty === 0) { await X.ewCall(c, "POST", "/call/purchase.order.line/write", null, { ids: [s.lid], args: [{ product_qty: s.qty }], kwargs: {} }); back = true; } }
  if (lost.length) throw new Error(`${s.name}: Die Nachbestellregel gibt es in etron nicht mehr. Mindestmenge vorher war ${lost.map(o => o.min).join(", ")}, der Wert bleibt hier gespeichert.`);
  if (await X.patchConfig("korbstop", { ["k" + pid]: 0 }) === false) throw new Error("In etron zurückgenommen, die Liste hier ließ sich aber nicht speichern."); X.dlog("INFO", `Nachbestellen wieder an: ${s.name}`); return { n, back, name: s.name };
}
// Knöpfe verbinden. o: { K, page, run, po, canCut, take, reload }
export function stopBind(app, X, o) {
  const say = (ok, t) => o.note(ok, t);
  app.querySelectorAll("[data-stop]").forEach(b => b.onclick = () => { const l = o.K.lines.find(x => x.pid === +b.dataset.stop); if (!l) return; o.run("Ändere die Nachbestellregel in etron …", async () => { const r = await stopOn(X, o.page, l, o.po, o.canCut && l.lqty === l.qty ? o.take : null);
    if (r.cut) o.K.lines = o.K.lines.filter(x => x.pid !== l.pid); say(!r.err, `${l.name}: ${r.any ? "wird nicht mehr nachbestellt" : "hatte keine Nachbestellregel"}${r.cut ? " und ist aus der Bestellung genommen" : l.out > 0 ? ". Er bleibt in der Bestellung, weil ein Kunde darauf wartet" : r.err ? `. In der Bestellung steht er noch: ${r.err}` : ". In der Bestellung steht er noch"}.`); }); });
  app.querySelectorAll("[data-unstop]").forEach(b => b.onclick = () => o.run("Stelle die Nachbestellregel wieder her …", async () => { const r = await stopOff(X, +b.dataset.unstop); if (r.back) await o.reload(); say(true, `${r.name}: ${r.n ? "Nachbestellregel wiederhergestellt" : "Nachbestellregel unverändert"}${r.back ? ", steht wieder in der Bestellung" : ""}.`); }));
}
