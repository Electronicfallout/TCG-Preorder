// Monatsabschluss (Tommy, 12.12./18.12.): Buchhaltungsvorbereitung für den Monatsordner.
// NUR LESEND: liest aus etron die Buchungszeilen (account.move.line) des Monats mit Steuer, dazu Steuern-Namen.
// Gelesen werden nur Beträge (Soll/Haben), Steuer, Artikel und Konto. KEINE Kunden-/Partnerfelder, kein Buchungstext.
// Nichts wird in etron geändert, nichts in der Dropbox gespeichert. Eingaben auf der Seite bleiben nur bis zum Neuladen.
// Aufbau der Excel = Tommys Vorlage „November 2026.xlsx“ (Tabelle1), gleiche Zellen und Formeln, schlicht ohne Formatierung.
// Zuordnung (Tommy, 12.12.):
//  - UST_022 20 % / UST_022 20 % (Sonstige Leistungen) / UST_029 10 %: Haben = Umsatz Netto, Soll = GS & Ret.
//  - UST_0: Postversand (Zeilen mit Artikel, z. B. „Post Versand“) → „Versandkosten Post“ (gehört zur Differenzbesteuerung);
//           Kassa-Sammelzeilen ohne Artikel (nicht Pfand) → eigene Zeile 18 „prüfen“, NICHT Post (Tommy 18.12.);
//           Pfand (Artikel „Pfand“ bzw. Konto 11000 „Pfand verkauft“) → eigene Zeile, nicht in der Differenzbesteuerung.
//  - Differenzbesteuerung 0 %: Haben = „Differenzbesteuert Etron“ (Einnahmen), Soll = Ankäufe von Privat (Ausgaben). Alle Artikel zählen.
//  - EU-OSS-Steuern („19.0% DE VAT“ …): nicht im Monatsabschluss (eigene Quartalsabgabe), nur zur Info.
//  - Zeilen ohne Steuer (Kassa-Buchungszeilen) zählen NICHT, sonst doppelt.
//  - Export 0 % (Drittland/Reverse Charge) und alle Cardmarket-Werte trägt Tommy von Hand ein.

const r2 = x => Math.round((+x || 0) * 100) / 100;
const idOf = v => Array.isArray(v) ? +v[0] : +v || 0, nameOf = v => Array.isArray(v) ? String(v[1] || "") : "";

export const GROUPS = {
  u20: "Umsatz 20%", u20s: "Umsatz 20% Sonstige Leistungen", u10: "Umsatz 10%",
  igl: "IGL 0% (innergemeinschaftliche Lieferung)",
  post: "Versandkosten Post (UST_0)", pfand: "Pfand (UST_0)", u0k: "UST_0 Kassa ohne Artikel (Konto ≠ Pfand)", diff: "Differenzbesteuerung 0%",
};

// Steuer einordnen (nach Name, wie in etron: „UST_022 Normalsteuersatz 20%“, „UST_0“, „Differenzbesteuerung 0%“, „19.0% DE VAT“)
export function taxClass(t) {
  const n = String(t?.name || "").trim(), a = +t?.amount;
  if (t?.type_tax_use && t.type_tax_use !== "sale") return { k: "other" }; // Einkaufssteuern nie als Umsatz
  if (/differenzbesteuer/i.test(n)) return { k: "diff" };
  if (/^UST_017(?![0-9])|(?<![A-Za-z])IGL(?![A-Za-z])/i.test(n)) return { k: "igl" }; // innergemeinschaftliche Lieferung (Tommy 01.01.2027)
  const oss = n.match(/^\s*\d+(?:[.,]\d+)?\s*%\s*([A-Z]{2})\s+VAT\b/);
  if (oss) return { k: "oss", land: oss[1] };
  if (/^UST_0(?![0-9])/i.test(n)) return { k: "u0" };
  if (/^UST_/i.test(n)) {
    if (a === 10 || /10\s*%/.test(n)) return { k: "u10" };
    if (a === 20 || /20\s*%/.test(n)) return { k: /sonstige/i.test(n) ? "u20s" : "u20" };
  }
  return { k: "other" };
}
// UST_0-Zeile: Pfand, Postversand (Artikel) oder Kassa-Sammelzeile ohne Artikel (Tommy 18.12.: die gehört NICHT zur Post)
export const isPfand = l => /pfand/i.test(nameOf(l.product_id)) || /^\s*11000\b|pfand/i.test(nameOf(l.account_id));
export const u0Kind = l => isPfand(l) ? "pfand" : idOf(l.product_id) ? "post" : "u0k";

