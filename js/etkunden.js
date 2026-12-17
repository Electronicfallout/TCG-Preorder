// Doppelte etron-Kunden finden (Tommy, 11.12.): NUR LESEN. Zusammengeführt wird von Hand in etron.
// Hintergrund: Altkunden aus dem alten etron heißen „Nachname Vorname“, neue Konten „Vorname Nachname“ und tragen den
// Cardmarket-Namen im Feld „Referenz“ (ref). Darüber ordnet die Cardmarket-Sync-Software die Aufträge zu.
// vb-v342 (Tommy 11.12.): Knopf „Zusammenführen“ (nur Tommy/Admin) ruft den etron-Assistenten „Kontakte zusammenführen“
// (base.partner.merge.automatic.wizard) auf: Ziel = „bleibt“, die anderen Konten löscht etron, alle Belege wandern zum Ziel.
// Danach: interne Notiz im Ziel, übernommene IMPORT-Referenz leeren, App-Kunden auf das Ziel umhängen. Name ändert Tommy selbst.
// Die Daten kommen im Browser direkt aus etron (über die Erweiterung) und werden nirgends gespeichert.
// Gemerkt wird nur „Kein Doppel“ als Liste von etron-Nummern (localStorage dieses PCs).
import { norm, similar, telKey } from './namen.js';

const HIDE_KEY = "vb.etdupHide";
const MAX_SHARED = 4; // Telefon/E-Mail, die mehr Konten haben (z. B. Shop-Nummer), zählen nicht
const LEVELS = [["sicher", "sicher"], ["aehnlich", "+ ähnlicher Name"], ["kontakt", "+ nur gleiche E-Mail/Telefon"]];

// ---------- reine Helfer (ohne etron testbar)
const toks = s => norm(s).split(" ").filter(Boolean);
export const nameKey = s => toks(s).sort().join(" ");
export const mailKey = m => { const s = String(m || "").trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : ""; };
export const refKey = r => { const s = String(r || "").trim().toLowerCase(); return /[a-z0-9]/.test(s) ? s : ""; }; // Platzhalter wie „-“ zählen nicht
// Tommy 11.12.: Referenz „IMPORT_EWIN_NO_…“ = Konto aus dem alten etron, KEIN Cardmarket-Name
export const isOldRef = r => /^\s*IMPORT_EWIN_NO_/i.test(String(r || ""));
// Tommy 11.12.: reine Ziffern (z. B. „0000649“) = Kundennummer des neuen etron, auch KEIN Cardmarket-Name
export const isNumRef = r => /^\s*\d+\s*$/.test(String(r || ""));
export const cmRef = r => isOldRef(r) || isNumRef(r) ? "" : refKey(r);
export const nameOf = p => String(p.name || [p.firstname, p.lastname].filter(Boolean).join(" ") || "").trim();
// „Muster Max“ → „Max Muster“ (erstes Wort ans Ende): für Vergleiche alt gegen neu
const swap = s => { const t = String(s || "").trim().split(/\s+/); return t.length > 1 ? [...t.slice(1), t[0]].join(" ") : String(s || ""); };
const simAny = (a, b) => similar(a, b) || similar(swap(a), b) || similar(a, swap(b));

