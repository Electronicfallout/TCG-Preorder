// Verkäufe je Set (Tommy, 30.11.): wie viel wurde von welchem Set verkauft, über welchen Kanal, geliefert vs. lagernd.
// Die Daten kommen im Browser direkt aus etron (über die Erweiterung). Nichts davon wird gespeichert oder ins Repo geschrieben.
// Es werden keine Kundendaten gelesen: nur Artikel, Mengen, Preise, Datum, Team/Webshop/Kasse der Aufträge.
// Erweiterbar: weitere Spiele unter SALES_GAMES eintragen (Erkennung + Set aus dem Namen).

// ---------- Spiele
const MTG_TYPES = /\b(play[- ]?boosters?|collector[- ]?boosters?|set[- ]?boosters?|draft[- ]?boosters?|jumpstart[- ]?boosters?|gift[- ]?bundle|bundle|commander[- ]?(?:decks?|precons?|collection)|commander|prerelease(?:[- ]?pack|[- ]?kit)?|starter[- ]?(?:kit|decks?)|beginner[- ]?box|scene[- ]?box|booster[- ]?(?:display|box|pack)|boosters?|display|collector|deck|precons?|kit|fat[- ]?pack|secret[- ]?lair|box|case|sleeve|vorab|mini)\b/ig;
export const SALES_GAMES = {
  mtg: {
    name: "Magic",
    // Artikel inkl. archivierter: „MTG“ im Namen oder Kategorie mit „Magic“
    productDomain: ["&", ["active", "in", [true, false]], "|", ["name", "ilike", "MTG"], ["categ_id.complete_name", "ilike", "Magic"]],
    setOf(name) {
      let n = cleanName(name).replace(/^\s*(MTG|Magic(:? the gathering)?)\s*[-–:|]?\s*/i, "");
      n = n.replace(/\s*[-–(]\s*(EN|DE|ENG|GER|DEU|EN\/DE|DE\/EN|JP|JPN|FR|IT|ES)\s*\)?\s*$/i, "").trim();
      const hits = [...n.matchAll(MTG_TYPES)];
      // erster Produkttyp, der nicht am Anfang steht (z. B. „Commander Masters Bundle“ → „Commander Masters“)
      const h = hits.find(m => m.index > 0) || null;
      if (!h) return { set: n || "(ohne Set)", type: "" };
      const set = n.slice(0, h.index).replace(/[\s\-–:|,]+$/, "").trim();
      return { set: set || "(ohne Set)", type: n.slice(h.index).replace(/^[\s\-–:|]+/, "").trim() };
    },
    // Produkttyp vereinheitlichen (Tommy, 02.12.): alle Collector Displays, alle Play Displays … zusammen
    typeOf(t, name) {
      const s = String(t || name || "").toLowerCase(), all = String(name || "").toLowerCase(), disp = /display|\bbox\b|\b(24|30|36)er\b/.test(s);
      if (/collector/.test(s)) return disp ? "Collector Booster Display" : "Collector Booster";
      if (/play[- ]?booster/.test(s)) return disp ? "Play Booster Display" : "Play Booster";
      if (/set[- ]?booster/.test(s)) return disp ? "Set Booster Display" : "Set Booster";
      if (/draft[- ]?booster/.test(s)) return disp ? "Draft Booster Display" : "Draft Booster";
      if (/jumpstart/.test(s) || (/jumpstart/.test(all) && /booster|display/.test(s))) return disp ? "Jumpstart Display" : "Jumpstart Booster";
      if (/gift[- ]?bundle/.test(s)) return "Gift Bundle";
      if (/bundle|fat[- ]?pack/.test(s)) return "Bundle";
      if (/commander/.test(s)) return "Commander Deck";
      if (/prerelease|vorab/.test(s)) return "Prerelease Pack";
      if (/secret[- ]?lair/.test(s)) return "Secret Lair";
      if (/starter|beginner|scene[- ]?box|precon|\bdecks?\b/.test(s)) return "Starter / Decks";
      if (/booster/.test(s)) return disp ? "Booster Display (sonstige)" : "Booster (sonstige)";
      if (/display/.test(s)) return "Display (sonstige)";
      return "Sonstiges";
    },
  },
};
const cleanName = s => String(s || "").replace(/^\s*\[[^\]]*\]\s*/, "").trim();

// ---------- Kanäle
const CH = ["Kassa", "Lokal", "Cardmarket", "Webshop", "Sonstige", "Nicht zählen"];
const CH_SHOW = CH.filter(c => c !== "Nicht zählen");
const chGuess = key => /cardmarket|mkm|magiccardmarket/i.test(key) ? "Cardmarket" : /^Kasse/i.test(key) ? "Kassa" : /webshop|website|online|shop/i.test(key) ? "Webshop" : "Lokal";

const V = { view: "", closedT: new Set(), game: "mtg", from: "", to: "", busy: false, prog: "", err: "", data: null, open: new Set(), sort: "amt", q: "", notes: [] };