// Auswertung ohne etron-Zugriff (testbar). lines = account.move.line wie von etron, taxes = account.tax.
// Rundungszeile (Kassenrundung) wird mit dem Umsatz verrechnet statt als Gegenbuchung im Soll (Tommy 01.01.2027)
export const isRound = l => Math.abs((+l.credit || 0) - (+l.debit || 0)) < 1 && (l.display_type === "rounding" || (!idOf(l.product_id) && /^\s*(set\s+)?(rundung|rounding)\s*$/i.test(String(l.name || ""))));
export function summarize(lines, taxes) {
  const T = new Map(taxes.map(t => [+t.id, t]));
  const G = {}, add = (k, l) => { const g = G[k] || (G[k] = { n: 0, soll: 0, haben: 0 }); g.n++; g.soll += +l.debit || 0; g.haben += +l.credit || 0; };
  const oss = {}, other = {}, det = {}, warn = [], igl = {};
  let draft = { n: 0, soll: 0, haben: 0 }, multi = 0; const rund = { n: 0, sum: 0, soll: 0, haben: 0 };
  for (const l0 of lines) {
    let l = l0;
    if (isRound(l0) && (!l0.parent_state || l0.parent_state === "posted") && (l0.tax_ids || []).some(id => { const k = taxClass(T.get(+id) || { id, name: "" }).k; return k !== "oss" && k !== "other"; })) { const d = +l0.debit || 0, c = +l0.credit || 0; rund.n++; rund.sum += c - d; rund.soll += d; rund.haben += c; l = { ...l0, debit: 0, credit: c - d }; }
    if (l.parent_state && l.parent_state !== "posted") { if (l.parent_state === "draft") { draft.n++; draft.soll += +l.debit || 0; draft.haben += +l.credit || 0; } continue; }
    const ids = (l.tax_ids || []).map(Number).filter(Boolean); if (!ids.length) continue;
    if (ids.length > 1) multi++;
    // wie die Gruppierung in etron: eine Zeile mit zwei Steuern steht in beiden Gruppen
    for (const id of ids) {
      const t = T.get(id) || { id, name: "Steuer " + id }, c = taxClass(t);
      if (c.k === "oss") { const o = oss[c.land] || (oss[c.land] = { n: 0, soll: 0, haben: 0, name: t.name }); o.n++; o.soll += +l.debit || 0; o.haben += +l.credit || 0; continue; }
      if (c.k === "other") { const o = other[t.name] || (other[t.name] = { n: 0, soll: 0, haben: 0 }); o.n++; o.soll += +l.debit || 0; o.haben += +l.credit || 0; continue; }
      const k = c.k === "u0" ? u0Kind(l) : c.k;
      add(k, l);
      if (k === "igl") { const mid = idOf(l.move_id), e = igl[mid] || (igl[mid] = { id: mid, name: nameOf(l.move_id), n: 0, soll: 0, haben: 0, konten: new Set() }); e.n++; e.soll += +l.debit || 0; e.haben += +l.credit || 0; e.konten.add(nameOf(l.account_id)); }
      if (k === "post" || k === "pfand" || k === "u0k" || k === "diff") { const lab = (nameOf(l.product_id) || "(ohne Artikel)") + " · " + (nameOf(l.account_id) || "?"); const d = (det[k] || (det[k] = {}))[lab] || (det[k][lab] = { n: 0, soll: 0, haben: 0 }); d.n++; d.soll += +l.debit || 0; d.haben += +l.credit || 0; }
    }
  }
  const rd = o => { for (const v of Object.values(o)) { v.soll = r2(v.soll); v.haben = r2(v.haben); } return o; };
  rd(G); rd(oss); rd(other); rd(igl); for (const v of Object.values(det)) rd(v); draft = rd({ x: draft }).x;
  for (const k of Object.keys(GROUPS)) G[k] = G[k] || { n: 0, soll: 0, haben: 0 };
  if (multi) warn.push(`${multi} Buchungszeilen haben mehr als eine Steuer und zählen (wie in etron) in jeder ihrer Steuergruppen.`);
  if (Object.keys(other).length) warn.push(`Unbekannte Steuern, NICHT in der Excel: ${Object.entries(other).map(([n, v]) => `${n} (${v.n} Zeilen, Haben ${v.haben.toFixed(2)}, Soll ${v.soll.toFixed(2)})`).join("; ")}.`);
  if (draft.n) warn.push(`${draft.n} Buchungszeilen mit Steuer sind noch nicht gebucht (Entwurf, Haben ${draft.haben.toFixed(2)}, Soll ${draft.soll.toFixed(2)}) und zählen NICHT.`);
  const iglList = Object.values(igl).map(e => ({ ...e, netto: r2(e.haben - e.soll), konten: [...e.konten] })).sort((a, b) => a.name.localeCompare(b.name));
  const iglHint = iglList.some(e => e.konten.some(k => /\b(10|20)\s*%/.test(k))) ? "Für die Buchhalterin: Die IGL-Rechnungen liegen auf einem Erlöskonto mit 10 %/20 % (z. B. 4100). Die Steuer stimmt, nur das Erlöskonto bitte prüfen lassen. Kein Fehler, die Excel ist richtig." : "";
  rund.sum = r2(rund.sum); rund.soll = r2(rund.soll); rund.haben = r2(rund.haben);
  return { G, oss, other, det, draft, warn, igl: iglList, iglHint, rund };
}

// Eingabe „1.234,56“ / „1234.56“ / „-12,5“ → Zahl, leer → null
export function num(s) {
  let t = String(s ?? "").replace(/[€\s]/g, "").replace(/\u2212/g, "-"); if (!t) return null;
  if (/,/.test(t)) t = t.replace(/\./g, "").replace(",", "."); else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const v = Number(t); return isFinite(v) ? v : null;
}

export const MKM_ROWS = ["Abgelehnte Rückerstattungen für Bestellungen", "Erstattungen für stornierte Bestellungen", "Cardmarket-Erstattungen", "Erstatung Treuhandgebühren", "Rückerstattung aus Bestellungen", "Provisionserstattungen", "Nachzahlungen aus Bestellungen"];
export const AUS_FIX = ["Einkauf MKM", "Stornierungen", "Rückerstattungen für Bestellungen"];
// Cardmarket-Monatsübersicht (transactions.xls): Bezeichnung → Feld. Verkäufe/Provisionen/Treuhandgebühren/Auszahlungen werden bewusst NICHT übernommen
// (Verkäufe laufen über etron, Gebühren verbucht die Buchhaltung separat, Tommy 18.12.2026).
const CM_MAP = [["abgelehnterückerstattungen", "mkm", 0], ["erstattungenfürstornierte", "mkm", 1], ["cardmarketerstattung", "mkm", 2], ["erstattungtreuhand", "mkm", 3], ["erstatungtreuhand", "mkm", 3], ["rückerstattungausbestellungen", "mkm", 4], ["provisionserstattung", "mkm", 5], ["nachzahlung", "mkm", 6], ["einkäufe", "aus", 0], ["einkauf", "aus", 0], ["stornierungen", "aus", 1], ["rückerstattungenfürbestellungen", "aus", 2]];
const CM_SKIP = ["verkäufe", "verkauf", "provisionen", "provision", "treuhandgebühren", "treuhandgebühr", "auszahlung"];
const cmKey = t => String(t || "").toLowerCase().replace(/[^a-zäöüß]/g, "");
export function parseCm(rows) {
  const out = { mkm: [], aus: [], rows: [], date: "" };
  for (const r of rows || []) {
    const lab = String(r?.[0] ?? "").trim(); if (!lab) continue;
    const raw = r.slice(1).find(x => x !== "" && x != null), val = typeof raw === "number" ? raw : num(String(raw).replace(/eur/i, ""));
    if (raw == null || !/[a-zäöü]{3}/i.test(lab)) { if (!out.date) out.date = [lab, ...r.slice(1)].filter(x => x !== "" && x != null).map(x => /^\d{5}(\.\d+)?$/.test(String(x)) && +x > 30000 && +x < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(+x) * 864e5).toISOString().slice(0, 10).split("-").reverse().join(".") : x).join(" – "); continue; }
    if (val == null && (!/\d/.test(String(raw)) || /\d{1,2}\.\d{1,2}\.\d{2,4}/.test(String(raw)))) { if (!out.date && /\d/.test(String(raw))) out.date = String(raw); continue; }
    if (val == null) { out.rows.push({ lab, val: null, to: "", skip: false, bad: String(raw) }); continue; }
    const k = cmKey(lab), hit = CM_MAP.find(([p]) => k.startsWith(p)), skip = !hit && CM_SKIP.some(p => k.startsWith(p));
    const e = { lab, val, to: hit ? (hit[1] === "mkm" ? MKM_ROWS[hit[2]] : AUS_FIX[hit[2]]) : "", skip };
    if (hit) { const a = out[hit[1]], cur = num(a[hit[2]]) || 0; a[hit[2]] = String(Math.round((cur + Math.abs(val)) * 100) / 100).replace(".", ","); }
    out.rows.push(e);
  }
  return out;
}
export const N_ANK = 13, N_MKB = 14; // freie Zeilen: Ausgaben A24:A36, „Mit Cardmarket bezahlt“ C23:C36

