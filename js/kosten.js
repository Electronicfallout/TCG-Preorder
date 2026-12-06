// Kosten-Check (Tommy, 06.12.): Warum ändert sich der Kostenpreis im Artikel (standard_price) nach Zubuchungen oft nicht?
// NUR LESEND: liest Artikel, Kategorien, Nachbestellregeln, Zugänge (stock.move), Bewertungsposten (stock.valuation.layer),
// Bestellzeilen und Lieferantenrechnungszeilen. Keine Kunden- oder Partnerfelder. Nichts wird in etron geändert oder gespeichert.
// Hintergrund etron (Odoo 16), AVCO: Bei jedem Zugang rechnet etron Kosten = (Bestand vorher × alte Kosten + Zugang × Zugangspreis) ÷ Bestand nachher.
// Der Zugangspreis kommt aus der Bestellzeile. Ohne Bestellzeile (Eingang von Hand, Bestandskorrektur) nimmt etron die alten Kosten → keine Änderung.
// „Manuell“ (periodische Bewertung): keine automatischen Buchungen, ein abweichender Rechnungspreis wird NICHT in die Kosten übernommen.

// Gründe, Reihenfolge = Priorität für den Hauptgrund
export const REASONS = {
  consu: { t: "Kein Lagerartikel", bad: true, d: "Artikeltyp ist nicht „Lagerprodukt“: etron bewertet den Bestand nicht, die Kosten ändern sich nie automatisch." },
  method: { t: "Kostenmethode nicht AVCO", bad: true, d: "Die Kategorie rechnet mit Standardpreis oder FIFO statt Durchschnitt (AVCO)." },
  nopo: { t: "Zugang ohne Bestellzeile", bad: true, d: "Wareneingang ohne Verknüpfung zu einer Bestellzeile (z. B. ohne Lieferschein, Sammelvalidierung, Eingang von Hand): etron bewertet ihn mit den alten Kosten." },
  inv: { t: "Bestandskorrektur statt Wareneingang", bad: true, d: "Zugang über Inventur/Bestandskorrektur: etron bewertet ihn immer mit den alten Kosten." },
  po0: { t: "Bestellpreis 0 €", bad: true, d: "Die Bestellzeile hat 0 € als Preis: der Durchschnitt sinkt bzw. stimmt nicht." },
  oldp: { t: "Mit alten Kosten bewertet", bad: true, d: "Zugang hat eine Bestellzeile mit anderem Preis, wurde aber zu den alten Kosten bewertet (z. B. Preis erst nach dem Wareneingang eingetragen)." },
  neg: { t: "Bestand vorher negativ", bad: true, d: "Vor dem Zugang war der bewertete Bestand im Minus (z. B. Vorverkäufe): der Durchschnitt wird verzerrt." },
  bill: { t: "Rechnungspreis ≠ Bestellpreis", bad: true, d: "Die Lieferantenrechnung hat einen anderen Preis als die Bestellung. Bei manueller Bewertung übernimmt etron den Rechnungspreis nicht." },
  manual: { t: "Kosten von Hand geändert", bad: true, d: "Im Zeitraum wurden die Kosten im Artikel direkt geändert (Bewertungsposten „manuell geändert“)." },
  drift: { t: "Kosten ≠ Bewertung", bad: true, d: "Kostenpreis im Artikel passt nicht zum Durchschnitt der Bewertungsposten: wurde von Hand, per Import oder von einem anderen Programm überschrieben." },
  noval: { t: "Kein Bewertungsposten", bad: true, d: "Zum Zugang gibt es keinen Bewertungsposten, etron hat ihn nicht bewertet." },
  small: { t: "Kleiner Zugang, großer Altbestand", bad: false, d: "Der Zugang ist klein im Vergleich zum Bestand davor, der Durchschnitt ändert sich nur wenig. Das ist richtig gerechnet." },
  same: { t: "Preis gleich alten Kosten", bad: false, d: "Der neue Einkaufspreis ist (fast) gleich den alten Kosten, es gibt nichts zu ändern." },
  ok: { t: "In Ordnung", bad: false, d: "Kosten wurden mit dem Bestellpreis neu gemittelt." },
};
const ORDER = Object.keys(REASONS);
const DISPLAY_RE = /display|\bbox\b|booster[- ]?box|\b(12|18|24|30|36)er\b/i;
const idOf = v => Array.isArray(v) ? +v[0] : +v || 0, nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";
const tol = x => Math.max(0.01, Math.abs(x) * 0.005);
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= tol(b);
const plPrice = l => { const pq = +l.product_qty || 0; if (pq > 0 && l.price_subtotal != null) return (+l.price_subtotal || 0) / pq; return (+l.price_unit || 0) * (1 - (+l.discount || 0) / 100); };