export function renderVerkauf(app, X) {
  const { esc, store } = X;
  if (!V.from) { V.from = store("vb.vk.from") || "2020-01-01"; V.to = ""; V.view = store("vb.vk.view") || "set"; V.dispEq = store("vb.vk.deq") === "1"; V.margin = store("vb.vk.mg") === "1"; V.excl0 = store("vb.vk.ex0") !== "0"; V.lossBy = store("vb.vk.lby") || "art"; V.lossTag = store("vb.vk.ltag") || ""; }
  if (!X.etronOn()) {
    app.innerHTML = `<div class="panel"><h1>Verkäufe je Set</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`;
    X.extCheck().then(v => v && X.rerender()); return;
  }
  const map = chMap(X);
  const d = V.data;
  const dszNow = V.view === "type" && V.dispEq ? dSizes(X) : null;
  const agg = d ? aggregate(d, map, dszNow, V.ubf) : null;
  const pct = (a, b) => b ? Math.round(a * 100 / b) + " %" : "";
  const money = x => x == null ? "" : Number(x).toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const n0 = x => x == null ? "" : Number(x).toLocaleString("de-AT", { maximumFractionDigits: 2 });
  const q = V.q.trim().toLowerCase();
  let sets = agg ? [...agg.sets.values()] : [];
  if (q) sets = sets.filter(s => s.set.toLowerCase().includes(q) || [...s.prods.values()].some(p => p.name.toLowerCase().includes(q)));
  // Sortierung / Topliste (Tommy, 02.12.): in allen Reitern wählbar
  const sorters = { amt: (a, b) => b.amt - a.amt, qty: (a, b) => b.qty - a.qty, need: (a, b) => (b.qty + (b.conv || 0)) - (a.qty + (a.conv || 0)), d90: (a, b) => (b.d90 || 0) - (a.d90 || 0), name: (a, b) => a.set.localeCompare(b.set), first: (a, b) => (b.first || "").localeCompare(a.first || "") };
  const sortKey = V.view === "type" || V.view === "cmd" ? (V.tsort || "first") : (V.sort || "amt");
  const top = ["qty", "need", "amt", "d90"].includes(sortKey);
  const rank = i => top ? `<span class="muted" style="display:inline-block;min-width:26px">${i + 1}.</span>` : "";
  sets.sort(sorters[V.view === "type" || V.view === "cmd" ? "amt" : sortKey] || sorters.amt);
  const chCells = (o, cls = "") => CH_SHOW.filter(c => agg.used.has(c)).map(c => `<td class="n ${cls}">${o.ch[c] ? `${n0(o.ch[c])} <span class="muted">${pct(o.ch[c], o.qty)}</span>` : ""}</td>`).join("");
  const cvCells = o => V.excl0 ? `<td class="n">${o.conv ? n0(o.conv) + (V.margin && o.convCost ? ` <span class="muted">${money(o.convCost)}</span>` : "") : ""}</td><td class="n"><b>${n0(o.qty + o.conv)}</b></td>` : "";
  const ubBtn = set => `<button class="sm" data-vkub="${esc(set)}" title="Universes Beyond umschalten" style="padding:0 6px;font-size:11px">${isUb(X, set) ? "UB" : "Magic"}</button>`;
  const stockCells = o => agg.hasStock ? `<td class="n">${o.recv != null ? n0(o.recv) : ""}</td><td class="n">${o.stock != null ? n0(o.stock) : ""}</td><td class="n">${o.recv && o.stock != null ? pct(Math.max(0, o.stock), o.recv) : ""}</td>${V.margin ? `<td class="n">${o.sval != null ? money(o.sval) : ""}</td>` : ""}` : "";

  const mg = !!V.margin;
  const mHead = () => mg ? `<th class="n">Umsatz netto</th><th class="n">Wareneinsatz</th><th class="n">Gewinn</th><th class="n">Marge</th>` : "";
  const mCells = o => { if (!mg) return ""; const pr = o.netC - o.cost, warn = o.miss ? ` <span class="bad" title="${n0(o.miss)} Stück ohne Einkaufspreis, nicht im Gewinn enthalten">*</span>` : "";
    return `<td class="n">${money(o.net)}</td><td class="n">${o.netC || o.cost ? money(o.cost) : ""}</td><td class="n">${o.netC || o.cost ? money(pr) : ""}${warn}</td><td class="n">${o.netC ? pct(pr, o.netC) : ""}</td>`; };
  // Vergleich UB vs. reguläre Sets je Produkttyp: Gesamtbedarf (verkauft + umgewandelt) und Ø je Set, für die Bestellplanung
  function ubCompare() {
    const A = { ub: aggregate(d, map, dszNow, "ub"), mtg: aggregate(d, map, dszNow, "mtg") };
    const tys = [...new Set([...A.ub.types.keys(), ...A.mtg.types.keys()])].map(k => ({ k, n: ["ub", "mtg"].reduce((t, g) => t + ((A[g].types.get(k)?.qty || 0) + (A[g].types.get(k)?.conv || 0)), 0) })).sort((a, b) => b.n - a.n).map(x => x.k);
    const cell = (g, k) => { const t = A[g].types.get(k); if (!t) return `<td class="n"></td><td class="n"></td><td class="n"></td>`; const b = t.qty + (V.excl0 ? t.conv : 0), n = t.rows.size;
      return `<td class="n">${n}</td><td class="n">${n0(b)}</td><td class="n"><b>${n ? n0(Math.round(b / n * 10) / 10) : ""}</b></td>`; };
    return `<details class="panel" ${V.ubOpen === false ? "" : "open"} id="vk-ubc"><summary><b>Universes Beyond vs. reguläre Magic-Sets</b> <span class="muted">(je Produkttyp, ${V.excl0 ? "verkauft + umgewandelt" : "verkauft"}${dszNow ? ", Einzelbooster als Displays" : ""})</span></summary>
      <p class="muted" style="margin:0">„Ø je Set“ ist der durchschnittliche Gesamtbedarf pro Set im Zeitraum, als Richtwert für die Bestellung des nächsten Sets. Ob ein Set als UB zählt, wird am Namen erkannt; mit dem Knopf „UB“/„Magic“ in der Tabelle umstellen.</p>
      <div class="tablebox"><table><thead><tr><th rowspan="2">Produkttyp</th><th class="n" colspan="3">Universes Beyond</th><th class="n" colspan="3">Reguläre Magic-Sets</th></tr><tr><th class="n">Sets</th><th class="n">Bedarf</th><th class="n">Ø je Set</th><th class="n">Sets</th><th class="n">Bedarf</th><th class="n">Ø je Set</th></tr></thead><tbody>
      ${tys.map(k => `<tr><td>${esc(k)}</td>${cell("ub", k)}${cell("mtg", k)}</tr>`).join("")}</tbody></table></div></details>`;
  }
  // Commander Decks (Tommy, 02.12.): eigener Reiter, jedes Deck einzeln: was noch lagernd ist und was verkauft wurde
  function cmdRows() {
    const sold = new Map(); for (const st of agg.sets.values()) for (const pp of st.prods.values()) sold.set(pp.pid, pp);
    return [...d.prods.values()].filter(p => p.ptype === "Commander Deck" && (!V.ubf || (V.ubf === "ub") === !!p.ub)).map(p => ({ p, a: sold.get(p.pid) || null }))
      .filter(x => (x.a && (x.a.qty || x.a.conv)) || x.p.stock > 0 || x.p.recv > 0)
      .filter(x => !q || x.p.name.toLowerCase().includes(q) || x.p.set.toLowerCase().includes(q))
      .filter(x => V.cmdF === "stock" ? x.p.stock > 0 : V.cmdF === "sold" ? x.a && x.a.qty > 0 : V.cmdF === "out" ? !(x.p.stock > 0) : true)
      .sort((a, b) => { const A = a.a || { qty: 0, amt: 0, conv: 0 }, B = b.a || { qty: 0, amt: 0, conv: 0 };
        const k = sortKey === "qty" ? B.qty - A.qty : sortKey === "need" ? (B.qty + B.conv) - (A.qty + A.conv) : sortKey === "amt" ? B.amt - A.amt : sortKey === "stock" ? (b.p.stock || 0) - (a.p.stock || 0) : sortKey === "name" ? a.p.name.localeCompare(b.p.name) : (b.a?.first || "").localeCompare(a.a?.first || "");
        return k || a.p.set.localeCompare(b.p.set) || a.p.name.localeCompare(b.p.name); });
  }
  function cmdTable() {
    const rows = cmdRows(), all = [...d.prods.values()].filter(p => p.ptype === "Commander Deck");
    const tq = rows.reduce((t, x) => t + (x.a?.qty || 0), 0), ts = rows.reduce((t, x) => t + Math.max(0, x.p.stock || 0), 0), tv = rows.reduce((t, x) => t + (x.p.sval || 0), 0);
    return `<div class="row"><label>Anzeigen <select id="vk-cmdf">${[["", "alle"], ["stock", "nur lagernde"], ["sold", "nur verkaufte"], ["out", "ausverkauft / nicht mehr lagernd"]].map(([k, t]) => `<option value="${k}" ${(V.cmdF || "") === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <span class="muted">${rows.length} Decks · ${n0(tq)} verkauft · ${n0(ts)} lagernd${mg ? ` · Lagerwert ${money(tv)}` : ""}</span>${all.length ? "" : ` <span class="bad">Keine Artikel mit Produkttyp „Commander Deck“ gefunden.</span>`}</div>
    <p class="muted" style="margin:0">Alle Artikel mit Produkttyp „Commander Deck“, die im Zeitraum verkauft wurden, noch lagernd sind oder geliefert wurden, neueste zuerst. Fehlt ein Deck, in „nach Set“ beim Produkt den Typ auf „Commander Deck“ stellen.</p>
    <style>#vk-ct td.n{white-space:nowrap}</style><div class="tablebox scroll" style="max-height:75vh"><table id="vk-ct"><thead><tr><th>Deck</th><th>Set</th><th>Erster Verkauf</th><th class="n">Verkauft</th><th class="n">Ø VK</th><th class="n">Gesamt</th>${mg ? `<th class="n">Gewinn</th><th class="n">Marge</th>` : ""}${V.excl0 ? `<th class="n">Umgewandelt</th>` : ""}<th class="n">Geliefert</th><th class="n">Lagernd</th>${mg ? `<th class="n">Lagerwert (FIFO)</th>` : ""}</tr></thead><tbody>
    ${rows.map(({ p, a }, i) => { const o = a || { qty: 0, amt: 0, conv: 0, netC: 0, cost: 0 };
      return `<tr class="${p.stock > 0 ? "" : "dim"}"><td>${top || sortKey === "stock" ? `<span class="muted" style="display:inline-block;min-width:26px">${i + 1}.</span>` : ""}${esc(p.name)}${p.archived ? ` <span class="muted">(archiviert)</span>` : ""}</td><td>${esc(p.set)} ${ubBtn(p.set)}</td><td>${esc(fmtD(a?.first))}</td><td class="n">${o.qty ? n0(o.qty) : ""}</td><td class="n">${o.qty ? money(o.amt / o.qty) : ""}</td><td class="n">${o.amt ? money(o.amt) : ""}</td>${mg ? `<td class="n">${o.netC || o.cost ? money(o.netC - o.cost) : ""}</td><td class="n">${o.netC ? pct(o.netC - o.cost, o.netC) : ""}</td>` : ""}${V.excl0 ? `<td class="n">${o.conv ? n0(o.conv) : ""}</td>` : ""}<td class="n">${p.recv != null ? n0(p.recv) : ""}</td><td class="n"><b>${p.stock != null ? n0(p.stock) : ""}</b></td>${mg ? `<td class="n">${p.sval != null ? money(p.sval) : ""}</td>` : ""}</tr>`; }).join("")}
    </tbody></table></div>`;
  }
  // Verlustübersicht (Tommy, 06.12.)
  function lossTable() {
    const LD = lossLines(d, map, V.ubf), allTags = [...new Set([...d.prods.values()].flatMap(p => p.tags || []))].sort((a, b) => a.localeCompare(b));
    const by = V.lossBy || "art", minP = +V.lossMin || 0;
    const rows = LD.rows.filter(r => (!V.lossCh || r.c === V.lossCh) && (!V.lossTag || (V.lossTag === "-" ? !(r.p.tags || []).length : (r.p.tags || []).includes(V.lossTag))) && r.pct * 100 >= minP
      && (!q || r.p.name.toLowerCase().includes(q) || r.p.set.toLowerCase().includes(q)));
    const gs = lossGroup(rows, by), ls = V.lsort || "loss";
    gs.sort((a, b) => ls === "qty" ? b.qty - a.qty : ls === "pct" ? (b.cost ? b.loss / b.cost : 0) - (a.cost ? a.loss / a.cost : 0) : ls === "last" || (by === "month" && ls !== "loss") ? String(b.last).localeCompare(String(a.last)) : b.loss - a.loss);
    const T = { qty: 0, net: 0, cost: 0, loss: 0, ch: {}, prods: new Set() }; for (const r of rows) { T.qty += r.l.qty; T.net += r.l.net || 0; T.cost += r.l.fifo; T.loss += r.loss; T.ch[r.c] = (T.ch[r.c] || 0) + r.loss; T.prods.add(r.p.pid); }
    const chs = CH_SHOW.filter(c => T.ch[c]);
    const tagPills = p => (p?.tags || []).map(t => `<span class="pill" style="font-size:11px">${esc(t)}</span>`).join(" ");
    const sel = (id, cur, opts) => `<select id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${(cur || "") === k ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const pc = o => o.cost ? Math.round(o.loss / o.cost * 100) + " %" : "";
    const line = by === "line";
    return `<div class="row"><label>Gruppieren nach ${sel("vk-lby", by, LOSS_BY)}</label>
      <label>Kanal ${sel("vk-lch", V.lossCh, [["", "alle"], ...CH_SHOW.map(c => [c, c])])}</label>
      <label>Schlagwort ${sel("vk-ltag", V.lossTag, [["", "alle"], ...allTags.map(t => [t, t]), ["-", "(ohne Schlagwort)"]])}</label>
      <label title="Nur Verkäufe, die mindestens so viel Prozent unter dem Einstandspreis lagen">ab <input type="number" id="vk-lmin" min="0" max="100" value="${minP || ""}" placeholder="0" style="width:56px"> % unter EK</label>
      <label>Sortieren ${sel("vk-lsort", ls, [["loss", "Verlust (höchster zuerst)"], ["pct", "% unter EK"], ["qty", "Stück"], ["last", "Letzter Verkauf"]])}</label></div>
    <div class="tiles"><div class="tile"><b class="bad">${money(T.loss)}</b><span>Verlust gesamt (netto)</span></div><div class="tile"><b>${n0(T.qty)}</b><span>Stück unter EK verkauft</span></div><div class="tile"><b>${T.prods.size}</b><span>Artikel betroffen</span></div>
      <div class="tile"><b>${money(T.net)}</b><span>Umsatz netto dieser Verkäufe${LD.net ? ` (${pct(T.net, LD.net)} vom Umsatz)` : ""}</span></div><div class="tile"><b>${pc(T) || "–"}</b><span>im Schnitt unter EK</span></div>
      ${chs.map(c => `<div class="tile"><b>${money(T.ch[c])}</b><span>Verlust ${esc(c)}</span></div>`).join("")}</div>
    <p class="muted" style="margin:0">Jeder Verkauf im Zeitraum (oben „von/bis“), dessen Umsatz netto unter dem Wareneinsatz nach FIFO lag (älteste Zubuchung zuerst, Ware ohne Zubuchung mit dem Einstandspreis im Artikel). Umgewandelte 0-€-Verkäufe zählen nicht als Verlust${LD.conv ? ` (${n0(LD.conv)} Stk. ausgenommen)` : ""}.${LD.noEk ? ` <span class="bad">${n0(LD.noEk)} Stk. ohne Einkaufspreis konnten nicht geprüft werden.</span>` : ""}${allTags.length ? "" : " Schlagwörter: in etron keine an diesen Artikeln gefunden."}</p>
    ${rows.length ? `<style>#vk-lt td.n{white-space:nowrap}</style><div class="tablebox scroll" style="max-height:72vh"><table id="vk-lt"><thead><tr>${line ? `<th>Datum</th><th>Artikel</th><th>Kanal</th>` : `<th>${esc(LOSS_BY.find(x => x[0] === by)[1])}</th>${by === "art" ? `<th>Set</th>` : `<th class="n">Artikel</th>`}`}
      <th class="n">Stück</th><th class="n">Ø VK netto</th><th class="n">Ø EK (FIFO)</th><th class="n">Verlust je Stk.</th><th class="n">Verlust</th><th class="n">unter EK</th>${line ? "" : chs.map(c => `<th class="n">${esc(c)}</th>`).join("") + `<th>Letzter Verkauf</th>`}${by === "art" || line ? `<th class="n" title="Aktueller Lagerstand">Lagernd</th>` : ""}${by === "art" ? `<th class="n">Lagerwert (FIFO)</th>` : ""}${by === "art" || line ? `<th>Schlagwörter</th>` : ""}</tr></thead><tbody>
    ${gs.map((g, i) => { const nm = `<span class="muted" style="display:inline-block;min-width:30px">${i + 1}.</span>`;
      return `<tr>${line ? `<td>${esc(fmtD(g.r.l.date))}</td><td>${esc(g.p.name)}${g.p.archived ? ` <span class="muted">(archiviert)</span>` : ""}<div class="muted" style="font-size:12px">${esc(g.p.set)} · ${esc(g.p.ptype)}</div></td><td>${esc(g.r.c)}</td>`
        : `<td>${nm}${esc(g.label)}${g.p?.archived ? ` <span class="muted">(archiviert)</span>` : ""}${by === "art" ? `<div class="muted" style="font-size:12px">${esc(g.p.ptype)}</div>` : ""}</td>${by === "art" ? `<td>${esc(g.p.set)}</td>` : `<td class="n">${g.prods.size}</td>`}`}
        <td class="n">${n0(g.qty)}</td><td class="n">${money(g.net / g.qty)}</td><td class="n">${money(g.cost / g.qty)}</td><td class="n">${money((g.cost - g.net) / g.qty)}</td><td class="n"><b class="bad">${money(g.loss)}</b></td><td class="n">${pc(g)}</td>
        ${line ? "" : chs.map(c => `<td class="n">${g.ch[c] ? money(g.ch[c]) : ""}</td>`).join("") + `<td>${esc(fmtD(g.last))}</td>`}${by === "art" || line ? `<td class="n">${g.p.stock != null ? n0(g.p.stock) : ""}</td>` : ""}${by === "art" ? `<td class="n">${g.p.sval != null ? money(g.p.sval) : ""}</td>` : ""}${by === "art" || line ? `<td>${tagPills(g.p)}</td>` : ""}</tr>`; }).join("")}
    </tbody></table></div>` : `<p class="muted">Keine Verkäufe unter Einstandspreis${V.lossCh || V.lossTag || minP || q ? " mit diesen Filtern" : " im Zeitraum"}.</p>`}`;
  }
  function typeTable() {
    let ts = [...agg.types.values()].sort((a, b) => b.amt - a.amt);
    const rowsOf = t => [...t.rows.values()].filter(r => !q || r.set.toLowerCase().includes(q) || t.type.toLowerCase().includes(q)).sort(sorters[sortKey] || sorters.first);
    if (q) ts = ts.filter(t => rowsOf(t).length);
    const chs = CH_SHOW.filter(c => agg.used.has(c)), eq = !!agg.dsz;
    const sgl = o => eq ? `<td class="n">${o.singles ? `${n0(o.singles)} Booster <span class="muted">= ${n0(o.singleEq)}</span>` : ""}</td>` : "";
    return `<div class="row"><label class="row" style="gap:6px"><input type="checkbox" id="vk-deq" ${eq ? "checked" : ""}> Einzelbooster in Displays umrechnen und mitzählen</label>
      ${eq ? `<span class="muted">Booster je Display:</span> ${Object.entries(agg.dsz).map(([k, v]) => `<label class="muted">${esc(k.replace(/ Display.*$| Display$/, "").replace(" (sonstige)", " sonst."))} <input type="number" min="1" max="99" data-vkdsz="${esc(k)}" value="${v}" style="width:52px"></label>`).join(" ")}` : ""}</div>
    ${eq ? `<p class="muted" style="margin:0">Einzeln verkaufte Booster werden als Teil-Displays beim passenden Display gezählt (z. B. 18 Collector Booster = 1,5 Displays). „Stück“ ist dann die Zahl der Displays gesamt. Geliefert/Lagernd bleiben die echten Displays.</p>` : ""}
    ${ubCompare()}
    <style>#vk-tt td.n{white-space:nowrap}.vkbar{display:inline-block;height:8px;border-radius:4px;background:var(--accent);vertical-align:middle;margin-right:6px;opacity:.7}</style>
    <p class="muted" style="margin:0">Je Produkttyp alle Sets, neueste oben. „Erste 30/90 Tage“ zählt ab dem ersten Verkauf des Sets in diesem Typ, damit alte und neue Sets vergleichbar sind. Falsch erkannte Typen in der Ansicht „nach Set“ mit dem Typ-Knopf beim Produkt ändern.</p>
    <div class="tablebox scroll" style="max-height:75vh"><table id="vk-tt"><thead><tr><th>Produkttyp / Set</th><th>Erster Verkauf</th><th class="n">Stück</th><th class="n">Erste 30 Tage</th><th class="n">Erste 90 Tage</th><th class="n">Ø VK</th><th class="n">Gesamt</th>${eq ? `<th class="n">davon Einzelbooster</th>` : ""}${mHead()}
      ${chs.map(c => `<th class="n">${esc(c)}</th>`).join("")}${V.excl0 ? `<th class="n" title="0-€-Verkäufe (zu Einzelkarten umgewandelt), nicht im Verkauf enthalten">Umgewandelt</th><th class="n" title="Verkauft + umgewandelt: so viel ist insgesamt vom Lager weg (Basis für Bestellmengen)">Gesamtbedarf</th>` : ""}${agg.hasStock ? `<th class="n">Geliefert</th><th class="n">Lagernd</th><th class="n" title="Wie viel Prozent der Anlieferung noch auf Lager ist (Lagernd ÷ Geliefert)">Noch lagernd</th>${mg ? `<th class="n">Lagerwert (FIFO)</th>` : ""}` : ""}</tr></thead><tbody>
    ${ts.map(t => { const op = !V.closedT.has(t.type) || !!q; const rs = rowsOf(t); const mx = Math.max(1, ...rs.map(r => r.d90 || r.qty));
      return `<tr data-vktype="${esc(t.type)}" style="cursor:pointer;background:var(--surface2)"><td><b>${op ? "▾" : "▸"} ${esc(t.type)}</b> <span class="muted">${t.rows.size} Sets</span></td><td></td><td class="n"><b>${n0(t.qty)}</b></td><td></td><td></td><td class="n">${t.qty ? money(t.amt / t.qty) : ""}</td><td class="n"><b>${money(t.amt)}</b></td>${sgl(t)}${mCells(t)}${chCells(t)}${cvCells(t)}${stockCells(t)}</tr>`
        + (op ? rs.map((r, i) => `<tr><td style="padding-left:28px">${rank(i)}${esc(r.set)} ${ubBtn(r.set)}${r.prods.size > 1 ? ` <span class="muted">(${r.prods.size} Artikel)</span>` : ""}${eq && r.singles && !r.prods.size ? ` <span class="muted">(nur Einzelbooster)</span>` : ""}</td><td>${esc(fmtD(r.first))}</td><td class="n">${n0(r.qty)}</td><td class="n">${n0(r.d30)}</td><td class="n"><span class="vkbar" style="width:${Math.round(60 * r.d90 / mx)}px"></span>${n0(r.d90)}</td><td class="n">${r.qty ? money(r.amt / r.qty) : ""}</td><td class="n">${money(r.amt)}</td>${sgl(r)}${mCells(r)}${chCells(r)}${cvCells(r)}${stockCells(r)}</tr>`).join("") : ""); }).join("")}
    </tbody></table></div>`;
  }
  app.innerHTML = `<div><h1>Verkäufe je Set · ${esc(SALES_GAMES[V.game].name)}</h1><p class="sub">Liest Aufträge und Kassenverkäufe direkt aus etron (nur Artikel, Mengen, Preise, Datum, Kanal, keine Kundendaten). Beträge brutto inkl. Rabatt. Nichts davon wird gespeichert.</p></div>
  <div class="panel"><div class="row">
    <label>Spiel <select id="vk-game">${Object.entries(SALES_GAMES).map(([k, g]) => `<option value="${k}" ${k === V.game ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
    <label>von <input type="date" id="vk-from" value="${esc(V.from)}"></label>
    <label>bis <input type="date" id="vk-to" value="${esc(V.to)}"></label>
    <button class="pri" id="vk-go" ${V.busy ? "disabled" : ""}>${V.busy ? "Lese etron …" : d ? "Neu auswerten" : "Auswerten"}</button>
    <span class="muted" id="vk-prog">${esc(V.prog)}</span></div>
    ${V.err ? `<div class="note bad">${esc(V.err)}</div>` : ""}
    ${V.notes.length ? `<div class="note">${V.notes.map(esc).join("<br>")}</div>` : ""}
  </div>
  ${agg ? `
  <div class="tiles"><div class="tile"><b>${n0(agg.tot.qty)}</b><span>Stück verkauft</span></div><div class="tile"><b>${money(agg.tot.amt)}</b><span>Umsatz brutto</span></div><div class="tile"><b>${agg.sets.size}</b><span>Sets</span></div>${V.excl0 && agg.tot.conv ? `<div class="tile"><b>${n0(agg.tot.conv)}</b><span>umgewandelt (0 €)${V.margin && agg.tot.convCost ? `, EK ${money(agg.tot.convCost)}` : ""}</span></div>` : ""}${V.margin ? `<div class="tile"><b>${money(agg.tot.netC - agg.tot.cost)}</b><span>Gewinn (Marge ${pct(agg.tot.netC - agg.tot.cost, agg.tot.netC) || "–"})</span></div><div class="tile"><b>${money(agg.tot.sval || 0)}</b><span>Lagerwert (FIFO, EK netto)</span></div>` : ""}
    ${CH_SHOW.filter(c => agg.used.has(c)).map(c => `<div class="tile"><b>${pct(agg.tot.ch[c] || 0, agg.tot.qty) || "0 %"}</b><span>${esc(c)} (${n0(agg.tot.ch[c] || 0)} Stk., ${money(agg.tot.cha[c] || 0)})</span></div>`).join("")}</div>
  ${V.margin ? `<p class="muted" style="margin:0">Marge: Umsatz netto (ohne USt) minus Wareneinsatz. Wareneinsatz und Lagerwert nach FIFO: verkauft wird zuerst die älteste Zubuchung (Einkaufspreis netto inkl. Rabatt), auf Lager liegen die neuesten. Ware ohne Zubuchung in etron (Anfangsbestand, geöffnete Displays) zählt mit dem Einstandspreis im Artikel. <span class="bad">*</span> = Stück ohne Einkaufspreis, nicht im Gewinn enthalten.</p>` : ""}
  <div class="row"><span class="seg"><button class="sm ${!["type", "cmd", "loss"].includes(V.view) ? "pri" : ""}" data-vkview="set">nach Set</button> <button class="sm ${V.view === "type" ? "pri" : ""}" data-vkview="type">nach Produkttyp</button> <button class="sm ${V.view === "cmd" ? "pri" : ""}" data-vkview="cmd">Commander Decks</button> <button class="sm ${V.view === "loss" ? "pri" : ""}" data-vkview="loss">Verluste</button></span>
    <label class="row" style="gap:6px" title="Booster/Displays, die mit 0 € über die Kassa ausgebucht werden (Umwandlung in Einzelkarten), nicht als Verkauf zählen, sondern in der Spalte „Umgewandelt“"><input type="checkbox" id="vk-ex0" ${V.excl0 ? "checked" : ""}> 0-€-Verkäufe (Umwandlung) herausrechnen</label>
    <label class="row" style="gap:6px"><input type="checkbox" id="vk-mg" ${V.margin ? "checked" : ""}> Marge und Gewinn</label>
    <label>Sets <select id="vk-ubf"><option value="">alle</option><option value="ub" ${V.ubf === "ub" ? "selected" : ""}>nur Universes Beyond</option><option value="mtg" ${V.ubf === "mtg" ? "selected" : ""}>nur reguläre Magic-Sets</option></select></label>
    <input id="vk-q" placeholder="Set oder Produkt suchen" value="${esc(V.q)}" style="min-width:240px">
    ${V.view === "loss" ? "" : `<label>Sortieren <select id="vk-sort">${[["first", "Release (neueste zuerst)"], ["qty", "Topliste: verkaufte Stück"], ...(V.excl0 ? [["need", "Topliste: Gesamtbedarf"]] : []), ["amt", "Topliste: Umsatz"], ...(V.view === "type" ? [["d90", "Topliste: erste 90 Tage"]] : []), ...(V.view === "cmd" ? [["stock", "Lagernd (meiste zuerst)"]] : []), ["name", "Name"]].map(([k, t]) => `<option value="${k}" ${sortKey === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>`}
    ${V.view === "type" || V.view === "cmd" || V.view === "loss" ? "" : `<button id="vk-all" class="sm">${V.open.size ? "Alle zuklappen" : "Alle aufklappen"}</button>`}
    <button id="vk-xlsx">Excel herunterladen</button><button id="vk-csv">CSV herunterladen</button></div>
  ${V.view === "loss" ? lossTable() : V.view === "cmd" ? cmdTable() : V.view === "type" ? typeTable() : `<style>#vk-t td.n{white-space:nowrap}</style><div class="tablebox scroll" style="max-height:70vh"><table id="vk-t"><thead><tr><th>Set / Produkt</th><th>Erster Verkauf</th><th class="n">Stück</th><th class="n">Ø VK</th><th class="n">Gesamt</th>${mHead()}
    ${CH_SHOW.filter(c => agg.used.has(c)).map(c => `<th class="n">${esc(c)}</th>`).join("")}${V.excl0 ? `<th class="n" title="0-€-Verkäufe (zu Einzelkarten umgewandelt), nicht im Verkauf enthalten">Umgewandelt</th><th class="n" title="Verkauft + umgewandelt: so viel ist insgesamt vom Lager weg (Basis für Bestellmengen)">Gesamtbedarf</th>` : ""}${agg.hasStock ? `<th class="n">Geliefert</th><th class="n">Lagernd</th><th class="n" title="Wie viel Prozent der Anlieferung noch auf Lager ist (Lagernd ÷ Geliefert)">Noch lagernd</th>${V.margin ? `<th class="n">Lagerwert (FIFO)</th>` : ""}` : ""}</tr></thead><tbody>
    ${sets.map(s => { const op = V.open.has(s.set) || !!q; const ps = [...s.prods.values()].filter(p => !q || s.set.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).sort((a, b) => b.amt - a.amt);
      return `<tr data-vkset="${esc(s.set)}" style="cursor:pointer;background:var(--surface2)"><td>${rank(sets.indexOf(s))}<b>${op ? "▾" : "▸"} ${esc(s.set)}</b> ${ubBtn(s.set)} <span class="muted">${s.prods.size} Produkte</span></td><td>${esc(fmtD(s.first))}</td><td class="n"><b>${n0(s.qty)}</b></td><td class="n"></td><td class="n"><b>${money(s.amt)}</b></td>${mCells(s)}${chCells(s)}${cvCells(s)}${stockCells(s)}</tr>`
        + (op ? ps.map(p => `<tr><td style="padding-left:28px">${esc(p.name)}${p.archived ? ` <span class="muted">(archiviert)</span>` : ""} ${mg ? (() => { const x = V.data.prods.get(p.pid); return x?.ek != null ? `<span class="muted" title="Einkaufspreis netto je Stück (${x.ekSrc === "Zubuchung" ? "Ø aus den Zubuchungen" : "Einstandspreis im Artikel"})">EK ${money(x.ek)}</span> ` : `<span class="bad">kein EK</span> `; })() : ""}<button class="sm" data-vkfix="${p.pid}" title="Set-Zuordnung ändern">Set ✎</button> <button class="sm" data-vktfix="${p.pid}" title="Produkttyp ändern">${esc(V.data.prods.get(p.pid)?.ptype || "Typ")} ✎</button></td><td>${esc(fmtD(p.first))}</td><td class="n">${n0(p.qty)}</td><td class="n">${p.qty ? money(p.amt / p.qty) : ""}</td><td class="n">${money(p.amt)}</td>${mCells(p)}${chCells(p)}${cvCells(p)}${stockCells(p)}</tr>`).join("") : ""); }).join("")}
  </tbody></table></div>`}
  <details class="panel" ${agg.unmapped ? "open" : ""}><summary><b>Kanal-Zuordnung</b> <span class="muted">(${agg.keys.length} Quellen${agg.unmapped ? `, ${agg.unmapped} automatisch geraten` : ""})</span></summary>
    <p class="muted">So unterscheidet die App die Kanäle: Kassenverkäufe nach Kasse, Aufträge nach Webshop, Verkaufsteam, Quelle und Hinweisen auf Cardmarket (Herkunft/Stichwort). Wenn etwas falsch zugeordnet ist, hier umstellen. Das wird auf diesem PC gemerkt.</p>
    <div class="tablebox"><table><thead><tr><th>Quelle in etron</th><th class="n">Belege</th><th class="n">Stück</th><th>Kanal</th></tr></thead><tbody>
    ${agg.keys.map(k => `<tr><td>${esc(k.key)}</td><td class="n">${k.docs}</td><td class="n">${n0(k.qty)}</td><td><select data-vkch="${esc(k.key)}">${CH.map(c => `<option ${(map[k.key] || chGuess(k.key)) === c ? "selected" : ""}>${c}</option>`).join("")}</select>${map[k.key] ? "" : ` <span class="muted">geraten</span>`}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="row"><button class="sm" id="vk-diag">Diagnose kopieren (ohne Kundendaten)</button></div></details>` : ""}`;

  const $ = s => app.querySelector(s);
  $("#vk-game").onchange = e => { V.game = e.target.value; V.data = null; X.rerender(); };
  $("#vk-from").onchange = e => { V.from = e.target.value; store("vb.vk.from", V.from); };
  $("#vk-to").onchange = e => { V.to = e.target.value; };
  $("#vk-go").onclick = () => run(X);
  if (!agg) return;
  $("#vk-q").oninput = e => { V.q = e.target.value; X.rerender(); };
  const lh = (id, k, st) => { const el = $(id); if (el) el.onchange = e => { V[k] = e.target.value; if (st) store(st, V[k]); X.rerender(); }; };
  lh("#vk-lby", "lossBy", "vb.vk.lby"); lh("#vk-lch", "lossCh"); lh("#vk-ltag", "lossTag", "vb.vk.ltag"); lh("#vk-lmin", "lossMin"); lh("#vk-lsort", "lsort");
  const cf = $("#vk-cmdf"); if (cf) cf.onchange = e => { V.cmdF = e.target.value; X.rerender(); };
  $("#vk-ubf").onchange = e => { V.ubf = e.target.value; X.rerender(); };
  const ubc = $("#vk-ubc"); if (ubc) ubc.ontoggle = () => { V.ubOpen = ubc.open; };
  app.querySelectorAll("[data-vkub]").forEach(b => b.onclick = e => { e.stopPropagation(); const k = b.dataset.vkub, f = ubFix(X); const now = !isUb(X, k); if (now === UB_RE.test(k)) delete f[k]; else f[k] = now; store("vb.vk.ub", JSON.stringify(f)); applySets(X); X.rerender(); });
  $("#vk-ex0").onchange = e => { V.excl0 = e.target.checked; store("vb.vk.ex0", V.excl0 ? "1" : "0"); X.rerender(); };
  $("#vk-mg").onchange = e => { V.margin = e.target.checked; store("vb.vk.mg", V.margin ? "1" : "0"); X.rerender(); };
  const deq = $("#vk-deq"); if (deq) deq.onchange = () => { V.dispEq = deq.checked; store("vb.vk.deq", V.dispEq ? "1" : "0"); X.rerender(); };
  app.querySelectorAll("[data-vkdsz]").forEach(i => i.onchange = () => { let o = {}; try { o = JSON.parse(store("vb.vk.dsize") || "{}") || {}; } catch (e) {} const v = parseInt(i.value, 10); if (v > 0) o[i.dataset.vkdsz] = v; else delete o[i.dataset.vkdsz]; store("vb.vk.dsize", JSON.stringify(o)); X.rerender(); });
  app.querySelectorAll("[data-vkview]").forEach(b => b.onclick = () => { V.view = b.dataset.vkview; store("vb.vk.view", V.view); X.rerender(); });
  app.querySelectorAll("[data-vktype]").forEach(r => r.onclick = () => { const k = r.dataset.vktype; V.closedT.has(k) ? V.closedT.delete(k) : V.closedT.add(k); X.rerender(); });
  app.querySelectorAll("[data-vktfix]").forEach(b => b.onclick = e => { e.stopPropagation(); const p = V.data.prods.get(+b.dataset.vktfix); if (!p) return;
    const v = prompt(`Produkttyp für „${p.name}“ (leer = automatisch), z. B. Collector Booster Display, Play Booster Display, Bundle:`, typeFix(X)[p.name] ?? p.ptype); if (v == null) return;
    const f = typeFix(X); if (v.trim()) f[p.name] = v.trim(); else delete f[p.name]; store("vb.vk.typefix", JSON.stringify(f)); applySets(X); X.rerender(); });
  const so = $("#vk-sort"); if (so) so.onchange = e => { if (V.view === "type" || V.view === "cmd") V.tsort = e.target.value; else V.sort = e.target.value; X.rerender(); };
  const al = $("#vk-all"); if (al) al.onclick = () => { if (V.open.size) V.open.clear(); else agg.sets.forEach((s, k) => V.open.add(k)); X.rerender(); };
  app.querySelectorAll("[data-vkset]").forEach(r => r.onclick = () => { const k = r.dataset.vkset; V.open.has(k) ? V.open.delete(k) : V.open.add(k); X.rerender(); });
  app.querySelectorAll("[data-vkch]").forEach(s => s.onchange = () => { const m = chMap(X); m[s.dataset.vkch] = s.value; store("vb.vk.ch", JSON.stringify(m)); X.rerender(); });
  app.querySelectorAll("[data-vkfix]").forEach(b => b.onclick = e => { e.stopPropagation(); const p = V.data.prods.get(+b.dataset.vkfix); if (!p) return;
    const cur = setFix(X)[p.name] ?? p.set; const v = prompt(`Set für „${p.name}“ (leer = automatisch):`, cur); if (v == null) return;
    const f = setFix(X); if (v.trim()) f[p.name] = v.trim(); else delete f[p.name]; store("vb.vk.setfix", JSON.stringify(f)); applySets(X); X.rerender(); });
  isUbSet = set => isUb(X, set);
  cmdExport = () => cmdRows().map(({ p, a }) => [p.name, p.set, isUb(X, p.set) ? "ja" : "", fmtD(a?.first), a?.qty || 0, a?.qty ? Math.round(a.amt / a.qty * 100) / 100 : "", Math.round((a?.amt || 0) * 100) / 100, a ? Math.round((a.netC - a.cost) * 100) / 100 : "", a?.conv || 0, p.recv ?? "", p.stock ?? "", p.sval != null ? Math.round(p.sval * 100) / 100 : ""]);
  $("#vk-xlsx").onclick = () => exportXlsx(X, agg, sets).catch(e => X.toast("Excel: " + (e.message || e), 5000));
  $("#vk-csv").onclick = () => exportCsv(agg, sets);
  $("#vk-diag").onclick = async () => { const t = [`Verkäufe je Set, ${X.version}, ${V.from}–${V.to || "heute"}`, ...V.data.diag, "Quellen:", ...agg.keys.map(k => `${k.key} | ${k.docs} Belege | ${k.qty} Stk. | ${map[k.key] || chGuess(k.key) + " (geraten)"}`)].join("\n");
    try { await navigator.clipboard.writeText(t); X.toast("Diagnose kopiert. Bitte an Claude schicken."); } catch (e) { prompt("Kopieren:", t); } };
}

const fmtD = d => d ? d.slice(0, 10).split("-").reverse().join(".") : "";
function chMap(X) { try { return JSON.parse(X.store("vb.vk.ch") || "{}") || {}; } catch (e) { return {}; } }
function setFix(X) { try { return JSON.parse(X.store("vb.vk.setfix") || "{}") || {}; } catch (e) { return {}; } }
function typeFix(X) { try { return JSON.parse(X.store("vb.vk.typefix") || "{}") || {}; } catch (e) { return {}; } }
// Universes Beyond (Tommy, 02.12.): Erkennung am Set-Namen, je Set mit dem UB-Knopf umstellbar (vb.vk.ub)
const UB_RE = /marvel|spider[- ]?man|final fantasy|avatar|lord of the rings|middle[- ]earth|hobbit|doctor who|fallout|warhammer|assassin|jurassic|transformers|street fighter|stranger things|walking dead|star trek|ninja turtles|tmnt|spongebob|universes? beyond|godzilla|monty python|tomb raider|dungeons? ?& ?dragons|\bd&d\b|sonic|evangelion|naruto|dragon ball|attack on titan|\bdune\b|star wars|\bub\b/i;
function ubFix(X) { try { return JSON.parse(X.store("vb.vk.ub") || "{}") || {}; } catch (e) { return {}; } }
const isUb = (X, set) => { const f = ubFix(X); return set in f ? !!f[set] : UB_RE.test(set); };
function applySets(X) { const f = setFix(X), tf = typeFix(X), g = SALES_GAMES[V.game]; for (const p of V.data.prods.values()) { const a = g.setOf(p.name); p.set = f[p.name] || a.set; p.type = a.type; p.ub = isUb(X, p.set); p.ptype = tf[p.name] || (g.typeOf ? g.typeOf(a.type, p.name) : (a.type || "Sonstiges")); } }

// ---------- Daten aus etron lesen
async function run(X) {
  if (V.busy) return; V.busy = true; V.err = ""; V.notes = []; V.prog = "Anmelden …"; X.rerender();
  const prog = t => { V.prog = t; const el = document.getElementById("vk-prog"); if (el) el.textContent = t; };
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    const call = (m, params) => X.ewCall(c, "GET", "/search_read/" + m, params).then(X.ewList);
    const fieldsOf = async m => { try { const r = await X.ewCall(c, "POST", `/call/${m}/fields_get`, null, { ids: [], args: [], kwargs: { attributes: ["type"] } }); const v = r?.result ?? r; return v && typeof v === "object" ? new Set(Object.keys(v)) : null; } catch (e) { return null; } };
    // alle Datensätze holen, seitenweise nach id (offset ist in der API nicht verlässlich)
    const all = async (m, dom, fields, label) => { const out = []; let last = 0; for (let i = 0; i < 200; i++) { const r = await call(m, { domain: [...dom, ["id", ">", last]], fields, limit: 1000, order: "id" }); out.push(...r); prog(`${label}: ${out.length}`); if (r.length < 1000) break; const nl = Math.max(...r.map(x => +x.id || 0)); if (nl <= last) break; last = nl; } return out; };
    const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
    const idOf = v => Array.isArray(v) ? +v[0] : +v || 0, nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";
    const g = SALES_GAMES[V.game], diag = [];
    const dFrom = (V.from || "2000-01-01") + " 00:00:00", dTo = (V.to || "2999-12-31") + " 23:59:59";

    // 1) Artikel
    const pf = await fieldsOf("product.product");
    // Schlagwörter (z. B. „Overstock“, Tommy 06.12.): für den Filter in der Verlustübersicht
    const tagF = ["all_product_tag_ids", "product_tag_ids"].find(f => pf?.has(f)) || "";
    const pfields = ["id", "name", "default_code", "active", ...(pf?.has("qty_available") ? ["qty_available"] : []), ...(pf?.has("standard_price") ? ["standard_price"] : []), ...(tagF ? [tagF] : [])];
    const prodsRaw = await all("product.product", g.productDomain, pfields, "Artikel");
    const prods = new Map(prodsRaw.map(p => [+p.id, { pid: +p.id, name: cleanName(p.name), archived: p.active === false, std: +p.standard_price > 0 ? +p.standard_price : null, ek: null, stock: typeof p.qty_available === "number" ? p.qty_available : null, recv: null }]));
    diag.push(`Artikel: ${prods.size}, Lagerstand-Feld: ${pf?.has("qty_available") ? "ja" : "nein"}, Schlagwort-Feld: ${tagF || "keins"}`);
    if (tagF) try { const tids = [...new Set(prodsRaw.flatMap(p => Array.isArray(p[tagF]) ? p[tagF].map(idOf) : []))], tn = new Map();
      for (const ch of chunks(tids, 200)) for (const t of await call("product.tag", { domain: [["id", "in", ch]], fields: ["id", "name"], limit: 200 })) tn.set(+t.id, String(t.name || ""));
      for (const r of prodsRaw) prods.get(+r.id).tags = (Array.isArray(r[tagF]) ? r[tagF] : []).map(t => tn.get(idOf(t)) || nameOf(t)).filter(Boolean);
    } catch (e) { diag.push("Schlagwörter nicht lesbar: " + (e.message || e)); }
    if (!prods.size) throw new Error("Keine passenden Artikel in etron gefunden.");
    const pids = [...prods.keys()];
    const lines = []; // {pid, qty, amt, date, key, doc}

    // 2) Aufträge (sale.order.line)
    try {
      const sl = [];
      for (const ch of chunks(pids, 150)) sl.push(...await all("sale.order.line", [["product_id", "in", ch], ["state", "in", ["sale", "done"]]], ["id", "order_id", "product_id", "product_uom_qty", "price_total", "price_subtotal"], "Auftragszeilen"));
      const sof = await fieldsOf("sale.order"); const want = ["website_id", "team_id", "source_id", "medium_id", "origin", "tag_ids", "client_order_ref"].filter(f => !sof || sof.has(f));
      diag.push(`Auftragszeilen: ${sl.length}, Auftragsfelder: ${want.join(", ")}`);
      const oids = [...new Set(sl.map(l => idOf(l.order_id)))]; const orders = new Map();
      for (const ch of chunks(oids, 200)) for (const o of await call("sale.order", { domain: [["id", "in", ch]], fields: ["id", "date_order", ...want], limit: 200 })) orders.set(+o.id, o);
      prog(`Aufträge: ${orders.size}`);
      // Stichwörter (nur Namen der Stichwörter)
      const tagIds = [...new Set([...orders.values()].flatMap(o => Array.isArray(o.tag_ids) ? o.tag_ids.map(idOf) : []))]; const tags = new Map();
      if (tagIds.length) try { for (const t of await call("crm.tag", { domain: [["id", "in", tagIds]], fields: ["id", "name"], limit: 500 })) tags.set(+t.id, String(t.name)); } catch (e) {}
      const cmRe = /cardmarket|mkm/i;
      for (const l of sl) {
        const o = orders.get(idOf(l.order_id)); if (!o) continue; const date = String(o.date_order || ""), out = date < dFrom || date > dTo;
        const parts = [];
        if (o.website_id) parts.push("Webshop " + nameOf(o.website_id));
        if (o.team_id) parts.push("Team " + nameOf(o.team_id));
        if (o.source_id) parts.push("Quelle " + nameOf(o.source_id));
        if (o.medium_id) parts.push("Medium " + nameOf(o.medium_id));
        const tn = (o.tag_ids || []).map(t => tags.get(idOf(t)) || "").filter(Boolean);
        if (cmRe.test([o.origin, o.client_order_ref, ...tn].join(" "))) parts.push("Hinweis Cardmarket");
        lines.push({ pid: idOf(l.product_id), qty: +l.product_uom_qty || 0, amt: +l.price_total || 0, net: +l.price_subtotal || 0, date, key: "Auftrag · " + (parts.join(" · ") || "ohne Team"), doc: "s" + o.id, out });
      }
    } catch (e) { V.notes.push("Aufträge konnten nicht gelesen werden: " + (e.message || e)); }

    // 3) Kasse (pos.order.line)
    try {
      const plf = await fieldsOf("pos.order.line"); const settle = ["sale_order_origin_id", "sale_order_line_id"].filter(f => plf?.has(f));
      const pl = [];
      for (const ch of chunks(pids, 150)) pl.push(...await all("pos.order.line", [["product_id", "in", ch]], ["id", "order_id", "product_id", "qty", "price_subtotal_incl", "price_subtotal", ...settle], "Kassenzeilen"));
      const oids = [...new Set(pl.map(l => idOf(l.order_id)))]; const orders = new Map();
      for (const ch of chunks(oids, 200)) for (const o of await call("pos.order", { domain: [["id", "in", ch]], fields: ["id", "date_order", "config_id", "state"], limit: 200 })) orders.set(+o.id, o);
      let skipped = 0;
      for (const l of pl) {
        const o = orders.get(idOf(l.order_id)); if (!o || o.state === "cancel" || o.state === "draft") continue; const date = String(o.date_order || ""), out = date < dFrom || date > dTo;
        if (settle.some(f => l[f])) { if (!out) skipped++; continue; } // Abholung eines Auftrags an der Kasse: schon beim Auftrag gezählt
        lines.push({ pid: idOf(l.product_id), qty: +l.qty || 0, amt: +l.price_subtotal_incl || 0, net: +l.price_subtotal || 0, date, key: "Kasse " + (nameOf(o.config_id) || "?"), doc: "p" + o.id, out });
      }
      diag.push(`Kassenzeilen: ${pl.length}, davon Auftrags-Abholungen: ${skipped}`);
      if (skipped) V.notes.push(`${skipped} Kassenzeilen waren Abholungen von Aufträgen und sind nur beim Auftrag gezählt (nicht doppelt).`);
    } catch (e) { V.notes.push("Kassenverkäufe konnten nicht gelesen werden: " + (e.message || e)); }

    // 3b) Lagerausgänge an Kunden ohne Auftrag/Kassa (Tommy, 02.12.: z. B. Fil1/OUT/… 720 Play Booster mit 0,00 = Umwandlung in Einzelkarten)
    try {
      const mf = await fieldsOf("stock.move"), kf = await fieldsOf("stock.picking");
      if (!mf || !mf.has("sale_line_id")) throw new Error("Feld sale_line_id fehlt, Lagerausgänge werden nicht ausgewertet (sonst doppelt)");
      const qf = mf.has("quantity_done") ? "quantity_done" : mf.has("quantity") ? "quantity" : "product_uom_qty";
      const dom = [["state", "=", "done"], ["location_dest_id.usage", "=", "customer"], ["location_id.usage", "=", "internal"], ["sale_line_id", "=", false]];
      if (kf?.has("pos_order_id")) dom.push(["picking_id.pos_order_id", "=", false]);
      if (kf?.has("pos_session_id")) dom.push(["picking_id.pos_session_id", "=", false]);
      const ml = [];
      for (const ch of chunks(pids, 150)) ml.push(...await all("stock.move", [["product_id", "in", ch], ...dom], ["id", "product_id", qf, "date", "reference", "picking_id"], "Lagerausgänge"));
      let n = 0, q = 0;
      for (const m of ml) { const date = String(m.date || ""), out = date < dFrom || date > dTo, qty = +m[qf] || 0; if (!qty) continue;
        lines.push({ pid: idOf(m.product_id), qty, amt: 0, net: 0, date, key: "Lagerausgang ohne Auftrag/Kassa", doc: "m" + (idOf(m.picking_id) || m.id), out }); if (!out) { n++; q += qty; } }
      diag.push(`Lagerausgänge ohne Auftrag/Kassa: ${ml.length} (im Zeitraum ${n}, ${q} Stk.), Mengenfeld ${qf}`);
    } catch (e) { V.notes.push("Lagerausgänge ohne Auftrag/Kassa konnten nicht gelesen werden: " + (e.message || e)); }

    // 4) Geliefert vom Lieferanten (Einkauf, gleicher Zeitraum)
    let hasRecv = false;
    try {
      const rl = [];
      for (const ch of chunks(pids, 150)) rl.push(...await all("purchase.order.line", [["product_id", "in", ch], ["state", "in", ["purchase", "done"]]], ["id", "product_id", "qty_received", "product_qty", "price_subtotal", "date_order"], "Einkaufszeilen"));
      // Einkaufspreis (Tommy, 02.12.): Ø netto je Stück aus den Zubuchungen (gewichtet nach gelieferter Menge, Rabatt eingerechnet), sonst Einstandspreis aus dem Artikel
      const ekq = new Map();
      for (const l of rl) { const p = prods.get(idOf(l.product_id)); if (!p) continue; const rq = +l.qty_received || 0, dt = String(l.date_order || "");
        if (dt >= dFrom && dt <= dTo) p.recv = (p.recv || 0) + rq;
        const pq = +l.product_qty || 0; if (rq > 0 && pq > 0) { (p.layers = p.layers || []).push({ date: dt, qty: rq, cost: (+l.price_subtotal || 0) / pq }); const e = ekq.get(p.pid) || [0, 0]; e[0] += rq; e[1] += rq * (+l.price_subtotal || 0) / pq; ekq.set(p.pid, e); } }
      for (const [pid, e] of ekq) if (e[0] > 0) prods.get(pid).ek = e[1] / e[0];
      hasRecv = true; diag.push(`Einkaufszeilen: ${rl.length}`);
    } catch (e) { V.notes.push("Lieferungen (Einkauf) konnten nicht gelesen werden: " + (e.message || e)); }

    for (const p of prods.values()) { p.ekSrc = p.ek != null ? "Zubuchung" : p.std != null ? "Artikel" : ""; if (p.ek == null) p.ek = p.std; }
    fifo(prods, lines);
    V.data = { prods, lines, diag, hasRecv, hasStock: pf?.has("qty_available") || hasRecv };
    applySets(X);
    V.prog = `Fertig: ${lines.length} Verkaufszeilen, ${prods.size} Artikel (${new Date().toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })})`;
    X.dlog("INFO", `Verkäufe je Set: ${diag.join("; ")}`);
  } catch (e) { V.err = String(e.message || e); V.prog = ""; X.dlog("ERROR", "Verkäufe je Set: " + V.err); }
  V.busy = false; X.rerender();
}

// ---------- FIFO (Tommy, 02.12.): Wareneinsatz und Lagerwert nach Einkaufspreisen der Zubuchungen, älteste zuerst verkauft
// Anfangsbestand (Ware von vor etron onRetail oder aus geöffneten Displays) = Lager + verkauft − zugebucht, bewertet mit dem Einstandspreis des Artikels.
function fifo(prods, lines) {
  const byP = new Map(); for (const l of lines) { const a = byP.get(l.pid) || []; a.push(l); byP.set(l.pid, a); }
  for (const p of prods.values()) {
    const ls = (byP.get(p.pid) || []).sort((a, b) => a.date.localeCompare(b.date)), layers = (p.layers || []).sort((a, b) => a.date.localeCompare(b.date)).map(x => ({ ...x }));
    const sold = ls.reduce((t, l) => t + l.qty, 0), recv = layers.reduce((t, x) => t + x.qty, 0), fb = p.std ?? p.ek;
    const open = Math.max(0, (p.stock > 0 ? p.stock : 0) + sold - recv);
    const q = open > 0 ? [{ qty: open, cost: fb, open: true }, ...layers] : layers; let last = fb;
    for (const l of ls) {
      if (l.qty >= 0) { let rem = l.qty, c = 0, ok = true;
        while (rem > 1e-9 && q.length) { const x = q[0], u = Math.min(rem, x.qty); if (x.cost == null) ok = false; else c += u * x.cost; last = x.cost ?? last; x.qty -= u; rem -= u; if (x.qty <= 1e-9) q.shift(); }
        if (rem > 1e-9) { if (fb == null) ok = false; else c += rem * fb; }
        l.fifo = ok ? c : null; }
      else { l.fifo = last != null ? l.qty * last : null; q.unshift({ qty: -l.qty, cost: last }); } // Rückgabe: zurück ins Lager
    }
    // Lagerwert: der aktuelle Bestand besteht aus den neuesten Zubuchungen
    if (p.stock == null) { p.sval = null; continue; } let rem = Math.max(0, p.stock), v = 0, ok = true;
    for (let i = q.length - 1; i >= 0 && rem > 1e-9; i--) { const u = Math.min(rem, q[i].qty); if (q[i].cost == null) ok = false; else v += u * q[i].cost; rem -= u; }
    if (rem > 1e-9) { if (fb == null) ok = false; else v += rem * fb; }
    p.sval = ok ? v : null;
  }
}

// ---------- zusammenfassen
// Einzelbooster in Displays umrechnen (Tommy, 02.12.): Booster je Display, auf diesem PC änderbar
const SINGLE_TO_DISPLAY = { "Play Booster": "Play Booster Display", "Collector Booster": "Collector Booster Display", "Set Booster": "Set Booster Display", "Draft Booster": "Draft Booster Display", "Jumpstart Booster": "Jumpstart Display", "Booster (sonstige)": "Booster Display (sonstige)" };
const DSIZE_DEF = { "Play Booster Display": 36, "Collector Booster Display": 12, "Set Booster Display": 30, "Draft Booster Display": 36, "Jumpstart Display": 24, "Booster Display (sonstige)": 36 };
function dSizes(X) { let o = {}; try { o = JSON.parse(X.store("vb.vk.dsize") || "{}") || {}; } catch (e) {} const r = { ...DSIZE_DEF }; for (const k in o) if (+o[k] > 0) r[k] = +o[k]; return r; }
function aggregate(d, map, dsz, ubf) {
  const keep = p => !ubf || (ubf === "ub") === !!p.ub;
  const blank = () => ({ qty: 0, amt: 0, ch: {}, cha: {}, first: "", net: 0, netC: 0, cost: 0, miss: 0, conv: 0, convCost: 0 });
  // 0-€-Verkäufe = Booster/Displays, die zu Einzelkarten umgewandelt wurden (Tommy, 02.12.): getrennt zählen, nicht als Verkauf
  const isConv = l => V.excl0 && l.qty > 0 && Math.abs(l.amt) < 0.01;
  const addConv = (o, l) => { o.conv += l.qty; if (l.cost != null) o.convCost += l.cost; };
  const add = (o, l, c) => { o.qty += l.qty; o.amt += l.amt; o.net += l.net || 0; if (l.cost != null) { o.cost += l.cost; o.netC += l.net || 0; } else if (l.qty) o.miss += l.qty; o.ch[c] = (o.ch[c] || 0) + l.qty; o.cha[c] = (o.cha[c] || 0) + l.amt; if (l.date && (!o.first || l.date < o.first)) o.first = l.date; };
  const sets = new Map(), tot = blank(), used = new Set(), keys = new Map();
  const L = d.lines.filter(l => !l.out).map(l => ({ ...l, cost: l.fifo !== undefined ? l.fifo : null }));
  for (const l of L) {
    const k = keys.get(l.key) || { key: l.key, docs: new Set(), qty: 0 }; k.docs.add(l.doc); k.qty += l.qty; keys.set(l.key, k);
    const c = map[l.key] || chGuess(l.key); if (c === "Nicht zählen") continue;
    const p = d.prods.get(l.pid); if (!p || !keep(p)) continue; used.add(c);
    const s = sets.get(p.set) || { set: p.set, ...blank(), prods: new Map() }; sets.set(p.set, s);
    const pp = s.prods.get(p.pid) || { pid: p.pid, name: p.name, type: p.type, archived: p.archived, stock: p.stock, recv: p.recv, sval: p.sval, ...blank() }; s.prods.set(p.pid, pp);
    if (isConv(l)) { addConv(pp, l); addConv(s, l); addConv(tot, l); continue; }
    add(pp, l, c); add(s, l, c); add(tot, l, c);
  }
  // Geliefert / Lager auch für Sets summieren (Artikel ohne Verkauf, aber mit Lieferung, im Set mitzählen)
  for (const p of d.prods.values()) { const s = sets.get(p.set); if (!s || !keep(p)) continue;
    if (!s.prods.has(p.pid) && (p.recv || p.stock)) s.prods.set(p.pid, { pid: p.pid, name: p.name, type: p.type, archived: p.archived, stock: p.stock, recv: p.recv, sval: p.sval, ...blank() });
    if (p.recv != null) s.recv = (s.recv || 0) + p.recv; if (p.stock != null) s.stock = (s.stock || 0) + p.stock; if (p.sval != null) s.sval = (s.sval || 0) + p.sval; }
  for (const p of d.prods.values()) if (p.sval != null && keep(p)) tot.sval = (tot.sval || 0) + p.sval;
  // nach Produkttyp: je Typ eine Zeile pro Set; Verkauf in den ersten 30/90 Tagen ab erstem Verkauf (Sets fair vergleichen)
  const types = new Map();
  for (const l of L) { const c = map[l.key] || chGuess(l.key); if (c === "Nicht zählen") continue; const p = d.prods.get(l.pid); if (!p || !keep(p)) continue;
    const dt = dsz && SINGLE_TO_DISPLAY[p.ptype], sz = dt && dsz[dt];
    const tk = sz ? dt : p.ptype, ll = sz ? { ...l, qty: l.qty / sz } : l;
    const t = types.get(tk) || { type: tk, ...blank(), rows: new Map(), singles: 0, singleEq: 0 }; types.set(tk, t);
    const r = t.rows.get(p.set) || { set: p.set, ...blank(), prods: new Set(), d30: 0, d90: 0, lines: [], singles: 0, singleEq: 0 }; t.rows.set(p.set, r);
    if (!sz) r.prods.add(p.pid);
    if (isConv(l)) { addConv(r, ll); addConv(t, ll); continue; }
    if (sz) { r.singles += l.qty; r.singleEq += ll.qty; t.singles += l.qty; t.singleEq += ll.qty; }
    r.lines.push(ll); add(r, ll, c); add(t, ll, c); }
  const plus = (dt, n) => { const x = new Date(dt.slice(0, 10) + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  for (const t of types.values()) for (const r of t.rows.values()) { const a = plus(r.first, 30), b = plus(r.first, 90);
    for (const l of r.lines) { const dd = l.date.slice(0, 10); if (dd < a) r.d30 += l.qty; if (dd < b) r.d90 += l.qty; } delete r.lines;
    for (const pid of r.prods) { const p = d.prods.get(pid); if (p.recv != null) { r.recv = (r.recv || 0) + p.recv; t.recv = (t.recv || 0) + p.recv; } if (p.sval != null) { r.sval = (r.sval || 0) + p.sval; t.sval = (t.sval || 0) + p.sval; } if (p.stock != null) { r.stock = (r.stock || 0) + p.stock; t.stock = (t.stock || 0) + p.stock; } } }
  const kl = [...keys.values()].map(k => ({ key: k.key, docs: k.docs.size, qty: k.qty })).sort((a, b) => b.qty - a.qty);
  return { sets, types, tot, used, dsz, keys: kl, unmapped: kl.filter(k => !map[k.key]).length, hasStock: d.hasStock };
}

// ---------- Verluste (Tommy, 06.12.): was wurde unter dem Einstandspreis (FIFO) verkauft, für Abverkaufs-/Overstock-Entscheidungen
// Netto-VK gegen FIFO-Wareneinsatz der jeweiligen Verkaufszeile. 0-€-Verkäufe (Umwandlung in Einzelkarten) zählen NICHT als Verlust.
function lossLines(d, map, ubf) {
  const rows = []; let noEk = 0, conv = 0, net = 0, cost = 0, qty = 0;
  for (const l of d.lines) {
    if (l.out || !(l.qty > 0)) continue;
    const c = map[l.key] || chGuess(l.key); if (c === "Nicht zählen") continue;
    const p = d.prods.get(l.pid); if (!p || (ubf && (ubf === "ub") !== !!p.ub)) continue;
    if (Math.abs(l.amt) < 0.01) { conv += l.qty; continue; }
    if (l.fifo == null) { noEk += l.qty; continue; }
    net += l.net || 0; cost += l.fifo; qty += l.qty;
    const loss = l.fifo - (l.net || 0);
    if (loss > 0.005) rows.push({ p, l, c, loss, vk: (l.net || 0) / l.qty, ek: l.fifo / l.qty, pct: l.fifo ? loss / l.fifo : 0 });
  }
  return { rows, noEk, conv, net, cost, qty };
}
const LOSS_BY = [["art", "Artikel"], ["set", "Set"], ["type", "Produkttyp"], ["ch", "Kanal"], ["month", "Monat"], ["line", "Einzelne Verkäufe"]];
function lossGroup(rows, by) {
  const g = new Map();
  for (const r of rows) {
    const k = by === "art" ? r.p.pid : by === "set" ? r.p.set : by === "type" ? r.p.ptype : by === "ch" ? r.c : by === "month" ? r.l.date.slice(0, 7) : r;
    const o = g.get(k) || { key: k, label: by === "art" ? r.p.name : by === "set" ? r.p.set : by === "type" ? r.p.ptype : by === "ch" ? r.c : by === "month" ? r.l.date.slice(5, 7) + "/" + r.l.date.slice(0, 4) : r.p.name, p: by === "art" || by === "line" ? r.p : null, r: by === "line" ? r : null, qty: 0, net: 0, cost: 0, loss: 0, ch: {}, last: "", prods: new Set() };
    g.set(k, o); o.qty += r.l.qty; o.net += r.l.net || 0; o.cost += r.l.fifo; o.loss += r.loss; o.ch[r.c] = (o.ch[r.c] || 0) + r.loss; o.prods.add(r.p.pid);
    if (r.l.date > o.last) o.last = r.l.date;
  }
  return [...g.values()];
}

// ---------- Export
let isUbSet = set => UB_RE.test(set);
let cmdExport = () => [];
function tableRows(agg, sets) {
  const chs = CH_SHOW.filter(c => agg.used.has(c));
  const head = ["Set", "Produkt", "Produkttyp", "Erster Verkauf", "Stück", "Ø VK brutto", "Gesamt brutto", "Umsatz netto", "Wareneinsatz", "Gewinn", "Marge", "Stück ohne EK", "Umgewandelt (0 €) Stück", "Umgewandelt EK", "Gesamtbedarf", "Universes Beyond", ...chs.flatMap(c => [c + " Stück", c + " Umsatz"]), ...(agg.hasStock ? ["Geliefert", "Lagernd", "Noch lagernd %", "Lagerwert FIFO"] : [])];
  const r2 = x => Math.round(x * 100) / 100;
  const mx = o => [r2(o.net), r2(o.cost), r2(o.netC - o.cost), o.netC ? Math.round((o.netC - o.cost) / o.netC * 1000) / 10 + " %" : "", r2(o.miss)];
  const row = (s, p) => [s.set, p ? p.name : "(Summe Set)", p ? p.type : "", fmtD(p ? p.first : s.first), r2((p || s).qty), (p || s).qty ? r2((p || s).amt / (p || s).qty) : "", r2((p || s).amt), ...mx(p || s), r2((p || s).conv), r2((p || s).convCost), r2((p || s).qty + (p || s).conv), isUbSet(s.set) ? "ja" : "", ...chs.flatMap(c => [r2((p || s).ch[c] || 0), r2((p || s).cha[c] || 0)]), ...(agg.hasStock ? [(p || s).recv ?? "", (p || s).stock ?? "", (p || s).recv && (p || s).stock != null ? Math.round(Math.max(0, (p || s).stock) / (p || s).recv * 100) + " %" : "", (p || s).sval != null ? Math.round((p || s).sval * 100) / 100 : ""] : [])];
  const setRows = sets.map(s => row(s));
  const prodRows = sets.flatMap(s => [...s.prods.values()].sort((a, b) => b.amt - a.amt).map(p => row(s, p)));
  return { head, setRows, prodRows };
}
function fname(ext) { return `Verkaeufe ${SALES_GAMES[V.game].name} ${V.from || ""}_${V.to || new Date().toISOString().slice(0, 10)}.${ext}`; }
function dl(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
async function exportXlsx(X, agg, sets) {
  await X.loadXlsx(); const XL = window.XLSX; const { head, setRows, prodRows } = tableRows(agg, sets);
  const wb = XL.utils.book_new();
  const sh1 = XL.utils.aoa_to_sheet([head.filter((h, i) => i !== 1 && i !== 2), ...setRows.map(r => r.filter((x, i) => i !== 1 && i !== 2))]);
  const sh2 = XL.utils.aoa_to_sheet([head, ...prodRows]);
  const chs = CH_SHOW.filter(c => agg.used.has(c));
  const sh3 = XL.utils.aoa_to_sheet([["Kanal", "Stück", "Anteil Stück", "Umsatz brutto", "Anteil Umsatz"], ...chs.map(c => [c, agg.tot.ch[c] || 0, agg.tot.qty ? (agg.tot.ch[c] || 0) / agg.tot.qty : 0, Math.round((agg.tot.cha[c] || 0) * 100) / 100, agg.tot.amt ? (agg.tot.cha[c] || 0) / agg.tot.amt : 0])]);
  for (const r of [2, 3, 4, 5, 6].slice(0, chs.length)) for (const col of ["C", "E"]) { const cell = sh3[col + r]; if (cell) cell.z = "0%"; }
  sh1["!cols"] = [{ wch: 36 }]; sh2["!cols"] = [{ wch: 30 }, { wch: 60 }, { wch: 24 }];
  const r2 = x => Math.round(x * 100) / 100;
  const tRows = [...agg.types.values()].sort((a, b) => b.amt - a.amt).flatMap(t => [...t.rows.values()].sort((a, b) => (b.first || "").localeCompare(a.first || "")).map(r => [t.type, r.set, fmtD(r.first), r2(r.qty), r2(r.d30), r2(r.d90), r.qty ? r2(r.amt / r.qty) : "", r2(r.amt), r2(r.net), r2(r.cost), r2(r.netC - r.cost), r.netC ? Math.round((r.netC - r.cost) / r.netC * 1000) / 10 + " %" : "", r2(r.conv), r2(r.convCost), r2(r.qty + r.conv), isUbSet(r.set) ? "ja" : "", ...(agg.dsz ? [r.singles, r2(r.singleEq)] : []), ...chs.map(c => r2(r.ch[c] || 0)), ...(agg.hasStock ? [r.recv ?? "", r.stock ?? "", r.recv && r.stock != null ? Math.round(Math.max(0, r.stock) / r.recv * 100) + " %" : "", r.sval != null ? r2(r.sval) : ""] : [])]));
  const sh4 = XL.utils.aoa_to_sheet([["Produkttyp", "Set", "Erster Verkauf", "Stück", "Erste 30 Tage", "Erste 90 Tage", "Ø VK brutto", "Gesamt brutto", "Umsatz netto", "Wareneinsatz", "Gewinn", "Marge", "Umgewandelt (0 €)", "Umgewandelt EK", "Gesamtbedarf", "Universes Beyond", ...(agg.dsz ? ["davon Einzelbooster (Stück)", "davon Einzelbooster (Displays)"] : []), ...chs.map(c => c + " Stück"), ...(agg.hasStock ? ["Geliefert", "Lagernd", "Noch lagernd %", "Lagerwert FIFO"] : [])], ...tRows]);
  sh4["!cols"] = [{ wch: 28 }, { wch: 34 }];
  XL.utils.book_append_sheet(wb, sh1, "Sets"); XL.utils.book_append_sheet(wb, sh2, "Produkte"); XL.utils.book_append_sheet(wb, sh3, "Kanäle"); XL.utils.book_append_sheet(wb, sh4, "Produkttypen");
  const cr = cmdExport(); if (cr.length) { const sh5 = XL.utils.aoa_to_sheet([["Deck", "Set", "Universes Beyond", "Erster Verkauf", "Verkauft", "Ø VK brutto", "Gesamt brutto", "Gewinn", "Umgewandelt", "Geliefert", "Lagernd", "Lagerwert FIFO"], ...cr]); sh5["!cols"] = [{ wch: 60 }, { wch: 30 }]; XL.utils.book_append_sheet(wb, sh5, "Commander Decks"); }
  const LL = lossLines(V.data, chMap(X), V.ubf).rows.sort((a, b) => b.l.date.localeCompare(a.l.date));
  if (LL.length) { const sh6 = XL.utils.aoa_to_sheet([["Datum", "Artikel", "Set", "Produkttyp", "Kanal", "Schlagwörter", "Stück", "VK netto je Stk.", "EK FIFO je Stk.", "Verlust je Stk.", "Verlust gesamt", "% unter EK", "Lagernd jetzt"],
    ...LL.map(r => [fmtD(r.l.date), r.p.name, r.p.set, r.p.ptype, r.c, (r.p.tags || []).join(", "), r.l.qty, r2(r.vk), r2(r.ek), r2(r.ek - r.vk), r2(r.loss), Math.round(r.pct * 1000) / 10 + " %", r.p.stock ?? ""])]);
    sh6["!cols"] = [{ wch: 11 }, { wch: 60 }, { wch: 30 }, { wch: 24 }]; XL.utils.book_append_sheet(wb, sh6, "Verluste"); }
  XL.writeFile(wb, fname("xlsx"));
}
function exportCsv(agg, sets) {
  const { head, prodRows } = tableRows(agg, sets);
  const f = v => typeof v === "number" ? String(v).replace(".", ",") : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  dl(new Blob(["﻿" + [head, ...prodRows].map(r => r.map(f).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }), fname("csv"));
}

export const _test = { aggregate, SALES_GAMES, V, chGuess, lossLines, lossGroup, fifo };