// Tabelle1 als Zellen {Adresse: {v} | {f}} im Aufbau der Vorlage. s = summarize(), m = Handeingaben.
export function sheetCells(s, m) {
  const C = {}, v = (a, x) => { if (x != null && x !== "") C[a] = { v: typeof x === "number" ? r2(x) : x }; }, f = (a, x) => { C[a] = { f: x }; };
  const G = s ? s.G : null, val = k => G ? G[k] : { soll: null, haben: null };
  v("A1", "Umsatz Gesamt NETTO"); v("B1", "GS & Ret"); v("C1", "Umsatz Netto"); v("D1", "Gesamt Netto");
  v("A2", "Export 0%"); v("B2", num(m.expGs)); v("C2", num(m.exp)); f("D2", "C2-B2");
  [["A3", "Umsatz 20%", "u20", 3], ["A4", "Umsatz 20% Sonstige Leistungen", "u20s", 4], ["A5", "Umsatz 10%", "u10", 5]].forEach(([a, t, k, r]) => { v(a, t); v("B" + r, val(k).soll); v("C" + r, val(k).haben); f("D" + r, `C${r}-B${r}`); });
  v("A6", "Differenzbesteuerung"); f("C6", "D37"); f("D6", "C6-B6");
  f("D7", "SUM(D2:D6,D8)");
  v("A8", "IGL 0% (innergemeinschaftliche Lieferung)"); v("B8", val("igl").soll); v("C8", val("igl").haben); f("D8", "C8-B8");
  v("A42", "Pfand (eigene Zeile, nicht in Summe)"); v("B42", val("pfand").soll); v("C42", val("pfand").haben); f("D42", "C42-B42");
  v("A9", "Umsatz MKM ");
  MKM_ROWS.forEach((t, i) => { v("A" + (10 + i), t); v("B" + (10 + i), num(m.mkm?.[i])); });
  v("A17", "Gesamt"); f("B17", "SUM(B10:B16)");
  if (G && (val("u0k").soll || val("u0k").haben)) { v("A18", "UST_0 Kassa ohne Artikel (prüfen, nicht in Summe)"); v("B18", val("u0k").soll); v("C18", val("u0k").haben); f("D18", "C18-B18"); }
  v("A19", "Bezeichnung"); v("B19", "Ausgaben"); v("C19", "Bezeichnung"); v("D19", "Einnahmen"); v("E19", "Mit Cardmarket bezahlt");
  AUS_FIX.forEach((t, i) => { v("A" + (20 + i), t); v("B" + (20 + i), num(m.aus?.[i])); });
  v("A23", "Differenzbesteuert Etron"); v("B23", val("diff").soll);
  (m.ank || []).slice(0, N_ANK).forEach((x, i) => { const b = num(x?.b); if (!String(x?.t || "").trim() && b == null) return; v("A" + (24 + i), String(x.t || "").trim()); v("B" + (24 + i), b); });
  v("C20", "Differenzbesteuert Etron"); v("D20", val("diff").haben); v("E20", "Einkauf "); v("F20", "Verkauf");
  v("C21", "Versandkosten Post"); if (G) v("D21", r2(val("post").haben - val("post").soll));
  v("C22", "Differenzbesteuert MKM "); f("D22", "B17");
  (m.mkb || []).slice(0, N_MKB).forEach((x, i) => { const r = 23 + i, e = num(x?.e), vk = num(x?.v); if (!String(x?.t || "").trim() && e == null && vk == null) return; v("C" + r, String(x.t || "").trim()); v("E" + r, e); v("F" + r, vk); f("D" + r, `F${r}-E${r}`); });
  f("B37", "SUM(B20:B36)"); f("D37", "SUM(D20:D22)");
  v("C38", "Brutto Gewinn"); f("D38", "D37-B37");
  v("C39", "Netto Gewinn"); f("D39", "D38/1.2");
  v("C40", "20% Mwst"); f("D40", "D38-D39");
  return C;
}

// Formeln der Vorlage für die Vorschau nachrechnen (Excel rechnet beim Öffnen selbst)
export function preview(C) {
  const n = a => { const c = C[a]; return c && typeof c.v === "number" ? c.v : 0; };
  const sum = (col, a, b) => { let t = 0; for (let r = a; r <= b; r++) t += C[col + r]?.f ? dv(col + r) : n(col + r); return t; };
  const memo = {}; function dv(a) { if (a in memo) return memo[a]; const c = C[a]; if (!c?.f) return memo[a] = n(a); const f = c.f;
    let m; if ((m = f.match(/^([A-Z])(\d+)-([A-Z])(\d+)$/))) return memo[a] = dv(m[1] + m[2]) - dv(m[3] + m[4]);
    if ((m = f.match(/^SUM\(([A-Z])(\d+):[A-Z](\d+)\)$/))) return memo[a] = sum(m[1], +m[2], +m[3]);
    if ((m = f.match(/^SUM\((.+)\)$/))) return memo[a] = m[1].split(",").reduce((t, part) => { const q = part.trim().match(/^([A-Z])(\d+)(?::[A-Z](\d+))?$/); return t + (q ? (q[3] ? sum(q[1], +q[2], +q[3]) : dv(q[1] + q[2])) : 0); }, 0);
    if ((m = f.match(/^([A-Z])(\d+)\/1\.2$/))) return memo[a] = dv(m[1] + m[2]) / 1.2;
    if ((m = f.match(/^([A-Z])(\d+)$/))) return memo[a] = dv(m[1] + m[2]);
    return memo[a] = 0; }
  const out = {}; for (const a of Object.keys(C)) if (C[a].f) out[a] = r2(dv(a)); return out;
}