// Auswertung ohne etron-Zugriff (testbar). raw = Datensätze so, wie etron sie liefert.
export function analyze(raw, opt = {}) {
  const { prods = [], cats = [], moves = [], svls = [], pols = [], bills = [], locs = [], ops = [], qf = "quantity_done", hasSvl = true } = raw;
  const minDev = opt.minDev ?? 0.05;
  const catM = new Map(cats.map(c => [+c.id, c])), locM = new Map(locs.map(l => [+l.id, l])), polM = new Map(pols.map(l => [+l.id, l]));
  const opP = new Set(ops.map(o => idOf(o.product_id)));
  const billBy = new Map(); for (const b of bills) { const k = idOf(b.purchase_line_id), q = +b.quantity || 0; if (!k || q <= 0) continue; const e = billBy.get(k) || [0, 0]; e[0] += q; e[1] += +b.price_subtotal || 0; billBy.set(k, e); }
  const svlByP = new Map(), svlByM = new Map();
  for (const s of svls) { const p = idOf(s.product_id); (svlByP.get(p) || svlByP.set(p, []).get(p)).push(s); const m = idOf(s.stock_move_id); if (m) (svlByM.get(m) || svlByM.set(m, []).get(m)).push(s); }
  const P = new Map();
  for (const r of prods) {
    const pid = +r.id, cat = catM.get(idOf(r.categ_id)) || null;
    const type = r.detailed_type || r.type || "";
    const method = r.cost_method || cat?.property_cost_method || "";
    const p = { pid, name: String(r.name || ""), code: String(r.default_code || ""), archived: r.active === false, std: r.standard_price != null ? +r.standard_price : null,
      qty: typeof r.qty_available === "number" ? r.qty_available : null, qsvl: typeof r.quantity_svl === "number" ? r.quantity_svl : null, vsvl: typeof r.value_svl === "number" ? r.value_svl : null,
      cat: cat ? String(cat.complete_name || cat.name || "") : nameOf(r.categ_id), type, method, valuation: cat?.property_valuation || "", rule: opP.has(pid), display: DISPLAY_RE.test(String(r.name || "")),
      moves: [], reasons: new Map(), lastEk: null, lastEkDate: "", lastEkRef: "", openQty: 0, manual: [] };
    P.set(pid, p);
    // Bewertungsposten rückwärts ab dem heutigen bewerteten Bestand: Bestand/Wert VOR jedem Posten
    const sv = (svlByP.get(pid) || []).sort((a, b) => a.id - b.id); let Q = p.qsvl, V = p.vsvl;
    for (let i = sv.length - 1; i >= 0; i--) { const s = sv[i]; if (Q == null || V == null) { s.qb = s.vb = null; continue; } Q -= +s.quantity || 0; V -= +s.value || 0; s.qb = Q; s.vb = V; }
    for (const s of sv) if (Math.abs(+s.quantity || 0) < 1e-9 && /manual|manuell|von hand|modified|geändert/i.test(String(s.description || ""))) p.manual.push({ date: String(s.create_date || ""), text: String(s.description || "") });
  }
  // letzter Einkaufspreis und offene Bestellmenge je Artikel
  for (const l of pols) { const p = P.get(idOf(l.product_id)); if (!p) continue; const d = String(l.date_order || "");
    if ((+l.qty_received || 0) > 0 && d >= p.lastEkDate) { p.lastEk = plPrice(l); p.lastEkDate = d; p.lastEkRef = nameOf(l.order_id); }
    // Displays werden oft ohne Bestellung zugebucht (Tommy, 06.12.): dann zählt die letzte Bestellung, auch wenn sie in etron noch nicht als geliefert gebucht ist
    if (d >= (p.anyEkDate || "")) { p.anyEk = plPrice(l); p.anyEkDate = d; p.anyEkRef = nameOf(l.order_id); }
    if (l.state === "purchase") p.openQty += Math.max(0, (+l.product_qty || 0) - (+l.qty_received || 0)); }
  for (const m of moves) {
    const p = P.get(idOf(m.product_id)); if (!p) continue;
    const src = locM.get(idOf(m.location_id)), usage = src?.usage || "", pl = polM.get(idOf(m.purchase_line_id)) || null, qty = +m[qf] || +m.product_uom_qty || 0;
    const ss = svlByM.get(+m.id) || [], sq = ss.reduce((t, s) => t + (+s.quantity || 0), 0), sval = ss.reduce((t, s) => t + (+s.value || 0), 0);
    const first = ss.slice().sort((a, b) => a.id - b.id)[0], qb = first?.qb ?? null, vb = first?.vb ?? null, avgB = qb != null && qb > 1e-6 ? vb / qb : null;
    const unit = sq > 1e-9 ? sval / sq : null, po = pl ? plPrice(pl) : null, be = pl ? billBy.get(+pl.id) : null, bill = be && be[0] > 0 ? be[1] / be[0] : null;
    const rs = [];
    if (p.type && p.type !== "product") rs.push("consu");
    else if (p.method && p.method !== "average") rs.push("method");
    else {
      if (usage === "inventory") rs.push("inv"); else if (!pl) rs.push("nopo");
      if (pl && Math.abs(po) < 0.005) rs.push("po0");
      if (hasSvl && !ss.length) rs.push("noval");
      if (pl && po > 0 && unit != null && avgB != null && near(unit, avgB) && !near(po, avgB)) rs.push("oldp");
      if (qb != null && qb < -1e-6) rs.push("neg");
      if (pl && bill != null && po != null && Math.abs(bill - po) > Math.max(0.01, Math.abs(po) * 0.01)) rs.push("bill");
      if (!rs.length) { if (po != null && avgB != null && near(po, avgB)) rs.push("same"); else if (qb != null && qb > 0 && qty / (qb + qty) < 0.25 && avgB != null && po != null && Math.abs(po - avgB) / avgB > 0.05) rs.push("small"); else rs.push("ok"); }
    }
    const mv = { id: +m.id, date: String(m.date || ""), ref: String(m.reference || nameOf(m.picking_id) || ""), origin: String(m.origin || ""), src: src ? String(src.complete_name || src.name || "") : nameOf(m.location_id), usage, qty,
      po, poRef: pl ? nameOf(pl.order_id) : "", unit, avgB, qb, bill, rs };
    p.moves.push(mv);
    for (const r of rs) p.reasons.set(r, (p.reasons.get(r) || 0) + 1);
  }
  const rows = [];
  for (const p of P.values()) {
    if (!p.moves.length) continue;
    p.moves.sort((a, b) => b.date.localeCompare(a.date));
    if (p.manual.length) p.reasons.set("manual", p.manual.length);
    if (p.qsvl != null && p.qsvl > 1e-6 && p.vsvl != null && p.std > 0 && p.type === "product" && (!p.method || p.method === "average")) { const a = p.vsvl / p.qsvl; p.svlAvg = a; if (Math.abs(p.std - a) > Math.max(0.02, a * 0.02)) p.reasons.set("drift", 1); }
    if (p.lastEk == null && p.anyEk != null) { p.lastEk = p.anyEk; p.lastEkDate = p.anyEkDate; p.lastEkRef = p.anyEkRef + " (nicht geliefert gebucht)"; }
    p.dev = p.std != null && p.lastEk > 0 ? (p.std - p.lastEk) / p.lastEk : null;
    p.main = ORDER.find(k => p.reasons.has(k)) || "ok";
    p.bad = [...p.reasons.keys()].some(k => REASONS[k].bad);
    p.affected = p.bad || (p.dev != null && Math.abs(p.dev) >= minDev);
    p.nIn = p.moves.length; p.nNoPo = p.moves.filter(m => m.rs.includes("nopo") || m.rs.includes("inv")).length; p.last = p.moves[0].date;
    rows.push(p);
  }
  return rows;
}