// Paare mit Stärke: 1 = sicher (gleiche Namensteile, gleiche Referenz, ähnlicher Name + gleiche E-Mail/Tel.),
// 2 = ähnlicher Name allein, 3 = nur gleiche E-Mail/Telefon (Name passt nicht, z. B. Familie)
export function findPairs(list) {
  const P = list.map(p => { const n = nameOf(p); return { id: +p.id, n, k: nameKey(n), t: toks(n), ref: cmRef(p.ref), mail: mailKey(p.email), tels: [...new Set([telKey(p.phone), telKey(p.mobile)].filter(Boolean))] }; });
  const idx = (f) => { const m = new Map(); P.forEach((x, i) => { for (const v of f(x)) { if (!v) continue; const a = m.get(v); a ? a.push(i) : m.set(v, [i]); } }); return m; };
  const byTok = idx(x => [...new Set(x.t.filter(t => t.length >= 3))]), byMail = idx(x => [x.mail]), byTel = idx(x => x.tels), byRef = idx(x => [x.ref]), byKey = idx(x => [x.t.length > 1 ? x.k : ""]);
  const pairs = new Map(), sub = (i, j) => { const [x, y] = P[i].t.length <= P[j].t.length ? [P[i], P[j]] : [P[j], P[i]]; return x.t.length > 1 && x.t.every(t => y.t.includes(t)); };
  const add = (i, j, why) => { if (i === j) return; const [a, b] = i < j ? [i, j] : [j, i]; const k = a + "|" + b; const e = pairs.get(k) || { a, b, why: new Set() }; why.forEach(w => e.why.add(w)); pairs.set(k, e); };
  for (const g of byKey.values()) for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) add(g[x], g[y], [P[g[x]].n.toLowerCase() === P[g[y]].n.toLowerCase() ? "gleicher Name" : "gleicher Name, andere Reihenfolge"]);
  for (const g of byRef.values()) if (g.length <= MAX_SHARED) for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) add(g[x], g[y], ["gleiche Referenz"]);
  for (const [m, lbl] of [[byMail, "gleiche E-Mail"], [byTel, "gleiche Telefonnummer"]]) for (const g of m.values()) { if (g.length > MAX_SHARED) continue;
    for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) add(g[x], g[y], [lbl]); }
  // ähnliche Namen: nur Konten vergleichen, die mindestens einen Namensteil teilen (sonst zu langsam bei vielen Kunden)
  for (const g of byTok.values()) { if (g.length > 400) continue;
    for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) { const A = P[g[x]], B = P[g[y]]; if (A.k === B.k) continue; if (simAny(A.n, B.n)) add(g[x], g[y], [sub(g[x], g[y]) ? "Name enthalten" : "ähnlicher Name"]); } }
  const out = [];
  for (const e of pairs.values()) { const w = e.why, nameOk = w.has("gleicher Name") || w.has("gleicher Name, andere Reihenfolge") || w.has("ähnlicher Name") || w.has("Name enthalten"), contact = w.has("gleiche E-Mail") || w.has("gleiche Telefonnummer");
    let lvl = 3; // ähnlicher Name + gleiche Kontaktdaten ist nur „sicher“, wenn alle Namensteile des kürzeren Namens im längeren stecken
    // (Doppelname, zweiter Vorname). Martin/Martina mit Familien-Telefon bleibt „bitte prüfen“ (Fable-Review).
    if (w.has("gleicher Name") || w.has("gleicher Name, andere Reihenfolge") || w.has("gleiche Referenz") || (w.has("Name enthalten") && contact)) lvl = 1; else if (nameOk) lvl = 2;
    // Regel vb-v283: gleicher Nachname, anderer Vorname ist kein Doppel. similar() prüft das; reine Kontakt-Treffer bleiben Stufe 3.
    out.push({ a: P[e.a].id, b: P[e.b].id, why: [...w], lvl }); }
  return out;
}
// Gruppen (zusammenhängende Konten) bis zur gewählten Stufe
export function groupPairs(pairs, maxLvl) {
  const par = new Map(), f = x => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  const u = (a, b) => { for (const x of [a, b]) if (!par.has(x)) par.set(x, x); const ra = f(a), rb = f(b); if (ra !== rb) par.set(ra, rb); };
  const use = pairs.filter(p => p.lvl <= maxLvl); use.forEach(p => u(p.a, p.b));
  const G = new Map(); for (const x of par.keys()) { const r = f(x); (G.get(r) || G.set(r, []).get(r)).push(x); }
  return [...G.values()].filter(ids => ids.length > 1).map(ids => { ids.sort((a, b) => a - b); const s = new Set(ids); const pr = use.filter(p => s.has(p.a)); return { ids, pairs: pr, lvl: Math.max(...pr.map(p => p.lvl)), why: [...new Set(pr.flatMap(p => p.why))] }; });
}
// Vorschlag, welches Konto bleibt: mit Cardmarket-Name, dann neues vor altem Konto (IMPORT_EWIN_NO_), dann meiste Aufträge/Rechnungen/Kasse, dann neuestes
export function keepOf(ids, byId, cnt) {
  const sc = id => { const p = byId.get(id) || {}, c = cnt?.get(id) || {}; return [cmRef(p.ref) ? 1 : 0, isOldRef(p.ref) ? 0 : 1, (c.so || 0) + (c.inv || 0) + (c.pos || 0), id]; };
  return [...ids].sort((a, b) => { const x = sc(a), y = sc(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; })[0];
}
export const hideKey = ids => [...ids].map(Number).sort((a, b) => a - b).join(",");

// ---------- etron lesen
const D = { sel: {}, merging: "", list: null, byId: new Map(), pairs: [], cnt: null, busy: "", err: "", q: "", lvl: 1, showHidden: false, stop: false, fields: null, base: "" };
const hidden = X => { try { return new Set(JSON.parse(X.store(HIDE_KEY) || "[]")); } catch (e) { return new Set(); } };
const setHidden = (X, s) => X.store(HIDE_KEY, JSON.stringify([...s]));

async function load(X) {
  const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle).");
  D.base = String(c.url || "").trim().replace(/\/+$/, "").replace(/\/api\/.*$/, "");
  const fg = await X.ewCall(c, "POST", "/call/res.partner/fields_get", null, { args: [], kwargs: { attributes: ["type"] } }); const F = fg?.result ?? fg ?? {};
  const want = ["id", "name", "firstname", "lastname", "ref", "phone", "mobile", "email", "street", "zip", "city", "country_id", "create_date"].filter(k => F[k]);
  const dom = [["is_company", "=", false], ["parent_id", "=", false]]; // keine Firmen, keine Lieferadressen/Ansprechpartner
  if (F.supplier_rank && F.customer_rank) dom.push("|", ["supplier_rank", "=", 0], ["customer_rank", ">", 0]); // reine Lieferanten nicht (Kunden mit Ankauf schon)
  if (F.partner_share) dom.push(["partner_share", "=", true]); // keine internen Benutzer (Mitarbeiter)
  await contactsAction(X, c);
  D.fields = want; const out = []; let last = 0;
  for (let i = 0; i < 300 && !D.stop; i++) { D.busy = `Lese Kunden aus etron … ${out.length}`; X.rerender();
    const r = X.ewList(await X.ewCall(c, "GET", "/search_read/res.partner", { domain: [...dom, ["id", ">", last]], fields: want, limit: 1000, order: "id" }));
    out.push(...r); if (!r.length) break; last = +r[r.length - 1].id; }
  if (D.stop) throw new Error("Abgebrochen.");
  D.byId = new Map(out.map(p => [+p.id, p])); D.list = [...D.byId.values()]; // doppelt gelieferte Datensätze nur einmal
  D.busy = `Suche doppelte Konten unter ${out.length} Kunden …`; X.rerender(); await new Promise(r => setTimeout(r, 30));
  D.pairs = findPairs(D.list); D.cnt = null; D.sel = {};
  await counts(X, c); D.sel = {}; if (D.stop) { D.cnt = null; throw new Error("Abgebrochen."); }
}
// Aufträge, Rechnungen und Kassenbelege je Konto (nur für Konten in Gruppen)
async function counts(X, c) {
  const ids = [...new Set(D.pairs.flatMap(p => [p.a, p.b]))]; const cnt = new Map(ids.map(id => [id, { so: 0, inv: 0, pos: 0 }])); const miss = [];
  const one = async (model, dom, key, lbl) => { try { for (let i = 0; i < ids.length && !D.stop; i += 200) { D.busy = `Zähle ${lbl} … ${Math.min(i + 200, ids.length)}/${ids.length}`; X.rerender(); const part = ids.slice(i, i + 200); let last = 0;
        for (let k = 0; k < 100; k++) { const r = X.ewList(await X.ewCall(c, "GET", `/search_read/${model}`, { domain: [...dom, ["partner_id", "in", part], ["id", ">", last]], fields: ["id", "partner_id"], limit: 2000, order: "id" }));
          for (const x of r) { const pid = +(Array.isArray(x.partner_id) ? x.partner_id[0] : x.partner_id); const e = cnt.get(pid); if (e) e[key]++; } if (!r.length) break; last = +r[r.length - 1].id; } } }
    catch (e) { miss.push(lbl); X.dlog("WARN", `Doppelte Kunden: ${lbl} nicht lesbar: ${String(e.message || e).slice(0, 200)}`); } };
  await one("sale.order", [["state", "!=", "cancel"]], "so", "Aufträge");
  await one("account.move", [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "posted"]], "inv", "Rechnungen");
  await one("pos.order", [], "pos", "Kassenbelege");
  D.cnt = cnt; D.cntMiss = miss;
}