const M = { cm: null, gen: 0, unlocked: false, pinBusy: false, posArt: null, posErr: "", month: "", busy: false, prog: "", err: "", res: null, at: "", m: null };
const MONTHS = ["Jänner", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const monthName = ym => { const [y, mo] = ym.split("-").map(Number); return `${MONTHS[mo - 1]} ${y}`; };
const lastDay = ym => { const [y, mo] = ym.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

const freshInputs = () => ({ exp: "", expGs: "", mkm: [], aus: [], ank: Array.from({ length: 4 }, () => ({ t: "", b: "" })), mkb: Array.from({ length: 2 }, () => ({ t: "", e: "", v: "" })) });
// Tommy 18.12.: nur Tommy, PIN bei jedem Öffnen. Beim Verlassen der Seite alles vergessen und wieder sperren.
export function lockMonat() { M.gen++; M.unlocked = false; M.busy = false; M.res = null; M.posArt = null; M.posErr = ""; M.err = ""; M.prog = ""; M.m = freshInputs(); M.cm = null; M.cmSet = []; }

export function renderMonat(app, X) {
  const { esc } = X;
  if (!M.m) M.m = freshInputs();
  if (!X.isBoss()) { lockMonat(); app.innerHTML = `<div class="panel"><h1>Monatsabschluss</h1><p class="bad">Nur für Tommy (mit PIN angemeldet).</p></div>`; return; }
  if (!M.unlocked) {
    app.innerHTML = `<div class="panel" style="max-width:420px"><h1>Monatsabschluss</h1><p class="muted">Bitte PIN nochmals eingeben.</p><form id="mm-pf" class="row"><input type="password" id="mm-pin" inputmode="numeric" autocomplete="off" placeholder="PIN" style="width:140px"><button class="pri" ${M.pinBusy ? "disabled" : ""}>Öffnen</button></form><p class="bad" id="mm-perr" hidden>PIN falsch.</p></div>`;
    const pin = document.getElementById("mm-pin"); pin.focus();
    document.getElementById("mm-pf").onsubmit = async e => { e.preventDefault(); if (M.pinBusy) return; M.pinBusy = true; const g0 = M.gen;
      const ok = await X.checkPin(String(pin.value || "").trim()).catch(() => false); M.pinBusy = false;
      if (!X.isPage() || g0 !== M.gen) return; if (ok && X.isBoss()) { M.unlocked = true; X.rerender(); } else { pin.value = ""; pin.focus(); const pe = document.getElementById("mm-perr"); if (pe) pe.hidden = false; } };
    return;
  }
  if (!M.month) { const d = new Date(), y = d.getMonth() ? d.getFullYear() : d.getFullYear() - 1, mo = d.getMonth() || 12; M.month = `${y}-${String(mo).padStart(2, "0")}`; }
  if (!X.etronOn()) {
    app.innerHTML = `<div class="panel"><h1>Monatsabschluss</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`;
    X.extCheck().then(v => v && X.rerender()); return;
  }
  const money = x => x == null || isNaN(x) ? "" : Number(x).toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const s = M.res; let C = sheetCells(s, M.m), P = preview(C); const cv = a => C[a]?.f ? P[a] : C[a]?.v;
  const inp = (id, val, ph = "", w = 110) => `<input data-mm="${id}" id="mm-${id.replace(/\./g, "-")}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" inputmode="decimal" style="width:${w}px;text-align:right">`;
  const txt = (id, val, ph = "", w = 240) => `<input data-mm="${id}" id="mm-${id.replace(/\./g, "-")}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" style="width:${w}px">`;
  const gRow = k => { const g = s?.G[k]; return `<tr><td>${esc(GROUPS[k])}</td><td style="text-align:right">${g ? g.n : ""}</td><td style="text-align:right">${g ? money(g.soll) : ""}</td><td style="text-align:right">${g ? money(g.haben) : ""}</td></tr>`; };
  const detT = k => { const d = s?.det[k]; if (!d || !Object.keys(d).length) return ""; return `<details style="margin-top:6px"><summary class="muted">${esc(GROUPS[k])}: nach Artikel und Konto</summary><table><tr><th>Artikel · Konto</th><th>Zeilen</th><th>Soll</th><th>Haben</th></tr>${Object.entries(d).sort((a, b) => b[1].haben - a[1].haben).map(([lab, x]) => `<tr><td>${esc(lab)}</td><td style="text-align:right">${x.n}</td><td style="text-align:right">${money(x.soll)}</td><td style="text-align:right">${money(x.haben)}</td></tr>`).join("")}</table></details>`; };
  const iglT = () => { const I = s?.igl || []; if (!I.length) return ""; const inv = e => e.id > 0 && (!e.typ || /^out_(invoice|refund)$/.test(e.typ)), pdfIds = I.filter(inv).map(e => e.id).join(",");
    const lk = (id, pdf) => M.web ? `${M.web}${pdf ? "/report/pdf/account.report_invoice/" + id : "/web#id=" + id + "&model=account.move&view_type=form"}` : "";
    return `<details open style="margin-top:6px"><summary><b>Innergemeinschaftliche Lieferungen: ${I.length} Rechnung(en), netto ${money(I.reduce((t, e) => t + e.netto, 0))}</b></summary><table><tr><th>Rechnung</th><th>Datum</th><th>Kunde</th><th>Land</th><th>UID</th><th>Netto</th><th></th></tr>${I.map(e => `<tr><td>${lk(e.id) ? `<a href="${esc(lk(e.id))}" target="_blank" rel="noopener">${esc(e.name)}</a>` : esc(e.name)}</td><td>${esc((e.date || "").split("-").reverse().join("."))}</td><td>${esc(e.kunde || "")}</td><td>${esc(e.land || "")}</td><td class="mono">${esc(e.uid || "")}</td><td style="text-align:right">${money(e.netto)}</td><td>${inv(e) && lk(e.id, 1) ? `<a href="${esc(lk(e.id, 1))}" target="_blank" rel="noopener">PDF</a>` : ""}${(e.warn || []).length ? ` <span class="bad">${esc(e.warn.join(", "))}</span>` : ""}</td></tr>`).join("")}</table>${s.iglHint ? `<p class="muted" style="font-size:12px"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#c9a227;margin-right:6px;vertical-align:middle"></span>${esc(s.iglHint)}</p>` : ""}${s.iglErr ? `<p class="bad">Rechnungsdaten (Datum, Kunde, UID) nicht lesbar: ${esc(s.iglErr)}</p>` : ""}<p>${pdfIds && lk(pdfIds, 1) ? `<a class="btn" href="${esc(lk(pdfIds, 1))}" target="_blank" rel="noopener">Alle ${pdfIds.split(",").length} Rechnungen als ein PDF öffnen</a>` : ""} <span class="muted" style="font-size:12px">Öffnet das PDF aus etron in einem neuen Tab. Dort auf das Download-Symbol klicken und im Speichern-Fenster den Dropbox-Ordner „Buchhaltung\\Claude“ wählen, z. B. als „IGL ${esc(monthName(M.res.month))}.pdf“. Chrome überschreibt nichts, bei gleichem Namen fragt es nach.</span></p><p class="muted" style="font-size:12px">Für die Buchhaltung: Rechnungskopie, gültige UID des Kunden und Versandnachweis (z. B. Hermes-Beleg) ablegen; Meldung in UVA und Zusammenfassender Meldung.</p></details>`; };
  const posT = () => M.posErr ? `<p class="muted">Kassenartikel mit UST_0 nicht lesbar: ${esc(M.posErr)}</p>` : M.posArt && M.posArt.length ? `<details style="margin-top:6px" open><summary class="muted">Kassa: welche Artikel wurden mit UST_0 verkauft (aus den Kassenaufträgen, netto)</summary><table><tr><th>Artikel</th><th>Menge</th><th>Netto</th></tr>${M.posArt.map(x => `<tr><td>${esc(x.name)}</td><td style="text-align:right">${money(x.qty).replace(/,00$/, "")}</td><td style="text-align:right">${money(x.sum)}</td></tr>`).join("")}</table></details>` : "";
  const L = (lab, a) => `<tr><td>${esc(lab)}</td><td style="text-align:right"><b>${money(cv(a))}</b></td></tr>`;
  const resT = () => `${L("Umsatz 20% (netto nach GS & Ret)", "D3")}${L("Umsatz 20% Sonstige Leistungen", "D4")}${L("Umsatz 10%", "D5")}${L("Export 0%", "D2")}${L("Differenzbesteuerung (Einnahmen)", "D6")}${L("IGL 0% (innergemeinschaftliche Lieferung)", "D8")}${L("Gesamt Netto (inkl. IGL)", "D7")}${L("Pfand-Gewinn (eigene Zeile)", "D42")}${C.D18 ? L("UST_0 Kassa ohne Artikel (prüfen)", "D18") : ""}${L("Umsatz MKM gesamt", "B17")}${L("Ausgaben Differenzbesteuerung", "B37")}${L("Brutto Gewinn Differenzbesteuerung", "D38")}${L("Netto Gewinn", "D39")}${L("20% MwSt", "D40")}`;
  app.innerHTML = `<div><h1>Monatsabschluss</h1><p class="sub">Holt die Netto-Umsätze je Steuer aus den etron-Buchungszeilen (wie „Fibu Daten → Buchungszeilen“, nach Steuer gruppiert) und erstellt die Excel im Aufbau deiner Vorlage. Liest nur Beträge, Steuer, Artikel und Konto; nur bei IGL-Rechnungen zusätzlich Firma, Land und UID (bleibt hier im Browser). In etron wird nichts geändert, nichts wird gespeichert.</p></div>
  <div class="panel"><div class="row">
    <label>Monat <input type="month" id="mm-month" value="${esc(M.month)}" ${M.busy ? "disabled" : ""}></label>
    <button class="pri" id="mm-go" ${M.busy ? "disabled" : ""}>${M.busy ? "Lese etron …" : s ? "Neu aus etron holen" : "Aus etron holen"}</button>
    <span class="muted" id="mm-prog">${esc(M.prog)}</span></div>
    ${M.err ? `<div class="note bad">${esc(M.err)}</div>` : ""}
    ${s ? `<p class="muted">${esc(monthName(M.res.month))}, gelesen ${esc(M.at)}. Nur gebuchte Zeilen, Zeilen ohne Steuer (Kassa) zählen nicht.</p>
    ${s.warn.length ? `<div class="note bad">${s.warn.map(esc).join("<br>")}</div>` : ""}
    <table><tr><th>Steuergruppe</th><th>Zeilen</th><th>Soll</th><th>Haben</th></tr>${Object.keys(GROUPS).map(gRow).join("")}</table>
    ${s.rund?.n ? `<p class="muted" style="font-size:12px">Rundungen: ${s.rund.n} Rundungszeile(n), zusammen ${money(s.rund.sum)}, sind direkt mit dem Umsatz verrechnet (nicht als GS &amp; Ret). Für die Gegenprobe: In etron sind Soll und Haben dadurch je um ${money(s.rund.soll)} höher (Summe über alle Steuergruppen).</p>` : ""}
    <p class="muted" style="font-size:12px">Gegenprobe: Zeilenzahl, Soll und Haben müssen zu etron passen (Buchungszeilen, Preset „Steuern &amp; Produkt“, Datum = Monat). UST_0 ist hier in Post (mit Artikel), Pfand und Kassa ohne Artikel geteilt.</p>
    ${iglT()}${detT("post")}${detT("pfand")}${detT("u0k")}${detT("diff")}${posT()}
    ${Object.keys(s.oss).length ? `<details style="margin-top:6px"><summary class="muted">EU-OSS (nicht in der Excel, für die Quartalsabgabe): ${Object.keys(s.oss).length} Länder, Haben ${money(Object.values(s.oss).reduce((t, o) => t + o.haben, 0))}</summary><table><tr><th>Land</th><th>Steuer</th><th>Zeilen</th><th>Soll</th><th>Haben</th></tr>${Object.entries(s.oss).sort().map(([k, o]) => `<tr><td>${esc(k)}</td><td>${esc(o.name)}</td><td style="text-align:right">${o.n}</td><td style="text-align:right">${money(o.soll)}</td><td style="text-align:right">${money(o.haben)}</td></tr>`).join("")}</table></details>` : ""}` : `<p class="muted">Monat wählen und „Aus etron holen“.</p>`}
  </div>
  <div class="panel"><h2 style="margin-top:0">Von Hand</h2><p class="muted">Optional: was du hier einträgst, kommt in die Excel. Du kannst es auch erst in der Excel ergänzen. Eingaben bleiben nur, bis die App neu geladen wird.</p>
    <table style="width:auto"><tr><td>Export 0% (Drittland / Reverse Charge): Umsatz Netto</td><td>${inp("exp", M.m.exp, "0,00")}</td><td>GS &amp; Ret</td><td>${inp("expGs", M.m.expGs, "0,00")}</td></tr></table>
    <h3>Cardmarket-Monatsübersicht (Umsatz MKM)</h3>
    <div id="mm-cmdrop" style="border:1px dashed #999;border-radius:6px;padding:10px;margin:4px 0 8px"><label class="btn" style="cursor:pointer">Cardmarket-Datei importieren<input type="file" id="mm-cmfile" accept=".xls,.xlsx" style="display:none"></label> <span class="muted" style="font-size:12px">oder die transactions.xls hierher ziehen. Die Datei bleibt hier im Browser und füllt die Felder unten und bei den Ausgaben aus. Du kannst danach alles von Hand ändern. Verkäufe, Provisionen, Treuhandgebühren und Auszahlungen werden nicht übernommen.</span>
    ${M.cm ? `<p style="margin:8px 0 4px"><b>${esc(M.cm.name)}</b>${M.cm.date ? ` <span class="muted">(${esc(M.cm.date)})</span>` : ""}: ${M.cm.rows.filter(r => r.to).length} Werte übernommen.</p>${M.cm.err ? `<p class="bad">${esc(M.cm.err)}</p>` : ""}<table style="width:auto;font-size:12px"><tr><th>In der Datei</th><th>Betrag</th><th>übernommen nach</th></tr>${M.cm.rows.map(r => `<tr><td>${esc(r.lab)}</td><td style="text-align:right">${r.val == null ? esc(r.bad || "") : money(r.val)}</td><td class="muted">${r.val == null ? "Betrag nicht lesbar, bitte von Hand eintragen" : r.to ? esc(r.to) : r.skip ? "nicht übernommen (wie vereinbart)" : "nicht zugeordnet, bitte prüfen"}</td></tr>`).join("")}</table>` : ""}</div>
    <table style="width:auto">${MKM_ROWS.map((t, i) => `<tr><td>${esc(t)}</td><td>${inp("mkm." + i, M.m.mkm[i])}</td></tr>`).join("")}</table>
    <h3>Ausgaben</h3>
    <table style="width:auto">${AUS_FIX.map((t, i) => `<tr><td>${esc(t)}</td><td>${inp("aus." + i, M.m.aus[i])}</td></tr>`).join("")}
      <tr><td>Differenzbesteuert Etron (Ankäufe, aus etron)</td><td style="text-align:right">${s ? money(s.G.diff.soll) : "–"}</td></tr></table>
    <p class="muted" style="margin-bottom:4px">Ankäufe ohne etron (Bank/Bar), je Zeile:</p>
    <table style="width:auto">${M.m.ank.map((x, i) => `<tr><td>${txt("ank." + i + ".t", x.t, "Datum, Text")}</td><td>${inp("ank." + i + ".b", x.b)}</td></tr>`).join("")}</table>
    ${M.m.ank.length < N_ANK ? `<button class="sm" id="mm-ank">+ Zeile</button>` : ""}
    <h3>Mit Cardmarket bezahlt</h3>
    <table style="width:auto"><tr><th>Bezeichnung</th><th>Einkauf</th><th>Verkauf</th></tr>${M.m.mkb.map((x, i) => `<tr><td>${txt("mkb." + i + ".t", x.t, "Bezeichnung")}</td><td>${inp("mkb." + i + ".e", x.e)}</td><td>${inp("mkb." + i + ".v", x.v)}</td></tr>`).join("")}</table>
    ${M.m.mkb.length < N_MKB ? `<button class="sm" id="mm-mkb">+ Zeile</button>` : ""}
  </div>
  <div class="panel"><h2 style="margin-top:0">Ergebnis</h2>
    <table style="width:auto" id="mm-res">${resT()}</table>
    <p class="muted" style="font-size:12px">Wie in deiner Vorlage zählt „Mit Cardmarket bezahlt“ (D23 ff.) nicht in die Einnahmen-Summe D37.</p>
    <button class="pri" id="mm-xl" ${s ? "" : "disabled"}>Excel herunterladen (${esc(monthName(M.month))}.xlsx)</button>
  </div>`;
  const $ = id => document.getElementById(id);
  $("mm-month").onchange = e => { if (M.busy || !/^\d{4}-\d{2}$/.test(e.target.value)) return; M.month = e.target.value; M.res = null; M.err = ""; X.rerender(); };
  $("mm-go").onclick = () => load(X);
  app.querySelectorAll("[data-mm]").forEach(el => el.addEventListener("input", () => {
    const p = el.dataset.mm.split("."); let o = M.m; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = el.value;
  }));
  // Nur das Ergebnis neu rechnen (kein Neuaufbau der Seite: Tab/Klick bleiben erhalten)
  app.querySelectorAll("[data-mm]").forEach(el => el.addEventListener("change", () => { C = sheetCells(s, M.m); P = preview(C); const r = $("mm-res"); if (r) r.innerHTML = resT(); }));
  const cmIn = $("mm-cmfile"), cmDrop = $("mm-cmdrop");
  if (cmIn) cmIn.onchange = () => cmIn.files[0] && importCm(X, cmIn.files[0]);
  if (cmDrop) { cmDrop.ondragover = e => { e.preventDefault(); cmDrop.style.background = "rgba(128,128,128,.12)"; }; cmDrop.ondragleave = () => { cmDrop.style.background = ""; }; cmDrop.ondrop = e => { e.preventDefault(); cmDrop.style.background = ""; const f = e.dataTransfer?.files?.[0]; if (f) importCm(X, f); }; }
  if ($("mm-ank")) $("mm-ank").onclick = () => { M.m.ank.push({ t: "", b: "" }); X.rerender(); };
  if ($("mm-mkb")) $("mm-mkb").onclick = () => { M.m.mkb.push({ t: "", e: "", v: "" }); X.rerender(); };
  $("mm-xl").onclick = () => xlsx(X).catch(e => X.toast("Excel: " + (e.message || e)));
}

// Cardmarket-Datei lesen: nur im Browser, nichts wird gespeichert oder verschickt
async function importCm(X, file) {
  if (!M.unlocked || !X.isBoss()) return; const gen = M.gen;
  try {
    if (file.size > 5e6) throw new Error("Datei zu groß, erwartet wird die Monatsübersicht transactions.xls");
    await X.loadXlsx(); if (gen !== M.gen) return; const XL = window.XLSX, buf = await file.arrayBuffer(); if (gen !== M.gen) return; const wb = XL.read(buf, { type: "array", raw: true, codepage: 65001 });
    const ws = wb.Sheets[wb.SheetNames[0]], rows = XL.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const r = parseCm(rows);
    if (!r.rows.some(e => e.to)) throw new Error("In der Datei wurde keine bekannte Cardmarket-Zeile gefunden (z. B. „Einkäufe“, „Stornierungen“). Ist es die Monatsübersicht transactions.xls?");
    (M.cmSet || []).forEach(([k, i]) => { M.m[k][i] = ""; }); M.cmSet = [];
    r.mkm.forEach((v, i) => { if (v != null) { M.m.mkm[i] = v; M.cmSet.push(["mkm", i]); } }); r.aus.forEach((v, i) => { if (v != null) { M.m.aus[i] = v; M.cmSet.push(["aus", i]); } });
    M.cm = { name: file.name, date: r.date, rows: r.rows, err: "" };
  } catch (e) { if (gen !== M.gen) return; M.cm = { name: file.name, date: "", rows: [], err: String(e.message || e).slice(0, 300) + (M.cmSet?.length ? " Die Werte aus der vorigen Datei stehen noch in den Feldern." : "") }; }
  X.rerender();
}

async function load(X) {
  if (M.busy || !M.unlocked || !X.isBoss()) return; const gen = M.gen; M.busy = true; M.err = ""; M.prog = "Verbinde …"; X.rerender();
  const prog = t => { if (gen !== M.gen) return; M.prog = t; const el = document.getElementById("mm-prog"); if (el) el.textContent = t; };
  try {
    const c = await X.ewCfg(), ym = M.month;
    const call = (m, p) => X.ewCall(c, "GET", "/search_read/" + m, p).then(X.ewList);
    const taxes = await call("account.tax", { domain: [["active", "in", [true, false]]], fields: ["id", "name", "amount", "type_tax_use"], limit: 2000 });
    const dom = [["date", ">=", ym + "-01"], ["date", "<=", lastDay(ym)], ["tax_ids", "!=", false], ["parent_state", "!=", "cancel"]];
    const fields = ["id", "debit", "credit", "tax_ids", "product_id", "account_id", "parent_state", "move_id", "display_type", "name"];
    const lines = []; let last = 0;
    for (let i = 0; i < 500; i++) {
      const r = await call("account.move.line", { domain: [...dom, ["id", ">", last]], fields, limit: 2000, order: "id" });
      if (gen !== M.gen) return; lines.push(...r); prog(`Buchungszeilen: ${lines.length}`);
      if (r.length < 2000) break; const nl = Math.max(...r.map(x => +x.id || 0)); if (nl <= last) break; last = nl;
    }
    if (gen !== M.gen) return;
    M.res = { ...summarize(lines, taxes), month: ym };
    // IGL-Rechnungen: Datum, Land, UID des Kunden (nur hier in der App sichtbar, für den Nachweis)
    if (M.res.igl.length) try {
      prog("IGL-Rechnungen …");
      const mv = await call("account.move", { domain: [["id", "in", M.res.igl.map(e => e.id)]], fields: ["id", "name", "invoice_date", "partner_id", "fiscal_position_id", "move_type", "commercial_partner_id"], limit: 500 }); if (gen !== M.gen) return;
      const pid = m => idOf(m.commercial_partner_id) || idOf(m.partner_id), pids = [...new Set(mv.map(pid).filter(Boolean))];
      const pa = pids.length ? await call("res.partner", { domain: [["id", "in", pids]], fields: ["id", "name", "vat", "country_id", "is_company"], limit: 500 }) : []; if (gen !== M.gen) return;
      const PM = new Map(pa.map(p => [+p.id, p])), MM = new Map(mv.map(m => [+m.id, m]));
      for (const e of M.res.igl) { const m = MM.get(e.id) || {}, p = PM.get(pid(m)) || {};
        Object.assign(e, { date: m.invoice_date || "", typ: m.move_type || "", kunde: p.name || nameOf(m.partner_id), uid: p.vat || "", land: nameOf(p.country_id), firma: !!p.is_company, fp: nameOf(m.fiscal_position_id) });
        e.warn = [!e.uid && "keine UID", /^(AT|Österreich|Austria)/i.test(e.land) || /^AT/i.test(e.uid) ? "Kunde in Österreich" : "", !e.firma && "keine Firma", e.typ && !/^out_(invoice|refund)$/.test(e.typ) ? "keine Ausgangsrechnung" : ""].filter(Boolean); }
    } catch (e) { if (gen !== M.gen) return; M.res.iglErr = String(e.message || e).slice(0, 200); }
    M.web = String(c.url || "").trim().replace(/\/api\/.*$/, "").replace(/\/+$/, ""); if (!/^https:\/\/[a-z0-9-]+\.wawi\.onretail\.eu$/i.test(M.web)) M.web = "";
    // Kassenartikel mit UST_0 (nur Artikel, Menge, Netto; keine Kunden)
    M.posArt = null; M.posErr = "";
    const u0 = taxes.filter(t => taxClass(t).k === "u0").map(t => +t.id);
    if (u0.length) try {
      prog("Kassenaufträge mit UST_0 …");
      // date_order ist UTC: Monatsgrenzen in Ortszeit nach UTC umrechnen; nur abgeschlossene Kassenaufträge
      const [y, mo] = ym.split("-").map(Number), utc = d => d.toISOString().slice(0, 19).replace("T", " ");
      const pdom = [["order_id.date_order", ">=", utc(new Date(y, mo - 1, 1))], ["order_id.date_order", "<", utc(new Date(y, mo, 1))], ["order_id.state", "in", ["paid", "done", "invoiced"]], ["tax_ids", "in", u0]];
      const pl = []; let pl0 = 0;
      for (let i = 0; i < 200; i++) { const r = await call("pos.order.line", { domain: [...pdom, ["id", ">", pl0]], fields: ["id", "product_id", "qty", "price_subtotal"], limit: 2000, order: "id" }); if (gen !== M.gen) return; pl.push(...r); if (r.length < 2000) break; const nl = Math.max(...r.map(x => +x.id || 0)); if (nl <= pl0) break; pl0 = nl; }
      const by = new Map(); for (const l of pl) { const n = nameOf(l.product_id) || "(ohne Artikel)", e = by.get(n) || { name: n, qty: 0, sum: 0 }; e.qty += +l.qty || 0; e.sum += +l.price_subtotal || 0; by.set(n, e); }
      M.posArt = [...by.values()].map(e => ({ ...e, sum: r2(e.sum) })).sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum));
    } catch (e) { if (gen !== M.gen) return; M.posErr = String(e.message || e).slice(0, 200); } M.at = new Date().toLocaleString("de-AT");
    X.dlog("INFO", `Monatsabschluss ${ym}: ${lines.length} Buchungszeilen mit Steuer gelesen`);
    M.prog = "";
  } catch (e) { if (gen !== M.gen) return; M.err = "etron: " + (e.message || e); M.prog = ""; }
  if (gen !== M.gen) return; M.busy = false; X.rerender();
}

async function xlsx(X) {
  if (!M.res || !M.unlocked || !X.isBoss()) return; await X.loadXlsx(); const XL = window.XLSX;
  const C = sheetCells(M.res, M.m), ws = {}; let maxR = 1;
  for (const [a, c] of Object.entries(C)) { const cell = c.f ? { t: "n", f: c.f } : typeof c.v === "number" ? { t: "n", v: c.v } : { t: "s", v: String(c.v) }; if (cell.t === "n") cell.z = "#,##0.00"; ws[a] = cell; maxR = Math.max(maxR, +a.replace(/^[A-Z]+/, "")); }
  ws["!ref"] = "A1:F" + maxR; ws["!cols"] = [{ wch: 44 }, { wch: 14 }, { wch: 30 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
  const s = M.res, D = [["etron-Buchungszeilen " + monthName(s.month), "", "", ""], ["gelesen " + M.at + ", nur gebuchte Zeilen mit Steuer", "", "", ""], [], ["Steuergruppe", "Zeilen", "Soll", "Haben"]];
  for (const k of Object.keys(GROUPS)) D.push([GROUPS[k], s.G[k].n, s.G[k].soll, s.G[k].haben]);
  for (const k of ["post", "pfand", "u0k", "diff"]) if (s.det[k]) { D.push([], [GROUPS[k] + ": nach Artikel · Konto", "Zeilen", "Soll", "Haben"]); for (const [lab, x] of Object.entries(s.det[k])) D.push([lab, x.n, x.soll, x.haben]); }
  if (Object.keys(s.oss).length) { D.push([], ["EU-OSS (nicht im Monatsabschluss)", "Zeilen", "Soll", "Haben"]); for (const [k, o] of Object.entries(s.oss).sort()) D.push([k + " · " + o.name, o.n, o.soll, o.haben]); }
  if (M.posArt?.length) { D.push([], ["Kassa: Artikel mit UST_0 (Kassenaufträge, netto)", "Menge", "", "Netto"]); for (const x of M.posArt) D.push([x.name, x.qty, "", x.sum]); }
  if (s.rund?.n) D.push([], ["Rundungszeilen mit dem Umsatz verrechnet (in etron sind Soll und Haben dadurch je um " + s.rund.soll + " höher)", s.rund.n, "", s.rund.sum]);
  if (s.warn.length || s.iglHint) { D.push([], ["Hinweise"]); for (const w of s.warn) D.push([w]); if (s.iglHint) D.push([s.iglHint]); }
  const ws2 = XL.utils.aoa_to_sheet(D); ws2["!cols"] = [{ wch: 60 }, { wch: 8 }, { wch: 14 }, { wch: 14 }];
  const wb = XL.utils.book_new(); XL.utils.book_append_sheet(wb, ws, "Tabelle1"); XL.utils.book_append_sheet(wb, ws2, "etron-Details");
  if (s.igl?.length) { const I = [["Innergemeinschaftliche Lieferungen " + monthName(s.month)], [], ["Rechnung", "Datum", "Kunde", "Land", "UID Kunde", "Netto", "Hinweis"]];
    for (const e of s.igl) I.push([e.name, (e.date || "").split("-").reverse().join("."), e.kunde || "", e.land || "", e.uid || "", e.netto, (e.warn || []).join(", ")]);
    I.push([], ["Summe", "", "", "", "", r2(s.igl.reduce((t, e) => t + e.netto, 0))]);
    const ws3 = XL.utils.aoa_to_sheet(I); ws3["!cols"] = [{ wch: 16 }, { wch: 11 }, { wch: 36 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 30 }]; XL.utils.book_append_sheet(wb, ws3, "IGL"); }
  XL.writeFile(wb, monthName(s.month) + ".xlsx");
  X.toast("Excel erstellt: " + monthName(s.month) + ".xlsx");
}
