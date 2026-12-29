import { verLess } from './cardmarket.js';
import { loadOrders, writeQty, runPlaner, ensureLogin, loginHtml, loginBind, isRare, eur, eanKey, OPEN, PLAN_VALID } from './asmkorb.js';
// Cubegolem-Warenkorb (Tommy, 29.12.): offene Bestellung bei cubegolem.de oder cubegolem.si aus etron lesen, im Shop die Mindestmengen nachsehen
// (cubegolem.si verkauft vieles nur in 5er-/10er-Schritten) und über die Erweiterung in den Warenkorb legen. Bestellt wird nie automatisch, absenden macht Tommy selbst.
export const CG_EXT = "1.65";
// Weiterer Shop: hier eintragen und in der Erweiterung (CG_ROOT bzw. eigener Ablauf) ergänzen. of = erkennt den Lieferanten der Bestellung
export const SHOPS = { de: { host: "cubegolem.de", of: n => /deutschland|gmbh/i.test(n) }, si: { host: "cubegolem.si", of: n => /d\.?\s?o\.?\s?o/i.test(n) } };
export const shopOf = n => Object.keys(SHOPS).find(k => SHOPS[k].of(n || "")) || "";
const FIND = { find: "cube golem", name: "Cubegolem", own: true }, WRITE = ["draft", "sent"];
const K = { pos: null, po: 0, lines: [], sup: [], man: {}, off: {}, look: {}, lookT: 0, busy: "", st: "", res: null, wrote: "", pl: null, sure: "", login: null };
const STOCK = { full: "lieferbar", "three-quarters": "lieferbar", half: "geringer Bestand", quarter: "geringer Bestand", empty: "derzeit nicht lieferbar" };

// Kleinste erlaubte Menge ab q: der Shop zählt ab der Mindestmenge in Schritten
export const stepUp = (q, min, step) => q <= min ? min : min + Math.ceil((q - min) / step) * step;
// Vorschlag für eine Zeile. Aufrunden nach Tommys Asmodee-Regel: höchstens cfg.months Monate Vorrat oder Zubehör bis cfg.cheap €. Sonst ask = Tommy entscheidet.
export function cgSuggest(l, s, cfg) {
  const r = { qty: l.qty, unit: 1, why: "", ask: "" }; if (!s?.id || l.qty <= 0) return r;
  // etron führt manche Displays als Einzelstück: dann ist der Shop-Preis ein Vielfaches
  const f = l.price > 0 && s.price > 0 ? s.price / l.price : 1; if (f >= 1.8) { r.unit = Math.round(f); r.qty = stepUp(Math.ceil(l.qty / r.unit), s.min, s.step); r.ask = `Der Shop verkauft hier vermutlich ein Display mit ${r.unit} Stück (${eur(s.price)} statt ${eur(l.price)}). Bitte prüfen und dann Haken setzen`; return r; }
  if (!s.price) r.ask = "Preis im Shop nicht erkannt, bitte prüfen"; else if (!(l.price > 0)) r.ask = `In etron fehlt der Einkaufspreis. Bitte prüfen, ob der Shop Einzelstück oder Display verkauft (${eur(s.price)}), dann Haken setzen`;
  const q = stepUp(l.qty, s.min, s.step); if (q === l.qty) return r;
  const months = l.sold > 0 ? q / l.sold * 12 : Infinity, sum = q * (s.price || l.price || 0), pack = s.step > 1 ? `nur in ${s.step}er-Schritten` : `mindestens ${s.min} Stück`, m = Math.max(1, Math.round(months));
  r.qty = q; if (months <= cfg.months) r.why = `${pack}, reicht ca. ${m} Monat${m > 1 ? "e" : ""}`; else if (l.acc && sum > 0 && sum <= cfg.cheap) r.why = `${pack}, günstiges Zubehör (${eur(sum)})`;
  else r.ask = `${pack}: ${q} Stück ${l.sold > 0 ? `reichen ca. ${m} Monate` : "bei 0 Verkäufen in 12 Monaten"}. Trotzdem nehmen? Dann Haken setzen, sonst Menge auf 0`;
  return r;
}
const cfgOf = X => { const c = X.config()?.asmkorb || {}; return { months: +c.months > 0 ? +c.months : 6, cheap: c.cheap != null && +c.cheap >= 0 ? +c.cheap : 25 }; }; // dieselbe Einstellung wie auf der Asmodee-Seite
export function cgCalc(lines, look, man, off, cfg) {
  return lines.map(l => { const s = look[l.pid], g = cgSuggest(l, s, cfg), isMan = man[l.pid] != null, qty = isMan ? man[l.pid] : g.qty, rare = isRare(l);
    const blocked = !l.sku && !l.ean ? "keine Nummer und keine EAN in etron" : s ? s.msg || "" : "", bad = !blocked && s?.id && qty > 0 && stepUp(qty, s.min, s.step) !== qty ? (u => `Der Shop nimmt nur ${u > s.min ? `${u - s.step} oder ${u}` : `${u} oder ${u + s.step}`}`)(stepUp(qty, s.min, s.step)) : "";
    const on = !!s?.id && !blocked && !bad && qty > 0 && (off[l.pid] != null ? !off[l.pid] : (!rare && !g.ask) || isMan);
    const zero = !on && !blocked && !bad && l.qty > 0 && l.lqty === l.qty && !!s?.id && (off[l.pid] === true || man[l.pid] === 0 || (off[l.pid] == null && rare && !g.ask)); // in etron auf 0, sonst gilt die Zeile nach dem Bestätigen als bestellt
    return { ...l, s, g, isMan, qtyKorb: qty, rare, blocked, bad, on, zero, left: !on && !zero && l.qty > 0 }; }); }