// ---------- Zusammenführen (nur nach Bestätigung)
// Auswahl je Gruppe: Ziel (bleibt) und welche Konten mitgehen (etron: höchstens 3 auf einmal)
const selOf = (g) => { const k = hideKey(g.ids); let s = D.sel[k]; if (!s) { const keep = keepOf(g.ids, D.byId, D.cnt); s = D.sel[k] = { keep, with: new Set(g.ids.length <= 3 ? g.ids : [keep]) }; }
  if (!g.ids.includes(s.keep)) s.keep = keepOf(g.ids, D.byId, D.cnt); s.with.add(s.keep); return s; };
// Referenz, die nach dem Zusammenführen im Ziel steht: eigene echte des Ziels, sonst die erste echte eines anderen Kontos
export function refAfter(ids, keep, byId) { const k = String(byId.get(keep)?.ref || "").trim(); if (cmRef(k)) return k;
  return (ids.map(id => byId.get(id)?.ref).find(r => cmRef(r)) || "").trim(); }
// vb-v345 (Tommy 12.12.): bei zwei verschiedenen Cardmarket-Namen Merkmale vergleichen (Adresse, Telefon, E-Mail, PLZ/Ort)
// Straße inkl. Hausnummer (norm() würde Ziffern entfernen): „Hauptstraße 5“ = „Hauptstr. 5“, aber ≠ „Hauptstr. 7“
const strK = s => String(s || "").toLowerCase().replace(/ß/g, "ss").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/strasse|str\./g, "str").replace(/gasse|g\.(?=\s*\d)/g, "g").replace(/[^a-z0-9]/g, "");
const zipK = z => String(z || "").replace(/\D/g, "");
export const addrKey = p => { const st = strK(p?.street), z = zipK(p?.zip); return st && z ? st + "|" + z : ""; };
const telsOf = p => [...new Set([telKey(p?.phone), telKey(p?.mobile)].filter(Boolean))];
// je Merkmal: "ja" (alle angegeben und gleich), "nein" (angegeben, aber verschieden), "?" (fehlt bei einem Konto)
export function traits(ids, byId) {
  const P = ids.map(id => byId.get(id) || {});
  const one = f => { const v = P.map(f); if (v.some(x => !x)) return "?"; return v.every(x => x === v[0]) ? "ja" : "nein"; };
  // Telefon: alle Konten über gemeinsame Nummern verbunden (A–B und B–C reicht)
  const tel = (() => { const v = P.map(telsOf); if (v.some(x => !x.length)) return "?"; const seen = new Set([0]); let grow = true;
    while (grow) { grow = false; v.forEach((x, i) => { if (!seen.has(i) && [...seen].some(j => x.some(t => v[j].includes(t)))) { seen.add(i); grow = true; } }); } return seen.size === v.length ? "ja" : "nein"; })();
  // PLZ/Ort: PLZ, wenn alle eine haben, sonst Ort, wenn alle einen haben
  const place = P.every(p => zipK(p.zip)) ? one(p => zipK(p.zip)) : P.every(p => norm(p.city)) ? one(p => norm(p.city).replace(/\s+/g, "")) : "?";
  const t = { addr: one(addrKey), tel, mail: one(p => mailKey(p.email)), place };
  t.same = t.addr === "ja" || t.tel === "ja" || t.mail === "ja";
  return t;
}
// Konten mit (verschiedenen) echten Cardmarket-Namen
export const cmIds = (ids, byId) => { const seen = new Map(); for (const id of ids) { const r = cmRef(byId.get(id)?.ref); if (r && !seen.has(r)) seen.set(r, id); } return [...seen.values()]; };
const TR = [["addr", "Straße + PLZ"], ["tel", "Telefon"], ["mail", "E-Mail"], ["place", "PLZ/Ort"]];
const trText = t => TR.map(([k, l]) => `${l} ${t[k] === "ja" ? "✓" : t[k] === "nein" ? "✗" : "?"}`).join(" · ");
const verdict = t => t.same ? "wahrscheinlich dieselbe Person (2 Cardmarket-Konten)" : "vermutlich verschiedene Personen";
// Warum (noch) nicht zusammenführen? leer = ok
export function mergeBlock(ids, keep, byId) { if (!ids.includes(keep)) return "Ziel fehlt";
  if (ids.length < 2) return "mindestens 2 Konten anhaken"; if (ids.length > 3) return "etron führt höchstens 3 Konten auf einmal zusammen";
  // vb-v344 (Tommy 11.12.): verschiedene Referenzen sperren nicht mehr, er sichtet selbst; Warnung im Bestätigungsdialog
  return ""; }