// ---------- Seite
const K = { from: "", to: "", busy: false, prog: "", err: "", notes: [], rows: null, q: "", rf: "", only: true, minDev: 5, rule: "", disp: "", cat: "", open: new Set(), sort: "dev" };
export function renderKosten(app, X) {
  const { esc, store } = X;
  if (!K.from) { const d = new Date(); d.setDate(d.getDate() - 90); K.from = store("vb.ko.from") || d.toISOString().slice(0, 10); }
  if (!X.etronOn()) {
    app.innerHTML = `<div class="panel"><h1>Kosten-Check</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`;
    X.extCheck().then(v => v && X.rerender()); return;
  }
  const money = x => x == null || isNaN(x) ? "" : Number(x).toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const n0 = x => x == null ? "" : Number(x).toLocaleString("de-AT", { maximumFractionDigits: 2 });
  const fd = d => d ? d.slice(0, 10).split("-").reverse().join(".") : "";
  const pc = x => x == null ? "" : (x > 0 ? "+" : "") + Math.round(x * 100) + " %";
  const pill = (k, n) => `<span class="pill" title="${esc(REASONS[k].d)}" style="font-size:11px;${REASONS[k].bad ? "background:#fde2e2;color:#9b1c1c" : ""}">${esc(REASONS[k].t)}${n > 1 ? " ×" + n : ""}</span>`;
  const q = K.q.trim().toLowerCase();
  const all = K.rows || [];
  const aff = p => p.bad || (p.dev != null && Math.abs(p.dev) * 100 >= (+K.minDev || 0));
  const rows = all.filter(p => (!K.only || aff(p)) && (!K.rf || p.reasons.has(K.rf))
    && (!K.rule || (K.rule === "ja") === p.rule) && (!K.disp || (K.disp === "ja") === p.display) && (!K.cat || p.cat === K.cat)
    && (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)));
  const srt = { dev: (a, b) => Math.abs(b.dev ?? 0) - Math.abs(a.dev ?? 0), last: (a, b) => b.last.localeCompare(a.last), name: (a, b) => a.name.localeCompare(b.name), nopo: (a, b) => b.nNoPo - a.nNoPo };
  rows.sort(srt[K.sort] || srt.dev);
  const cnt = {}; for (const p of rows) for (const [k, n] of p.reasons) { const c = cnt[k] || (cnt[k] = { p: 0, m: 0, q: 0 }); c.p++; c.m += n; c.q += p.moves.filter(m => m.rs.includes(k)).reduce((t, m) => t + m.qty, 0); }
  const cats = [...new Set(all.map(p => p.cat))].sort((a, b) => a.localeCompare(b));
  const sel = (id, cur, opts) => `<select id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${(cur || "") === k ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const methT = m => ({ average: "AVCO", standard: "Standard", fifo: "FIFO" }[m] || m || "?"), valT = v => ({ manual_periodic: "manuell", real_time: "automatisch" }[v] || v || "");
  app.innerHTML = `<div><h1>Kosten-Check</h1><p class="sub">Prüft nur lesend, warum der Kostenpreis im Artikel nach Zubuchungen gleich bleibt. Liest Artikel, Zugänge, Bewertung, Bestellungen und Lieferantenrechnungen aus etron (keine Kundendaten). In etron wird nichts geändert.</p></div>
  <div class="panel"><div class="row">
    <label>Zugänge von <input type="date" id="ko-from" value="${esc(K.from)}"></label>
    <label>bis <input type="date" id="ko-to" value="${esc(K.to)}"></label>
    <button class="pri" id="ko-go" ${K.busy ? "disabled" : ""}>${K.busy ? "Lese etron …" : K.rows ? "Neu prüfen" : "Prüfen"}</button>
    <span class="muted" id="ko-prog">${esc(K.prog)}</span></div>
    ${K.err ? `<div class="note bad">${esc(K.err)}</div>` : ""}${K.notes.length ? `<div class="note">${K.notes.map(esc).join("<br>")}</div>` : ""}
    <details><summary class="muted">Wie rechnet etron die Kosten?</summary><p class="muted" style="margin:4px 0">AVCO (Durchschnitt): bei jedem Zugang ist Kosten neu = (Bestand vorher × alte Kosten + Zugang × Zugangspreis) ÷ Bestand nachher. Der Zugangspreis kommt aus der <b>Bestellzeile</b>. Hat der Zugang keine Bestellzeile (Eingang ohne Lieferschein/Bestellung, Bestandskorrektur), nimmt etron die alten Kosten, und es ändert sich nichts. „Manuell“ heißt: etron macht dabei keine automatischen Buchhaltungsbuchungen und übernimmt einen anderen Rechnungspreis nicht in die Kosten.</p></details></div>
  ${K.rows ? `
  <div class="tiles"><div class="tile"><b>${all.length}</b><span>Artikel mit Zugängen</span></div><div class="tile"><b class="${all.filter(aff).length ? "bad" : ""}">${all.filter(aff).length}</b><span>betroffen</span></div>
    <div class="tile"><b>${all.reduce((t, p) => t + p.nIn, 0)}</b><span>Zugänge</span></div><div class="tile"><b>${all.reduce((t, p) => t + p.nNoPo, 0)}</b><span>davon ohne Bestellzeile</span></div></div>
  <div class="panel"><b>Gründe</b> <span class="muted">(in der gefilterten Liste; anklicken filtert)</span>
    <div class="tablebox"><table><thead><tr><th>Grund</th><th class="n">Artikel</th><th class="n">Zugänge</th><th class="n">Stück</th><th>Bedeutung</th></tr></thead><tbody>
    ${ORDER.filter(k => cnt[k]).map(k => `<tr data-kor="${k}" style="cursor:pointer${K.rf === k ? ";background:var(--surface2)" : ""}"><td>${pill(k)}</td><td class="n">${cnt[k].p}</td><td class="n">${k === "manual" || k === "drift" ? "" : cnt[k].m}</td><td class="n">${k === "manual" || k === "drift" ? "" : n0(cnt[k].q)}</td><td class="muted">${esc(REASONS[k].d)}</td></tr>`).join("")}
    </tbody></table></div></div>
  <div class="row">
    <label class="row" style="gap:6px"><input type="checkbox" id="ko-only" ${K.only ? "checked" : ""}> nur betroffene</label>
    <label title="Artikel gilt auch als betroffen, wenn die Kosten so viel vom letzten Einkaufspreis abweichen">Abweichung ab <input type="number" id="ko-min" min="0" max="100" value="${esc(K.minDev)}" style="width:56px"> %</label>
    <label>Grund ${sel("ko-rf", K.rf, [["", "alle"], ...ORDER.map(k => [k, REASONS[k].t])])}</label>
    <label>Nachbestellregel ${sel("ko-rule", K.rule, [["", "alle"], ["ja", "mit Regel"], ["nein", "ohne Regel"]])}</label>
    <label>Displays ${sel("ko-disp", K.disp, [["", "alle"], ["ja", "nur Displays"], ["nein", "ohne Displays"]])}</label>
    <label>Kategorie ${sel("ko-cat", K.cat, [["", "alle"], ...cats.map(c => [c, c])])}</label>
    <label>Sortieren ${sel("ko-sort", K.sort, [["dev", "größte Abweichung"], ["nopo", "meiste Zugänge ohne Bestellzeile"], ["last", "letzter Zugang"], ["name", "Name"]])}</label>
    <input id="ko-q" placeholder="Artikel suchen" value="${esc(K.q)}" style="min-width:200px">
    <button id="ko-xlsx">Excel herunterladen</button></div>
  <p class="muted" style="margin:0">${rows.length} Artikel. Zeile anklicken zeigt die einzelnen Zugänge. „Ø vorher“ = Kosten laut Bewertung direkt vor dem Zugang, „bewertet mit“ = Preis, mit dem etron den Zugang gerechnet hat.</p>
  <style>#ko-t td.n{white-space:nowrap}#ko-t tr.ko-sub td{background:var(--surface2);font-size:13px}</style>
  <div class="tablebox scroll" style="max-height:72vh"><table id="ko-t"><thead><tr><th>Artikel</th><th>Kategorie</th><th class="n">Kosten jetzt</th><th class="n">Letzter EK</th><th class="n">Abweichung</th><th class="n">Lagernd</th><th class="n">Zugänge</th><th class="n">ohne Bestellzeile</th><th class="n" title="Bestellt, aber in etron noch nicht als geliefert gebucht">offen bestellt</th><th>Letzter Zugang</th><th>Gründe</th></tr></thead><tbody>
  ${rows.map(p => { const op = K.open.has(p.pid);
    return `<tr data-kop="${p.pid}" style="cursor:pointer"><td>${op ? "▾" : "▸"} ${esc(p.name)}${p.archived ? ` <span class="muted">(archiviert)</span>` : ""}<div class="muted" style="font-size:12px">${esc([p.code, p.rule ? "Nachbestellregel" : "", p.display ? "Display" : ""].filter(Boolean).join(" · "))}</div></td>
      <td>${esc(p.cat)}<div class="muted" style="font-size:12px">${esc(methT(p.method))}${p.valuation ? ", " + esc(valT(p.valuation)) : ""}${p.type && p.type !== "product" ? `, <span class="bad">${esc(p.type)}</span>` : ""}</div></td>
      <td class="n"><b>${money(p.std)}</b>${p.svlAvg != null && p.reasons.has("drift") ? `<div class="muted" style="font-size:12px">Bewertung ${money(p.svlAvg)}</div>` : ""}</td><td class="n">${money(p.lastEk)}<div class="muted" style="font-size:12px">${esc(p.lastEkRef)} ${esc(fd(p.lastEkDate))}</div></td>
      <td class="n ${p.dev != null && Math.abs(p.dev) >= (+K.minDev || 0) / 100 ? "bad" : ""}">${pc(p.dev)}</td><td class="n">${n0(p.qty)}</td><td class="n">${p.nIn}</td><td class="n ${p.nNoPo ? "bad" : ""}">${p.nNoPo || ""}</td><td class="n">${p.openQty ? n0(p.openQty) : ""}</td><td>${esc(fd(p.last))}</td>
      <td>${ORDER.filter(k => p.reasons.has(k)).map(k => pill(k, p.reasons.get(k))).join(" ")}</td></tr>`
    + (op ? `<tr class="ko-sub"><td colspan="11"><table style="width:100%"><thead><tr><th>Datum</th><th>Beleg</th><th>Herkunft</th><th class="n">Menge</th><th>Bestellung</th><th class="n">Bestellpreis</th><th class="n">Rechnung</th><th class="n">Bestand vorher</th><th class="n">Ø vorher</th><th class="n">bewertet mit</th><th>Grund</th></tr></thead><tbody>
      ${p.moves.map(m => `<tr><td>${esc(fd(m.date))}</td><td>${esc(m.ref)}${m.origin && m.origin !== m.ref ? `<div class="muted" style="font-size:12px">${esc(m.origin)}</div>` : ""}</td><td>${esc(m.src)}</td><td class="n">${n0(m.qty)}</td><td>${m.poRef ? esc(m.poRef) : `<span class="bad">keine</span>`}</td><td class="n">${money(m.po)}</td><td class="n">${money(m.bill)}</td><td class="n ${m.qb < 0 ? "bad" : ""}">${n0(m.qb)}</td><td class="n">${money(m.avgB)}</td><td class="n">${money(m.unit)}</td><td>${m.rs.map(k => pill(k)).join(" ")}</td></tr>`).join("")}
      ${p.manual.map(x => `<tr><td>${esc(fd(x.date))}</td><td colspan="10">${pill("manual")} <span class="muted">${esc(x.text)}</span></td></tr>`).join("")}
      </tbody></table></td></tr>` : ""); }).join("")}
  </tbody></table></div>` : `<p class="muted">„Prüfen“ liest alle Artikel mit Zugängen im Zeitraum. Je nach Menge dauert das ein bis zwei Minuten.</p>`}`;

  const $ = s => app.querySelector(s);
  $("#ko-from").onchange = e => { K.from = e.target.value; store("vb.ko.from", K.from); };
  $("#ko-to").onchange = e => { K.to = e.target.value; };
  $("#ko-go").onclick = () => run(X);
  if (!K.rows) return;
  const ch = (id, k, num) => { const el = $(id); if (el) el.onchange = e => { K[k] = e.target.type === "checkbox" ? e.target.checked : num ? +e.target.value : e.target.value; X.rerender(); }; };
  ch("#ko-only", "only"); ch("#ko-min", "minDev", true); ch("#ko-rf", "rf"); ch("#ko-rule", "rule"); ch("#ko-disp", "disp"); ch("#ko-cat", "cat"); ch("#ko-sort", "sort");
  $("#ko-q").oninput = e => { K.q = e.target.value; X.rerender(); };
  app.querySelectorAll("[data-kor]").forEach(r => r.onclick = () => { K.rf = K.rf === r.dataset.kor ? "" : r.dataset.kor; X.rerender(); });
  app.querySelectorAll("[data-kop]").forEach(r => r.onclick = () => { const k = +r.dataset.kop; K.open.has(k) ? K.open.delete(k) : K.open.add(k); X.rerender(); });
  $("#ko-xlsx").onclick = () => exportXlsx(X, rows, cnt).catch(e => X.toast("Excel: " + (e.message || e), 5000));
}

// ---------- Daten aus etron lesen (nur search_read / fields_get)
async function run(X) {
  if (K.busy) return; K.busy = true; K.err = ""; K.notes = []; K.prog = "Anmelden …"; X.rerender();
  const prog = t => { K.prog = t; const el = document.getElementById("ko-prog"); if (el) el.textContent = t; };
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    const call = (m, params) => X.ewCall(c, "GET", "/search_read/" + m, params).then(X.ewList);
    const fieldsOf = async m => { try { const r = await X.ewCall(c, "POST", `/call/${m}/fields_get`, null, { ids: [], args: [], kwargs: { attributes: ["type"] } }); const v = r?.result ?? r; return v && typeof v === "object" ? new Set(Object.keys(v)) : null; } catch (e) { return null; } };
    const all = async (m, dom, fields, label) => { const out = []; let last = 0; for (let i = 0; i < 300; i++) { const r = await call(m, { domain: [...dom, ["id", ">", last]], fields, limit: 1000, order: "id" }); out.push(...r); prog(`${label}: ${out.length}`); if (r.length < 1000) break; const nl = Math.max(...r.map(x => +x.id || 0)); if (nl <= last) break; last = nl; } return out; };
    const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
    const has = (f, k) => !f || f.has(k);
    const dFrom = (K.from || "2000-01-01") + " 00:00:00", dTo = (K.to || "2999-12-31") + " 23:59:59", diag = [];

    // 1) Zugänge im Zeitraum: von Lieferant, Inventur/Bestandskorrektur oder Fertigung ins Lager
    const mf = await fieldsOf("stock.move");
    const qf = mf?.has("quantity_done") ? "quantity_done" : mf?.has("quantity") ? "quantity" : "product_uom_qty";
    const mfields = ["id", "product_id", "date", qf, "product_uom_qty", "location_id", "reference", "origin", "picking_id", ...(has(mf, "purchase_line_id") ? ["purchase_line_id"] : [])].filter((x, i, a) => a.indexOf(x) === i);
    if (mf && !mf.has("purchase_line_id")) K.notes.push("Feld purchase_line_id an Lagerbewegungen fehlt: Bestellzeilen können nicht zugeordnet werden.");
    const moves = await all("stock.move", [["state", "=", "done"], ["date", ">=", dFrom], ["date", "<=", dTo], ["location_dest_id.usage", "=", "internal"], ["location_id.usage", "in", ["supplier", "inventory", "production"]]], mfields, "Zugänge");
    if (!moves.length) throw new Error("Keine Zugänge im Zeitraum gefunden.");
    const pids = [...new Set(moves.map(m => idOf(m.product_id)).filter(Boolean))];

    // 2) Artikel + Kategorien
    const pf = await fieldsOf("product.product");
    const pfields = ["id", "name", "default_code", "active", "categ_id", "standard_price", "qty_available", "quantity_svl", "value_svl", "detailed_type", "type", "cost_method"].filter(f => has(pf, f));
    const prods = []; for (const ch of chunks(pids, 200)) prods.push(...await call("product.product", { domain: [["id", "in", ch], ["active", "in", [true, false]]], fields: pfields, limit: 200 }));
    prog(`Artikel: ${prods.length}`);
    const cids = [...new Set(prods.map(p => idOf(p.categ_id)).filter(Boolean))]; let cats = [];
    try { for (const ch of chunks(cids, 200)) cats.push(...await call("product.category", { domain: [["id", "in", ch]], fields: ["id", "name", "complete_name", "property_cost_method", "property_valuation"], limit: 200 })); }
    catch (e) { K.notes.push("Kategorien (Kostenmethode) nicht lesbar: " + (e.message || e)); }
    // 3) Lagerorte der Zugänge (nur Name/Art)
    const lids = [...new Set(moves.map(m => idOf(m.location_id)))]; const locs = [];
    for (const ch of chunks(lids, 200)) locs.push(...await call("stock.location", { domain: [["id", "in", ch]], fields: ["id", "name", "complete_name", "usage"], limit: 200 }));
    // 4) Nachbestellregeln
    let ops = [];
    try { for (const ch of chunks(pids, 200)) ops.push(...await all("stock.warehouse.orderpoint", [["product_id", "in", ch]], ["id", "product_id"], "Nachbestellregeln")); }
    catch (e) { K.notes.push("Nachbestellregeln nicht lesbar: " + (e.message || e)); }
    // 5) Bewertungsposten ab Beginn des Zeitraums (für Bestand/Ø vor jedem Zugang)
    let svls = [], hasSvl = true;
    try { for (const ch of chunks(pids, 150)) svls.push(...await all("stock.valuation.layer", [["product_id", "in", ch], ["create_date", ">=", dFrom]], ["id", "product_id", "create_date", "quantity", "unit_cost", "value", "description", "stock_move_id"], "Bewertungsposten")); }
    catch (e) { hasSvl = false; K.notes.push("Bewertungsposten (stock.valuation.layer) nicht lesbar, Prüfung ohne Bestand/Ø vorher: " + (e.message || e)); }
    // 6) Bestellzeilen dieser Artikel (Preis, geliefert, offen)
    const pof = await fieldsOf("purchase.order.line"); let pols = [];
    try { for (const ch of chunks(pids, 150)) pols.push(...await all("purchase.order.line", [["product_id", "in", ch], ["state", "in", ["purchase", "done"]]], ["id", "product_id", "order_id", "price_unit", "price_subtotal", "product_qty", "qty_received", "date_order", "state", ...(has(pof, "discount") ? ["discount"] : [])], "Bestellzeilen")); }
    catch (e) { K.notes.push("Bestellzeilen nicht lesbar: " + (e.message || e)); }
    // 7) Lieferantenrechnungen zu den Bestellzeilen der Zugänge
    const plids = [...new Set(moves.map(m => idOf(m.purchase_line_id)).filter(Boolean))]; let bills = [];
    try { for (const ch of chunks(plids, 200)) bills.push(...await all("account.move.line", [["purchase_line_id", "in", ch], ["parent_state", "=", "posted"]], ["id", "purchase_line_id", "quantity", "price_subtotal"], "Rechnungszeilen")); }
    catch (e) { K.notes.push("Lieferantenrechnungen nicht lesbar (Grund „Rechnungspreis ≠ Bestellpreis“ wird nicht geprüft): " + (e.message || e)); }

    diag.push(`Zugänge ${moves.length}, Artikel ${prods.length}, Kategorien ${cats.length}, Regeln ${ops.length}, Bewertungsposten ${svls.length}, Bestellzeilen ${pols.length}, Rechnungszeilen ${bills.length}, Mengenfeld ${qf}`);
    K.rows = analyze({ prods, cats, moves, svls, pols, bills, locs, ops, qf, hasSvl });
    K.open.clear();
    K.prog = `Fertig: ${moves.length} Zugänge, ${K.rows.length} Artikel (${new Date().toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })})`;
    X.dlog("INFO", "Kosten-Check: " + diag.join("; "));
  } catch (e) { K.err = String(e.message || e); K.prog = ""; X.dlog("ERROR", "Kosten-Check: " + K.err); }
  K.busy = false; X.rerender();
}

async function exportXlsx(X, rows, cnt) {
  await X.loadXlsx(); const XL = window.XLSX, wb = XL.utils.book_new(), r2 = x => x == null || isNaN(x) ? "" : Math.round(x * 100) / 100, fd = d => d ? d.slice(0, 10).split("-").reverse().join(".") : "";
  const gr = p => ORDER.filter(k => p.reasons.has(k)).map(k => REASONS[k].t + (p.reasons.get(k) > 1 ? " ×" + p.reasons.get(k) : "")).join(", ");
  const s1 = XL.utils.aoa_to_sheet([["Artikel", "Artikelnr.", "Kategorie", "Kostenmethode", "Bewertung", "Artikeltyp", "Nachbestellregel", "Display", "Kosten jetzt", "Ø laut Bewertung", "Letzter EK", "Bestellung", "Datum letzter EK", "Abweichung %", "Lagernd", "Zugänge", "ohne Bestellzeile", "offen bestellt", "Letzter Zugang", "Hauptgrund", "Alle Gründe"],
    ...rows.map(p => [p.name, p.code, p.cat, p.method, p.valuation, p.type, p.rule ? "ja" : "", p.display ? "ja" : "", r2(p.std), r2(p.svlAvg), r2(p.lastEk), p.lastEkRef, fd(p.lastEkDate), p.dev != null ? Math.round(p.dev * 1000) / 10 : "", p.qty ?? "", p.nIn, p.nNoPo, p.openQty || "", fd(p.last), REASONS[p.main].t, gr(p)])]);
  s1["!cols"] = [{ wch: 60 }, { wch: 14 }, { wch: 28 }];
  const s2 = XL.utils.aoa_to_sheet([["Artikel", "Datum", "Beleg", "Herkunft", "Lagerort", "Menge", "Bestellung", "Bestellpreis", "Rechnungspreis", "Bestand vorher", "Ø vorher", "bewertet mit", "Kosten jetzt", "Gründe"],
    ...rows.flatMap(p => p.moves.map(m => [p.name, fd(m.date), m.ref, m.origin, m.src, m.qty, m.poRef, r2(m.po), r2(m.bill), m.qb != null ? r2(m.qb) : "", r2(m.avgB), r2(m.unit), r2(p.std), m.rs.map(k => REASONS[k].t).join(", ")]))]);
  s2["!cols"] = [{ wch: 60 }, { wch: 11 }, { wch: 22 }];
  const s3 = XL.utils.aoa_to_sheet([["Grund", "Artikel", "Zugänge", "Stück", "Bedeutung"], ...ORDER.filter(k => cnt[k]).map(k => [REASONS[k].t, cnt[k].p, cnt[k].m, cnt[k].q, REASONS[k].d])]);
  s3["!cols"] = [{ wch: 34 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 100 }];
  XL.utils.book_append_sheet(wb, s1, "Artikel"); XL.utils.book_append_sheet(wb, s2, "Zugänge"); XL.utils.book_append_sheet(wb, s3, "Gründe");
  XL.writeFile(wb, `Kosten-Check ${K.from}_${K.to || new Date().toISOString().slice(0, 10)}.xlsx`);
}

export const _test = { analyze, K };