const calc = X => cgCalc(K.lines, K.look, K.man, K.off, cfgOf(X));
// Zwei etron-Artikel können auf denselben Shop-Artikel zeigen → Mengen zusammenzählen
export const cgItems = C => { const m = new Map(); for (const e of C) if (e.on) { const o = m.get(e.s.id); if (o) { o.qty += e.qtyKorb; o.pids.push(e.pid); } else m.set(e.s.id, { k: e.pid, pids: [e.pid], id: e.s.id, qty: e.qtyKorb, min: e.s.min, step: e.s.step }); } return [...m.values()]; };
const diffs = C => C.filter(e => (e.on && e.g.unit === 1 && e.qtyKorb !== e.qty) || e.zero) /* Display im Shop: Stückzahl in etron nicht anfassen */;

export function renderCgkorb(app, X, arg) {
  const esc = X.esc, draw = () => X.rerender(), m = /^(\d{1,9})/.exec(arg || ""), wish = m ? +m[1] : 0, cfg = cfgOf(X);
  const run = async (txt, fn) => { if (K.busy) return; K.busy = txt; K.st = ""; draw(); try { await fn(); } catch (e) { K.st = `✗ ${String(e.message || e)}`; } K.busy = ""; draw(); };
  const old = () => !K.pl?.t || Date.now() - K.pl.t > PLAN_VALID, curPo = () => (K.pos || []).find(p => p.id === K.po), shop = shopOf(curPo()?.partner), host = SHOPS[shop]?.host || "";
  const needExt = async () => { const v = await X.extCheck(); if (!v) throw new Error("Die Chrome-Erweiterung ist nicht installiert oder ausgeschaltet."); if (v !== true && verLess(String(v), CG_EXT)) throw new Error(`Bitte die Chrome-Erweiterung ${CG_EXT} installieren.`); };
  // Artikel im Shop nachsehen (nur lesen): Bestellnummer, Mindestmenge, Schritte, Preis
  const check = async () => { K.look = {}; K.lookT = 0; const sh = shopOf(curPo()?.partner); if (!K.lines.length) return; if (!sh) throw new Error(`Zu „${curPo()?.partner}“ ist kein Shop hinterlegt.`); await needExt();
    K.busy = `Sehe bei ${SHOPS[sh].host} nach, was es gibt und in welchen Mengen …`; draw(); const all = K.lines.filter(l => l.sku || l.ean).map(l => ({ k: l.pid, sku: l.sku, ean: l.ean })), look = {};
    // in Teilen, damit Chrome die Erweiterung bei langen Bestellungen nicht beendet
    for (let i = 0; i < all.length; i += 40) { const ask = () => X.extSend({ type: "cgcheck", shop: sh, items: all.slice(i, i + 40) }); let r = await ask(); if (r?.login && await ensureLogin(X, K, sh, SHOPS[sh].host, draw)) { draw(); r = await ask(); }
      if (r?.login) throw new Error(`Du bist nicht bei ${SHOPS[sh].host} angemeldet.`); if (!r?.rows) throw new Error(r?.error || "Der Shop hat nicht geantwortet."); for (const x of r.rows) look[x.k] = x; }
    K.look = look; for (const l of K.lines) if (!K.look[l.pid] && (l.sku || l.ean)) K.look[l.pid] = { msg: "Nummer ungültig, bitte in etron prüfen" }; K.lookT = Date.now(); };
  const read = w => run("Lese die Bestellung aus etron …", async () => { const r = await loadOrders(X, FIND, w, K.po); if (r.po !== K.po) { K.man = {}; K.off = {}; K.res = null; K.wrote = ""; } Object.assign(K, r); await check(); });
  // Neuer Bestellvorgang: erst Planer (Tommys Regel für alle Lieferanten), dann frisch lesen. Scheitert er, geht nichts still mit alten Mengen weiter.
  const start = async w => { if (K.busy) return; K.pl = { on: true, t: Date.now(), wish: w }; Object.assign(K, { res: null, wrote: "", sure: "", login: null, lines: [], pos: null, man: {}, off: {}, look: {}, lookT: 0 }); const tell = on => X.extSend({ type: "asm_state", on }).catch(() => {});
    await run("planer", async () => { let pre = true; try { await needExt(); tell(true); /* Knopf in etron schon jetzt sperren: ein zweiter Klick ginge sonst verloren */ K.pl.chk = true; draw(); const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle).");
      // zuerst die Anmeldung im richtigen Shop, dann erst der Planer
      { const o = await loadOrders(X, FIND, w, K.po, true), sh = shopOf(o.pos.find(p => p.id === o.po)?.partner); if (sh) { await ensureLogin(X, K, sh, SHOPS[sh].host, draw); } } pre = false; K.pl.chk = false; K.pl.t = Date.now(); draw(); tell(true); await X.freshConfig().catch(() => {}); await runPlaner(X, c); K.pl = { ok: true, t: Date.now(), wish: w }; X.dlog("INFO", "Cubegolem-Warenkorb: etron-Planer fertig"); }
      catch (e) { if (e.login || pre) { K.pl = null; if (w) K.po = w; throw e; } K.pl = { err: String(e.message || e), t: Date.now(), wish: w }; X.dlog("WARN", "Cubegolem-Warenkorb: Planer " + K.pl.err); } finally { tell(false); } });
    if (K.pl?.ok) await read(w); };
  // Aufruf vom Knopf in etron (#cgkorb-429.<Zeit>): jeder Klick ist ein neuer Bestellvorgang
  if (X.etronOn() && !K.busy && wish && arg !== K.arg) { K.arg = arg; setTimeout(() => start(wish), 0); }
  const C = calc(X), items = cgItems(C), D = diffs(C), po = curPo(), ext = X.extVer(), extOld = ext && ext !== "true" && ext !== "false" && verLess(ext, CG_EXT), dis = K.busy ? "disabled" : "", at = X.config()?.cgkorb || {}, last = at["l" + K.po], lock = at["o" + K.po];
  const ask = K.lines.length && (last || (po && !OPEN.includes(po.state))), ready = !!(K.pl?.ok || K.pl?.skip) && K.lookT, cost = C.filter(e => e.on).reduce((s, e) => s + (e.s.price || e.price) * e.qtyKorb, 0), up = C.filter(e => e.on && !e.isMan && e.qtyKorb > e.qty), hm = t => new Date(t).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" });
  const nmOf = r => K.lines.find(l => l.pid === r.k)?.name || r.k, bad = (K.res?.rows || []).filter(r => r.got < r.want);
  app.innerHTML = `<div><h1>Cubegolem-Warenkorb</h1><p class="sub">Legt eine offene Cube-Golem-Bestellung aus etron in den Warenkorb von cubegolem.de oder cubegolem.si. Bestellt wird dabei nichts, das machst du im Shop selbst.</p></div>
  ${!X.etronOn() ? '<div class="note bad">etron ist nicht verbunden (Einstellungen → etron-Schnittstelle).</div>' : ""}
  ${extOld ? `<div class="note bad">Dafür braucht die Chrome-Erweiterung Version ${CG_EXT} (jetzt: ${esc(ext)}). <a href="download/erweiterung-${CG_EXT}.zip">Erweiterung ${CG_EXT} herunterladen</a>, den Inhalt über den alten Ordner kopieren und unter chrome://extensions auf „Neu laden“ klicken.</div>` : ""}
  <div class="panel"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">
    ${K.pos?.length ? `<label>Bestellung <select id="cg-po" ${dis}>${K.pos.map(p => `<option value="${p.id}" ${p.id === K.po ? "selected" : ""}>${esc(p.name)} · ${esc(SHOPS[shopOf(p.partner)]?.host || p.partner)}${OPEN.includes(p.state) ? "" : " (bestätigt)"}</option>`).join("")}</select></label>` : ""}
    <button type="button" id="cg-load" class="${K.pos ? "" : "pri"}" ${dis} title="Startet zuerst den etron-Planer, damit auch heute verkaufte Artikel dabei sind">${K.pos ? "Planer starten und neu lesen" : "Bestellung holen (startet den Planer)"}</button></div>
    <p class="muted">Verkauft der Shop nur größere Mengen, wird aufgerundet, wenn sie in höchstens ${cfg.months} Monaten verkauft sind, oder bei Zubehör, wenn sie höchstens ${eur(cfg.cheap)} kosten. Sonst fragt die App. Ändern kannst du das auf der Seite <a href="#asmkorb">Asmodee-Warenkorb</a>.</p></div>
  ${loginHtml(K, esc)}
  ${K.pl?.on && K.pl.chk && !K.login ? `<div class="note" role="status">… Prüfe die Anmeldung im Shop …</div>` : ""}
  ${K.pl?.on && !K.pl.chk && !K.login ? `<div class="note" role="status" style="font-size:17px;padding:16px;border:2px solid var(--warn)"><b>⏳ Der etron-Planer läuft (<span id="cg-sec">0:00</span>)</b><br>Er sucht alle Artikel, die nachbestellt werden müssen, auch die von heute. Bitte warten und dieses Fenster offen lassen. Danach erscheint die Bestellung von selbst.</div>` : ""}
  ${K.pl?.err ? `<div class="note bad" style="font-size:16px"><b>Der etron-Planer ist nicht durchgelaufen.</b> Artikel, die heute verkauft wurden, können in der Bestellung fehlen.<br><span class="muted">${esc(K.pl.err)}</span><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="pri" id="cg-plre" ${dis}>Planer noch einmal starten</button><button type="button" id="cg-plskip" ${dis}>Ohne Planer weitermachen</button></div></div>` : ""}
  ${K.pl?.ok && K.pos ? `<p class="ok">✓ Planer fertig um ${hm(K.pl.t)}, die Bestellung ist aktuell.${K.lookT ? ` Mengen bei ${esc(host)} geprüft um ${hm(K.lookT)}.` : ""}</p>` : K.pl?.skip ? '<p class="bad">Ohne Planer gelesen: Artikel von heute können fehlen.</p>' : ""}
  ${K.busy && !K.pl?.on && !K.login ? `<div class="note" role="status">… ${esc(K.busy)}</div>` : ""}${K.st ? `<div class="note bad">${esc(K.st)}</div>` : ""}${K.wrote || ""}
  ${K.res ? `<div class="note${bad.length ? "" : " ok"}"><b>${bad.length ? `${K.res.rows.length - bad.length} von ${K.res.rows.length} Artikeln liegen im Warenkorb von ${esc(host)}.` : `✓ Alle ${K.res.rows.length} Artikel liegen im Warenkorb von ${esc(host)}.`}</b> Bitte dort prüfen und selbst bestellen.${bad.length ? ` Das fehlt noch:<ul>${bad.map(r => `<li>${esc(nmOf(r))}: ${r.got} statt ${r.want}${r.msg ? ` (${esc(r.msg)})` : ""}</li>`).join("")}</ul>` : ""}${K.res.other ? `<p>Im Warenkorb liegen außerdem ${K.res.other} andere Artikel, die nicht aus dieser Bestellung sind.</p>` : ""}</div>` : ""}
  ${K.pos && !K.pos.length ? '<div class="note">In etron gibt es gerade keine offene Cube-Golem-Angebotsanfrage.</div>' : ""}
  ${K.lines.length ? `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><button type="button" class="pri" id="cg-go" ${K.busy || !ready || !items.length || extOld || lock ? "disabled" : ""}>${K.sure === "go" ? "Wirklich noch einmal hineinlegen?" : K.lookT ? `${items.length} Artikel in den Warenkorb von ${esc(host)} legen` : "Zuerst Shop prüfen"}</button>
    ${po && WRITE.includes(po.state) && K.lookT ? `<button type="button" id="cg-write" ${K.busy || !D.length ? "disabled" : ""}>${D.length ? `${D.length} geänderte Mengen in ${esc(po.name)} eintragen${D.some(e => e.zero) ? ` (${D.filter(e => e.zero).length} davon auf 0)` : ""}` : "Mengen stimmen mit etron überein"}</button>` : ""}
    <button type="button" id="cg-look" ${dis}>Shop noch einmal prüfen</button>${K.lookT ? `<span class="muted">Einkauf ca. ${eur(cost)} netto laut Shop</span>` : ""}</div>
  ${up.length ? `<div class="note"><b>${up.length} Artikel aufgerundet</b>, weil ${esc(host)} sie nur in größeren Mengen verkauft. Sie sind in der Liste markiert, jede Menge lässt sich ändern.</div>` : ""}
  ${C.some(e => e.on && e.s.stock === "empty") ? `<div class="note"><b>${C.filter(e => e.on && e.s.stock === "empty").length} Artikel sind bei ${esc(host)} derzeit nicht lieferbar.</b> Willst du sie nicht mitbestellen, nimm den Haken weg. <button type="button" class="sm" id="cg-nostock" ${dis}>Alle nicht lieferbaren abwählen</button></div>` : ""}
  ${lock ? `<div class="note bad">Beim letzten Mal konnte der Warenkorb nicht nachgeprüft werden. Bitte zuerst bei ${esc(host)} nachsehen, was drin liegt, sonst liegen Mengen doppelt drin. <button type="button" class="sm" id="cg-unlock" ${dis}>Habe ich geprüft</button></div>` : ""}${ask ? `<p class="bad">${last ? `Diese Bestellung wurde am ${new Date(last).toLocaleString("de-AT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} schon in den Warenkorb gelegt.` : `${esc(po.name)} ist in etron schon bestätigt.`} Bitte nur weitermachen, wenn sie bei ${esc(host)} noch nicht bestellt ist.</p>` : ""}
  ${C.some(e => e.zero) ? `<p class="muted">${C.filter(e => e.zero).length} Artikel werden nicht bestellt. Damit sie in etron nicht als bestellt gelten, bitte vor dem Bestätigen „geänderte Mengen eintragen“ klicken, dann stehen sie dort auf 0.</p>` : ""}
  <div class="tablebox scroll cgt" style="max-height:65vh"><table><thead><tr><th></th><th>Artikel</th><th>Lieferanten-Nr.</th><th>Lager</th><th>Verkauft 12 Monate</th><th>Schritte im Shop</th><th>Menge etron</th><th>Menge Warenkorb</th><th>Preis Shop</th><th>Bestand Shop</th></tr></thead><tbody>
    ${C.map(e => `<tr class="${e.on || !K.lookT ? "" : "dim"}${e.on && !e.isMan && e.qtyKorb > e.qty ? " up" : ""}"><td><input type="checkbox" data-cgon="${e.pid}" aria-label="${esc(e.name)} mitnehmen" ${e.on ? "checked" : ""} ${e.blocked || e.bad || !e.s?.id || K.busy ? "disabled" : ""}></td><td>${esc(e.name)}${e.blocked ? ` <span class="bad">${esc(e.blocked)}</span>` : ""}${e.rare && e.s?.id ? ` <span class="bad">${e.sold ? "nur 1×" : "nie"} verkauft in 12 Monaten: wirklich nachbestellen? Dann Haken setzen.</span>` : ""}${e.g.ask && !e.isMan ? ` <span class="bad">${esc(e.g.ask)}</span>` : ""}${e.left && K.lookT ? ' <span class="muted">Steht weiter in der etron-Bestellung, bei Bedarf dort von Hand ändern.</span>' : ""}</td>
      <td class="mono">${esc(e.sku)}${e.s?.sku && e.s.sku !== e.sku.toUpperCase() ? `<br><span class="muted">im Shop: ${esc(e.s.sku)}</span>` : ""}${e.s?.id && e.ean && eanKey(e.s.ean) !== eanKey(e.ean) ? '<br><span class="muted">im Shop andere EAN</span>' : ""}</td><td>${e.stock}</td><td>${e.sold}</td><td>${e.s?.id ? (e.s.step > 1 || e.s.min > 1 ? `<b>${e.s.step > 1 ? `${e.s.step}er` : `ab ${e.s.min}`}</b>` : "einzeln") : "–"}</td><td>${e.qty}</td>
      <td><input data-cgq="${e.pid}" id="cg-q-${e.pid}" value="${e.qtyKorb}" inputmode="numeric" style="width:4em" ${dis}> ${e.bad ? `<span class="bad">${esc(e.bad)}</span>` : e.isMan ? '<span class="muted">von Hand</span>' : e.g.why ? `<span class="ok">aufgerundet:</span> <span class="muted">${esc(e.g.why)}</span>` : ""}${e.isMan ? ` <button type="button" class="sm" data-cgr="${e.pid}" title="Zurück auf den Vorschlag" ${dis}>↺</button>` : ""}</td>
      <td>${e.s?.price ? eur(e.s.price) : "–"}</td><td>${e.s?.stock === "empty" ? `<span class="bad">${STOCK.empty}</span>` : esc(STOCK[e.s?.stock] || "–")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  loginBind(K, app); const on = (s, ev, f) => { const e = app.querySelector(s); if (e) e[ev] = f; }, each = (s, f) => app.querySelectorAll(s).forEach(f);
  on("#cg-load", "onclick", () => start(K.po)); on("#cg-po", "onchange", ev => { K.sure = ""; if (old()) start(+ev.target.value); else read(+ev.target.value); }); on("#cg-look", "onclick", () => { K.res = null; run("Prüfe den Shop …", check); });
  on("#cg-plre", "onclick", () => start(K.pl.wish)); on("#cg-plskip", "onclick", () => { const w = K.pl.wish; K.pl = { skip: true, t: Date.now(), wish: w }; read(w); });
  on("#cg-unlock", "onclick", async () => { await X.patchConfig("cgkorb", { ["o" + K.po]: 0 }); draw(); });
  on("#cg-nostock", "onclick", () => { for (const e of calc(X)) if (e.on && e.s.stock === "empty") K.off[e.pid] = true; draw(); });
  if (K.pl?.on) { clearInterval(K.tick); const tick = () => { const e = document.getElementById("cg-sec"); if (!e || !K.pl?.on) return clearInterval(K.tick); const s = Math.floor((Date.now() - K.pl.t) / 1000); e.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }; tick(); K.tick = setInterval(tick, 1000); }
  each("[data-cgon]", c => c.onchange = () => { K.off[c.dataset.cgon] = !c.checked; draw(); });
  each("[data-cgq]", i => i.onchange = () => { const n = parseInt(i.value, 10), k = i.dataset.cgq; if (i.value.trim() === "") delete K.man[k]; else K.man[k] = Number.isFinite(n) ? Math.min(9999, Math.max(0, n)) : 0; setTimeout(draw, 0); });
  each("[data-cgr]", b => b.onclick = () => { delete K.man[b.dataset.cgr]; draw(); });
  on("#cg-write", "onclick", () => { const L = diffs(calc(X)); /* frisch rechnen: eine gerade getippte Menge ist beim Klick noch nicht neu gezeichnet */ run("Trage die Mengen in etron ein …", async () => { const r = await writeQty(X, K.po, K.sup, L, "Cubegolem"); Object.assign(K, await loadOrders(X, FIND, K.po, K.po));
    K.wrote = `<div class="note ${r.err.length ? "bad" : "ok"}">${r.err.length ? "⚠" : "✓"} ${r.ok} Mengen in etron geändert.${r.err.length ? " " + r.err.map(esc).join(" · ") : ""}</div>`; }); });
  on("#cg-go", "onclick", ev => { if (K.busy) return; const L = cgItems(calc(X)), poId = K.po, sh = shop; if (!L.length || !sh) return;
    if (old()) { X.toast("Die Bestellung wurde vor über 30 Minuten gelesen. Der Planer läuft noch einmal, bitte danach kurz prüfen."); return start(poId); }
    if (ask && K.sure !== "go") { K.sure = "go"; ev.target.textContent = "Wirklich noch einmal hineinlegen?"; return; } K.sure = ""; K.res = null;
    run(`Fülle den Warenkorb von ${host}. Bitte nichts anklicken.`, async () => { await needExt(); const mark = o => X.patchConfig("cgkorb", o); let r;
      try { r = await X.extSend({ type: "cgcart", shop: sh, items: L.map(({ pids, ...x }) => x) }); if (r?.login && await ensureLogin(X, K, sh, host, draw)) { draw(); r = await X.extSend({ type: "cgcart", shop: sh, items: L.map(({ pids, ...x }) => x) }); } } catch (e) { if (e.login) throw e; await mark({ ["l" + poId]: Date.now(), ["o" + poId]: Date.now() }); throw new Error(`Die Verbindung zur Chrome-Erweiterung ist abgebrochen. Bitte im Warenkorb von ${host} nachsehen, was schon drin liegt.`); }
      if (r?.login) throw new Error(`Du bist nicht bei ${host} angemeldet.`); if (r?.error) { if (r.odd || r.added) await mark({ ["l" + poId]: Date.now(), ...(r.odd ? { ["o" + poId]: Date.now() } : {}) }); throw new Error(r.error + (r.k ? ` Artikel: ${K.lines.find(l => l.pid === r.k)?.name || r.k}. Du kannst ihn abwählen und den Rest übertragen.` : "")); }
      K.res = r; X.dlog("INFO", `Cubegolem-Warenkorb (${host}): ${r.rows.filter(x => x.got >= x.want).length} von ${r.rows.length} Artikeln im Warenkorb`);
      if (r.rows.some(x => x.got > 0) && await mark({ ["l" + poId]: Date.now() }) === false) X.toast("Konnte nicht speichern, dass diese Bestellung schon im Warenkorb liegt."); }); });
}