const idOf = r => { const v = r?.result ?? r; if (typeof v === "number") return v; if (Array.isArray(v)) return idOf(v[0]); if (v && typeof v === "object") return idOf(v.id ?? v.result ?? v.data); const n = parseInt(v, 10); return n > 0 ? n : null; };
const today = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; };
const escH = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function mergeNow(X, ids, keep) {
  const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt.");
  const src = ids.filter(id => id !== keep);
  // frisch aus etron lesen (Referenzen könnten sich seit dem Laden geändert haben), dann erneut prüfen
  const fresh = new Map(X.ewList(await X.ewCall(c, "GET", "/search_read/res.partner", { domain: [["id", "in", ids]], fields: ["id", "name", "ref"], limit: 10 })).map(p => [+p.id, p]));
  const gone = ids.filter(id => !fresh.has(id)); if (gone.length) throw new Error(`Konto ${gone.join(", ")} gibt es in etron nicht mehr (schon zusammengeführt?). Bitte „↻ Neu aus etron laden“.`);
  for (const [id, p] of fresh) D.byId.set(id, { ...(D.byId.get(id) || {}), ...p });
  const blk = mergeBlock(ids, keep, D.byId); if (blk) throw new Error(blk + " (laut etron)");
  const kp = D.byId.get(keep) || {}, keepRefBefore = String(kp.ref || "").trim();
  // Referenz danach: eigene echte des Ziels, sonst die erste echte der anderen angehakten Konten (refAfter)
  const cmOrig = refAfter(ids, keep, D.byId);
  const names = src.map(id => `${nameOf(D.byId.get(id) || {})} (Nr. ${id}${isOldRef(D.byId.get(id)?.ref) ? ", altes etron" : ""})`);
  X.dlog("INFO", `Doppelte Kunden: führe ${src.join(", ")} in ${keep} zusammen`);
  const wid = idOf(await X.ewCall(c, "POST", "/create/base.partner.merge.automatic.wizard", null, { values: { partner_ids: [[6, 0, ids]], dst_partner_id: keep } }));
  if (!wid) throw new Error("etron hat den Zusammenführen-Assistenten nicht geöffnet.");
  let mErr = null; try { await X.ewCall(c, "POST", "/call/base.partner.merge.automatic.wizard/action_merge", null, { ids: [wid], args: [], kwargs: {} }); } catch (e) { mErr = e; }
  // prüfen: die anderen Konten dürfen nicht mehr da sein (auch nicht archiviert). Auch nach einem Fehler, z. B. Zeitüberschreitung, obwohl etron fertig wurde.
  let left; try { left = X.ewList(await X.ewCall(c, "GET", "/search_read/res.partner", { domain: [["id", "in", src], ["active", "in", [true, false]]], fields: ["id"], limit: 10 })); } catch (e) { throw new Error(`Ob etron zusammengeführt hat, ist unklar (${String((mErr || e).message || mErr || e).slice(0, 200)}). Bitte „↻ Neu aus etron laden“ und in etron prüfen.`); }
  if (left.length) throw mErr || new Error(`etron hat nicht zusammengeführt (Konto ${left.map(x => x.id).join(", ")} existiert noch). Bitte in etron prüfen.`);
  if (mErr) X.dlog("WARN", "Doppelte Kunden: Fehlermeldung beim Zusammenführen, die Konten sind aber weg: " + String(mErr.message || mErr).slice(0, 200));
  const warn = [];
  let now = kp; try { now = X.ewList(await X.ewCall(c, "GET", "/search_read/res.partner", { domain: [["id", "=", keep]], fields: D.fields || ["id", "name", "ref"], limit: 1 }))[0] || kp; } catch (e) { warn.push("bleibendes Konto nicht neu gelesen"); }
  // Referenz danach: der Cardmarket-Name der Gruppe; sonst die eigene des Ziels; sonst leer (eine übernommene IMPORT-Referenz wird geleert)
  const want = cmOrig || keepRefBefore || (isOldRef(now.ref) ? "" : String(now.ref || "").trim());
  if (String(now.ref || "").trim() !== want) { try { await X.ewCall(c, "POST", "/call/res.partner/write", null, { ids: [keep], args: [{ ref: want || false }], kwargs: {} }); now = { ...now, ref: want || false }; } catch (e) { warn.push(cmOrig ? `Cardmarket-Name „${cmOrig}“ bitte in etron bei Nr. ${keep} unter Referenz eintragen` : "Referenz konnte nicht korrigiert werden"); } }
  try { await X.ewCall(c, "POST", "/call/res.partner/message_post", null, { ids: [keep], args: [], kwargs: { body: `<p>Zusammengeführt mit ${names.map(escH).join(", ")} am ${today()}${X.staffName() ? " von " + escH(X.staffName()) : ""} (App TCG Vorbestellungen).</p>`, message_type: "comment", subtype_xmlid: "mail.mt_note" } }); }
  catch (e) { warn.push("Notiz im Konto konnte nicht geschrieben werden"); }
  let moved = 0; for (const id of src) { try { const r = await X.relinkApp(id, keep); moved += r.done; if (r.done < r.found) warn.push(`${r.found - r.done} App-Kunde(n) mit Nr. ${id} nicht umgehängt`); } catch (e) { warn.push(`App-Kunde mit Nr. ${id} nicht umgehängt`); } }
  // Liste lokal nachziehen (ohne alles neu zu laden)
  const cnt = D.cnt?.get(keep); if (cnt) for (const id of src) { const o = D.cnt.get(id); if (o) { cnt.so += o.so; cnt.inv += o.inv; cnt.pos += o.pos; } }
  D.byId.set(keep, { ...kp, ...now }); for (const id of src) D.byId.delete(id); D.list = D.list.filter(p => !src.includes(+p.id)).map(p => +p.id === keep ? D.byId.get(keep) : p);
  // Paare der gelöschten Konten aufs Ziel umbiegen (weitere Doppel des Ziels bleiben sichtbar)
  const mp = x => src.includes(x) ? keep : x, seen = new Set();
  D.pairs = D.pairs.map(p => ({ ...p, a: mp(p.a), b: mp(p.b) })).filter(p => { if (p.a === p.b) return false; const k = Math.min(p.a, p.b) + "|" + Math.max(p.a, p.b); if (seen.has(k)) return false; seen.add(k); return true; });
  X.dlog("INFO", `Doppelte Kunden: ${src.join(", ")} in ${keep} zusammengeführt${moved ? `, ${moved} App-Kunden umgehängt` : ""}${warn.length ? " – " + warn.join("; ") : ""}`);
  return { moved, warn };
}

// ---------- Anzeige
const fmtD = v => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };
function etUrl(X, id) { const t = X.customerUrl(); if (/^https?:\/\//.test(t) && t.includes("{Nr}")) return t.replace(/\{Nr\}/g, id); return D.base ? `${D.base}/web#id=${id}&model=res.partner&view_type=form` : ""; }
// Ohne action-Nummer öffnet etron die Startseite (bei Tommy „Anwesenheiten“, vb-v339). Deshalb die Aktion der Kontakte-App
// (contacts.action_contacts) beim Laden nachschlagen; Rückfall 175 = bei Tommy gesehene Kontakte-Aktion (11.12.).
const CONTACTS_ACTION = 175;
const listUrl = () => D.base ? `${D.base}/web#action=${D.action || CONTACTS_ACTION}&model=res.partner&view_type=list` : "";
async function contactsAction(X, c) { try { const r = X.ewList(await X.ewCall(c, "GET", "/search_read/ir.model.data", { domain: [["module", "=", "contacts"], ["name", "=", "action_contacts"]], fields: ["res_id"], limit: 1 }))[0];
    if (+r?.res_id > 0) D.action = +r.res_id; } catch (e) { X.dlog("INFO", "Kontakte-Aktion nicht lesbar, nehme " + CONTACTS_ACTION); } }
// Suchbegriff für die etron-Kontaktliste: der Namensteil, den alle Konten der Gruppe gemeinsam haben (meist der Nachname)
function searchTerm(ids, keep) { const kp = D.byId.get(keep) || {}; if (String(kp.lastname || "").trim()) return String(kp.lastname).trim().split(/\s+/)[0];
  const ts = ids.map(id => toks(nameOf(D.byId.get(id) || {}))), kt = toks(nameOf(kp)); const common = (ts[0] || []).filter(t => ts.every(x => x.includes(t)));
  const pick = common.sort((a, b) => b.length - a.length || kt.indexOf(b) - kt.indexOf(a))[0] || kt[kt.length - 1] || "";
  return String(nameOf(kp)).split(/\s+/).find(w => norm(w) === pick) || pick; }

function groupHtml(g, X, hid) {
  const boss = X.isBoss(), sel = selOf(g), gk = hideKey(g.ids), keep = sel.keep, wIds = g.ids.filter(id => sel.with.has(id)), block = mergeBlock(wIds, keep, D.byId);
  const { esc } = X, refs = [...new Set(wIds.map(id => cmRef(D.byId.get(id)?.ref)).filter(Boolean))];
  const val = (id, k) => String(D.byId.get(id)?.[k] || "").trim(); const diff = k => new Set(g.ids.map(id => k === "phone" ? telKey(val(id, "phone") || val(id, "mobile")) : k === "ref" ? cmRef(val(id, "ref")) : k === "addr" ? (p => p.street || p.zip || p.city ? [strK(p.street), zipK(p.zip), norm(p.city), Array.isArray(p.country_id) ? p.country_id[0] : ""].join("|") : "")(D.byId.get(id) || {}) : val(id, k).toLowerCase()).filter(Boolean)).size > 1;
  const dc = k => diff(k) ? ' class="etd-diff" title="unterscheidet sich"' : "";
  const term = searchTerm(g.ids, keep);
  const rows = g.ids.map(id => { const p = D.byId.get(id) || {}, c = D.cnt?.get(id), app = X.appByEtron(id), u = etUrl(X, id);
    const tel = [p.phone, p.mobile].filter(Boolean).map(String).filter((v, i, a) => a.indexOf(v) === i).join(" / ");
    const pick = boss ? `<td style="white-space:nowrap"><label title="Ziel: dieses Konto bleibt"><input type="radio" name="etd-k-${gk}" data-etdkeep="${gk}|${id}" ${id === keep ? "checked" : ""}> bleibt</label><br><label title="Dieses Konto mit zusammenführen"><input type="checkbox" data-etdwith="${gk}|${id}" ${sel.with.has(id) ? "checked" : ""} ${id === keep ? "disabled" : ""}> mit</label></td>` : "";
    return `<tr${id === keep ? ' class="etd-keep"' : ""}>${pick}<td><b>${esc(nameOf(p))}</b>${id === keep ? ' <span class="pill s-Abgeholt" title="Vorschlag: dieses Konto bleibt (Cardmarket-Name, sonst neues vor altem Konto, dann die meisten Belege)">bleibt</span>' : ""}${(p.firstname || p.lastname) ? `<div class="muted" style="font-size:.8em">Vorname „${esc(p.firstname || "")}“, Nachname „${esc(p.lastname || "")}“</div>` : ""}</td>
      <td${isOldRef(p.ref) || isNumRef(p.ref) ? "" : dc("ref")}>${isNumRef(p.ref) ? `<span class="muted" title="Kundennummer des neuen etron, kein Cardmarket-Name">Kundennr. ${esc(String(p.ref).trim())}</span>` : isOldRef(p.ref) ? `<span class="pill" title="Konto aus dem alten etron (Referenz IMPORT_EWIN_NO_…), kein Cardmarket-Name">altes etron</span> <span class="muted mono" style="font-size:.75em">${esc(p.ref)}</span>` : p.ref ? esc(p.ref) : '<span class="muted">–</span>'}</td><td${dc("phone")}>${esc(tel) || '<span class="muted">–</span>'}</td><td${dc("addr")}>${(() => { const a = [p.street, [p.zip, p.city].filter(Boolean).join(" "), Array.isArray(p.country_id) ? p.country_id[1] : ""].map(x => String(x || "").trim()).filter(Boolean); return a.length ? a.map(esc).join("<br>") : '<span class="muted">–</span>'; })()}</td><td${dc("email")}>${esc(p.email || "") || '<span class="muted">–</span>'}</td>
      <td>${fmtD(p.create_date)}</td><td class="num">${c ? `${c.so} / ${c.inv} / ${c.pos}` : "…"}</td>
      <td>${app.length ? app.map(a => `<a class="back" href="#kunde-${esc(a.id)}" title="Kunde in der App zeigt auf dieses etron-Konto">${esc(a.name)}</a>`).join(", ") : '<span class="muted">–</span>'}</td>
      <td class="mono">${id}${u ? ` <a class="back" href="${esc(u)}" target="_blank" rel="noopener">öffnen ↗</a>` : ""}</td></tr>`; }).join("");
  const ci = cmIds(wIds, D.byId), tr = ci.length > 1 ? traits(ci, D.byId) : null;
  const warn = [tr ? `<div class="note ${tr.same ? "ok" : "bad"}" style="margin-bottom:4px"><b>${verdict(tr)}</b> · Merkmale der Konten mit Cardmarket-Namen: ${trText(tr)}</div>` : "", refs.length > 1 ? `<div class="note bad">Verschiedene Cardmarket-Namen (${refs.length}): ins Feld „Referenz“ passt nur einer. Beim Zusammenführen bleibt nur „${esc(refAfter(wIds, keep, D.byId))}“, die anderen gehen verloren und die Sync-Software findet deren Aufträge nicht mehr. Bitte vorher prüfen.</div>` : "",
    !String(D.byId.get(keep)?.ref || "").trim() && g.ids.some(id => isOldRef(D.byId.get(id)?.ref)) ? `<p class="muted" style="font-size:.85em">Das bleibende Konto hat keinen Cardmarket-Namen: etron übernimmt beim Zusammenführen die Referenz „IMPORT_EWIN_NO_…“ des alten Kontos ins leere Feld. Mit dem Knopf „Zusammenführen“ leert die App sie danach selbst, sonst bitte in etron leeren.</p>` : "",
    g.ids.length > 3 ? `<div class="note">etron führt höchstens 3 Konten auf einmal zusammen: in zwei Schritten, jedes Mal das Konto „bleibt“ als Ziel wählen.</div>` : "",
    !boss && g.ids.some(id => id !== keep && X.appByEtron(id).length) ? `<p class="muted" style="font-size:.85em">Nach dem Zusammenführen in der App beim verlinkten Kunden die etron-Nr. auf ${keep} ändern (das alte Konto gibt es dann nicht mehr).</p>` : ""].join("");
  return `<div class="panel etd-g"><div class="row spread"><div><b>${g.ids.length} Konten</b> <span class="muted">· ${esc(g.why.join(", "))}</span>${g.lvl > 1 ? ` <span class="pill s-Warteliste">${g.lvl === 2 ? "bitte prüfen" : "nur Kontaktdaten gleich"}</span>` : ""}</div>
    <div class="row" style="gap:6px">${term ? `<button class="sm" data-etdcopy="${esc(term)}" title="Kopiert „${esc(term)}“ und öffnet die etron-Kontaktliste: dort mit Strg+V suchen, Konten anhaken, Aktion → Zusammenführen">„${esc(term)}“ kopieren + Kontakte öffnen</button>` : ""}
    ${boss ? `<button class="sm pri" data-etdmerge="${gk}" ${block || D.merging || D.busy ? "disabled" : ""} title="${esc(block || "Kontakte in etron zusammenführen: das Konto „bleibt“ bleibt, die angehakten anderen löscht etron, alle Belege wandern mit")}">${D.merging === gk ? "Führe zusammen …" : `Zusammenführen (${wIds.length})`}</button>` : ""}
    <button class="sm" data-etdhide="${hideKey(g.ids)}">${hid ? "Wieder anzeigen" : "Kein Doppel"}</button></div></div>
    <div class="tablebox"><table><thead><tr>${boss ? "<th>Auswahl</th>" : ""}<th>Name</th><th>Referenz (Cardmarket)</th><th>Telefon</th><th>Adresse</th><th>E-Mail</th><th>angelegt</th><th title="Aufträge / Rechnungen / Kassenbelege">Auftr. / Rechn. / Kasse</th><th>in der App</th><th>etron-Nr.</th></tr></thead><tbody>${rows}</tbody></table></div>${warn}</div>`;
}

export function renderEtKunden(app, X) {
  const { esc } = X;
  if (!X.etronOn()) { app.innerHTML = `<div class="panel"><h1>Doppelte Kunden in etron</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; X.extCheck().then(v => v && X.rerender()); return; }
  const hid = hidden(X), q = norm(D.q);
  const all = D.list ? groupPairs(D.pairs, D.lvl).sort((a, b) => a.lvl - b.lvl || nameKey(nameOf(D.byId.get(a.ids[0]) || {})).localeCompare(nameKey(nameOf(D.byId.get(b.ids[0]) || {})), "de")) : [];
  const match = g => !q || g.ids.some(id => { const p = D.byId.get(id) || {}; return norm(nameOf(p) + " " + (p.ref || "") + " " + (p.email || "")).includes(q) || String(id) === D.q.trim(); });
  const vis = all.filter(g => match(g) && (D.showHidden ? hid.has(hideKey(g.ids)) : !hid.has(hideKey(g.ids))));
  const nHid = all.filter(g => hid.has(hideKey(g.ids))).length;
  app.innerHTML = `<div class="panel"><h1>Doppelte Kunden in etron</h1>
    <p class="sub">Findet Kunden, die in etron mehrfach angelegt sind, z. B. „Muster Max“ (aus dem alten etron) und „Max Muster“ (neu, mit Cardmarket-Name in „Referenz“). Zusammenführen machst du in etron oder (nur Tommy) direkt hier mit „Zusammenführen“.</p>
    <details class="note" id="etd-help" ${D.help ? "open" : ""}><summary>So führst du in etron zusammen</summary><ol><li>Bei der Gruppe auf „… kopieren + Kontakte öffnen“ klicken. Die etron-Kontaktliste geht auf.</li><li>In der Suche mit Strg+V einfügen, die Konten der Gruppe anhaken, dann Aktion → Zusammenführen.</li><li>Als Ziel das Konto mit „bleibt“ wählen (mit Cardmarket-Name, sonst das neue Konto). „altes etron“ = Referenz IMPORT_EWIN_NO_… aus dem alten etron. etron hängt alle Aufträge, Rechnungen und Kassenbelege um und löscht danach die anderen Konten.</li><li>Hier „↻ Neu aus etron laden“: erledigte Gruppen verschwinden.</li></ol>
      <p>Schneller (nur Tommy): bei der Gruppe „bleibt“ und „mit“ prüfen, dann „Zusammenführen“. Die App ruft denselben etron-Assistenten auf, schreibt eine Notiz ins bleibende Konto, leert eine übernommene IMPORT-Referenz und hängt Kunden in der App um. Den Namen prüfst du selbst.</p>
      <p class="muted">„sicher“ = gleiche Namensteile in beliebiger Reihenfolge, gleiche Referenz, oder ähnlicher Name mit gleicher E-Mail/Telefon. Gleicher Nachname mit anderem Vornamen ist kein Doppel. Firmen, Lieferanten, Lieferadressen und Mitarbeiter sind nicht dabei.</p></details>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0"><button class="sm pri" id="etd-load" ${D.busy || D.merging ? "disabled" : ""}>${D.list ? "↻ Neu aus etron laden" : "Kunden aus etron laden"}</button>
      ${D.busy ? `<span class="muted">${esc(D.busy)}</span> <button class="sm" id="etd-stop">Stopp</button>` : ""}
      ${D.list ? `<input id="etd-q" class="search" placeholder="Suchen (Name, Referenz, E-Mail, etron-Nr.)" value="${esc(D.q)}" style="min-width:260px">
      ${LEVELS.map(([v, t], i) => `<label class="row" style="gap:4px"><input type="radio" name="etd-lvl" value="${i + 1}" ${D.lvl === i + 1 ? "checked" : ""}> ${t}</label>`).join("")}
      <label class="row muted" style="gap:4px"><input type="checkbox" id="etd-hid" ${D.showHidden ? "checked" : ""}> ausgeblendete zeigen (${nHid})</label>` : ""}</div>
    ${D.err ? `<div class="note bad">${esc(D.err)}</div>` : ""}${D.cntMiss?.length ? `<div class="note">Nicht gezählt (keine Leserechte): ${esc(D.cntMiss.join(", "))}.</div>` : ""}
    ${D.list ? `<p class="muted">${D.list.length} Kunden gelesen · ${all.length} Gruppen${nHid ? `, ${nHid} als „Kein Doppel“ ausgeblendet` : ""} · angezeigt ${vis.length}</p>` : `<p class="muted">Lädt alle Kunden (Name, Referenz, Telefon, E-Mail) aus etron und sucht doppelte Konten. Nichts wird gespeichert oder geändert.</p>`}</div>
    ${vis.slice(0, 150).map(g => groupHtml(g, X, D.showHidden)).join("")}${vis.length > 150 ? `<p class="muted">${vis.length - 150} weitere Gruppen, bitte Suche nutzen oder erst diese abarbeiten.</p>` : ""}`;
  const $ = s => app.querySelector(s);
  const L = $("#etd-load"); if (L) L.onclick = async () => { D.err = ""; D.stop = false; D.busy = "Verbinde mit etron …"; X.rerender();
    try { await load(X); } catch (e) { D.err = String(e.message || e); X.dlog("ERROR", "Doppelte Kunden laden: " + D.err); } finally { D.busy = ""; X.rerender(); } };
  const HD = $("#etd-help"); if (HD) HD.ontoggle = () => { D.help = HD.open; };
  const S = $("#etd-stop"); if (S) S.onclick = () => { D.stop = true; };
  const Q = $("#etd-q"); if (Q) Q.oninput = e => { D.q = e.target.value; clearTimeout(D.qt); D.qt = setTimeout(() => { X.rerender(); const n = app.querySelector("#etd-q"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
  app.querySelectorAll('input[name="etd-lvl"]').forEach(r => r.onchange = e => { D.lvl = +e.target.value; X.rerender(); });
  const H = $("#etd-hid"); if (H) H.onchange = e => { D.showHidden = e.target.checked; X.rerender(); };
  const grp = k => all.find(g => hideKey(g.ids) === k);
  app.querySelectorAll("[data-etdkeep]").forEach(r => r.onchange = () => { const [k, id] = r.dataset.etdkeep.split("|"), g = grp(k); if (!g) return; const s = selOf(g); s.keep = +id; s.with.add(+id); X.rerender(); });
  app.querySelectorAll("[data-etdwith]").forEach(r => r.onchange = () => { const [k, id] = r.dataset.etdwith.split("|"), g = grp(k); if (!g) return; const s = selOf(g); r.checked ? s.with.add(+id) : s.with.delete(+id); X.rerender(); });
  app.querySelectorAll("[data-etdmerge]").forEach(b => b.onclick = async () => { const k = b.dataset.etdmerge, g = grp(k); if (!g || D.merging || D.busy || !X.isBoss()) return; const s = selOf(g), ids = g.ids.filter(id => s.with.has(id));
    if (mergeBlock(ids, s.keep, D.byId)) return; const kp = D.byId.get(s.keep) || {}, del = ids.filter(id => id !== s.keep);
    const rs = [...new Map(ids.map(id => String(D.byId.get(id)?.ref || "").trim()).filter(r => cmRef(r)).map(r => [cmRef(r), r])).values()], ra = refAfter(ids, s.keep, D.byId);
    const ci = cmIds(ids, D.byId), tr = ci.length > 1 ? traits(ci, D.byId) : null;
    const msg = `${rs.length > 1 ? `ACHTUNG: verschiedene Referenzen (${rs.join(", ")}). Danach steht nur „${ra}“ im Konto, die anderen gehen verloren.\n${tr ? `Merkmale: ${trText(tr)} → ${verdict(tr)}.\n` : ""}\n` : ""}In etron zusammenführen?\n\nBLEIBT: ${nameOf(kp)} (Nr. ${s.keep})${cmRef(kp.ref) ? ", Cardmarket: " + kp.ref : ""}\n\nWird GELÖSCHT, Aufträge/Rechnungen/Kassenbelege wandern zum Konto oben:\n${del.map(id => "• " + nameOf(D.byId.get(id) || {}) + " (Nr. " + id + ")").join("\n")}\n\nDas lässt sich nicht rückgängig machen.`;
    if (!window.confirm(msg)) return;
    D.merging = k; D.err = ""; X.rerender();
    try { const r = await mergeNow(X, ids, s.keep); delete D.sel[k]; X.toast(`Zusammengeführt: ${del.length} Konto${del.length > 1 ? "en" : ""} in Nr. ${s.keep}${r.moved ? `, ${r.moved} App-Kunde(n) umgehängt` : ""}.${r.warn.length ? " Achtung: " + r.warn.join("; ") : ""}`, r.warn.length ? 9000 : 5000); }
    catch (e) { D.err = "Zusammenführen ging nicht: " + String(e.message || e); X.dlog("ERROR", "Doppelte Kunden zusammenführen: " + String(e.message || e).slice(0, 300)); }
    finally { D.merging = ""; X.rerender(); } });
  app.querySelectorAll("[data-etdhide]").forEach(b => b.onclick = () => { const s = hidden(X), k = b.dataset.etdhide; s.has(k) ? s.delete(k) : s.add(k); setHidden(X, s); X.rerender(); });
  app.querySelectorAll("[data-etdcopy]").forEach(b => b.onclick = async () => { const t = b.dataset.etdcopy; try { await navigator.clipboard.writeText(t); X.toast(`„${t}“ kopiert. In der etron-Suche Strg+V drücken.`, 5000); } catch (e) { X.toast(`Kopieren ging nicht. Suchbegriff: ${t}`, 6000); }
    const u = listUrl(); if (u) window.open(u, "_blank", "noopener"); });
}
