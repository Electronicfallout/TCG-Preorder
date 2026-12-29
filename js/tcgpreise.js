// TCG-Preise (Tommy, 29.12.2026): eigene VK mit Cardmarket vergleichen, je Set (mit freier Menge) und für Ladenhüter.
// - Verglichen wird mit gewerblichen Händlern aus ÖSTERREICH, zuerst den Powersellern; Deutschland nur, wenn es in Österreich zu wenige gibt.
// - Der EK ist keine Untergrenze („wenn wir was loswerden wollen weil zu viel da ist gehen wir auch ins Minus“). Das Minus wird je Stück und gesamt gezeigt,
//   der Vorschlag richtet sich immer nach dem Markt; ein einzelner Ausreißer nach unten zählt nicht.
// - Preise ändert nur Tommy (PIN) auf Klick. Der Hersteller-Link wird NUR geprüft und angezeigt, nie geschrieben (Fehler im Fremd-Sync, 24.12.).
//   Die Zuordnung Artikel ↔ Cardmarket-Produkt liegt deshalb in der App (config „tcgpreise“), nicht in etron.
// - Cardmarket wird hier nur gelesen. Es werden keine Kundendaten gelesen: nur Artikel, Mengen, Preise.
import { cmApi, competitors, floorHalf, etRows, linkKind, loadSales, ownUser, parseCmName, parsePrice, overstock, stockRows, verLess, writeVk } from "./cardmarket.js";
import { extFile, work } from "./stockauto.js";
import { TCG, tcgType } from "./tcg.js";

export const TP_EXT = "1.67";
// Spiel → Cardmarket-Spielnummer und Suchwörter für etron (der genaue Abgleich folgt über TCG.name)
const GAMES = { magic: [1, ["MTG", "Magic"]], pokemon: [6, ["PKM", "Pok"]], onepiece: [18, ["One Piece"]], yugioh: [3, ["YGO", "Yu-Gi-Oh", "Yugioh"]], lorcana: [19, ["Lorcana"]], riftbound: [22, ["Riftbound"]],
  fab: [16, ["Flesh", "FAB"]], swu: [21, ["Star Wars", "SWU"]], digimon: [17, ["Digimon"]], gundam: [24, ["Gundam"]], sorcery: [25, ["Sorcery"]] };
const LANG = { EN: 1, DE: 3, JP: 7, FR: 2, IT: 5, ES: 4 };
const DAY = 864e5, r2 = v => Math.round(v * 100) / 100;

// ---------- reine Helfer (ohne etron/Cardmarket testbar)
export const gameOf = name => TCG.find(g => GAMES[g.k] && g.name.test(name) && !(g.not && g.not.test(name)))?.k || "";
export function artLang(name) { const n = String(name || ""), m = n.match(/(?:^|[\s(\-–])(EN|DE|JP|FR|IT|ES|ENG|GER|DEU|JPN)\s*\)?\s*$/) || n.match(/\s[-–]\s(EN|DE|JP)\s/); // auch „Blitz Deck - EN Heavy Hitters“
  return m ? ({ ENG: "EN", GER: "DE", DEU: "DE", JPN: "JP" }[m[1]] || m[1]) : ""; }
// Produktart, gleich für etron- und Cardmarket-Namen; nur gleiche Arten werden einander vorgeschlagen
export function kind(name) {
  const s = String(name || "").toLowerCase();
  if (/\bcase\b/.test(s)) return "case";
  if (/pre-?\s?release|pre-?rift/.test(s)) return "pre";
  if (/secret lair/.test(s) && /bundle/.test(s)) return "slbundle";
  if (/gift bundle/.test(s)) return "gift"; if (/bundle|fat pack/.test(s)) return "bundle"; if (/draft night/.test(s)) return "draftnight";
  if (/deck set/.test(s)) return "deckset"; if (/double pack/.test(s)) return /display/.test(s) ? "double-display" : "double";
  const disp = /display|booster box/.test(s), prem = /premium|collector'?s edition/.test(s);
  if (/commander/.test(s) && /deck/.test(s) && !/booster/.test(s)) return disp ? "cmd-display" : prem ? "cmd-premium" : "cmd";
  if (/\bdecks?\b|blitz/.test(s) && !/booster/.test(s)) return disp ? "deck-display" : "deck";
  if (/booster|mastery pack/.test(s) || disp) return (/collector/.test(s) ? "collector-" : /jumpstart/.test(s) ? "jump-" : /\bset booster/.test(s) ? "set-" : /\bdraft booster/.test(s) ? "draft-" : /sleeved/.test(s) ? "sleeved-" : "") + (disp ? "display" : "booster");
  if (/vault/.test(s)) return "vault"; if (/trove/.test(s)) return "trove"; if (/elite trainer/.test(s)) return "etb";
  return "";
}
const STOP = new Set("mtg magic the gathering pkm pokemon tcg card game one piece ygo yugioh yu gi oh flesh and blood fab disney lorcana riftbound league of legends star wars unlimited swu digimon gundam sorcery contested realm booster boosters pack packs display displays box deck decks commander bundle fat prerelease pre release play en de jp fr it es eng ger deu version v a an for collector premium edition structure starter kit cards".split(" "));
export function tokens(name) {
  const s = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(\s*\d+\s*(x\s*)?(er|packs?|boosters?|stk\.?|cards?|decks?)?\s*\)/g, " ").replace(/['’]/g, "");
  return [...new Set(s.split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t)))];
}
const FOREIGN = /non-english|japanese|\(ocg\)|asia region|chinese|korean|simplified|\((french|german|italian|spanish|portuguese)\)|pre-errata/i;
export const setCode = name => { const m = String(name || "").match(/\b(OP|EB|PRB|ST|GD)-?\s?(\d{2})\b/); return m ? m[1] + m[2] : ""; };
// One Piece/Gundam: etron nennt den Set-Code (OP-14), Cardmarket den Set-Namen. codes = [[Code, idEdition, Anzahl Karten]] aus den Einzelkarten
function byCode(name, prods, codes) {
  const c = setCode(name), k = kind(name), jp = artLang(name) === "JP"; if (!c || !k) return []; const E = new Map(codes.filter(x => x[0] === c).map(x => [x[1], x[2]]));
  const L = prods.filter(p => E.has(p.exp) && (p.k ??= kind(p.name)) === k && (jp || !FOREIGN.test(p.name)) && !/deck pack|bonus pack|assemble/i.test(p.name)).map(p => ({ p, s: E.get(p.exp) })).sort((a, b) => b.s - a.s);
  return L.length && L[0].s >= 5 ? L.map((x, i) => ({ ...x, sure: i === 0 && (!L[1] || L[1].s < x.s * .6) })) : [];
}
// Cardmarket-Produkt zum etron-Namen vorschlagen: gleiche Art, möglichst gleiche Wörter. Nie automatisch gültig, Tommy bestätigt.
export function suggest(name, prods, n = 1, codes = null) {
  if (codes) { const L = byCode(name, prods, codes); if (L.length) return L.slice(0, n); }
  const k = kind(name), T = tokens(name), jp = artLang(name) === "JP"; if (!T.length) return [];
  const out = []; for (const p of prods) {
    if ((p.k ??= kind(p.name)) !== k || (!jp && FOREIGN.test(p.name))) continue; const P = (p.t ??= tokens(p.name)); if (!P.length) continue;
    const hit = P.filter(t => T.includes(t)).length; if (!hit) continue; const s = 2 * hit / (P.length + T.length); if (s >= .7) out.push({ p, s }); }
  out.sort((a, b) => b.s - a.s || a.p.name.length - b.p.name.length);
  return out.slice(0, n).map((x, i) => ({ ...x, sure: i === 0 && x.s >= .95 && !(out[1] && out[1].s >= .95) }));
}
// Freie Suche im Katalog (Auswahl von Hand)
export const search = (q, prods) => { const T = String(q || "").toLowerCase().split(/\s+/).filter(Boolean); if (!T.length) return [];
  const all = prods.filter(p => { const s = p.name.toLowerCase(); return T.every(t => s.includes(t)); }); if (all.length) return all.slice(0, 12);
  const L = T.filter(t => t.length > 2), min = Math.max(1, Math.ceil(L.length / 2)); if (!L.length) return []; // kein voller Treffer: ähnlichste Namen, mindestens die Hälfte der Wörter
  return prods.map(p => { const s = p.name.toLowerCase(); return [p, L.filter(t => s.includes(t)).length]; }).filter(x => x[1] >= min).sort((a, b) => b[1] - a[1] || a[0].name.length - b[0].name.length).slice(0, 12).map(x => x[0]); };

// Hersteller-Link: exakter englischer Cardmarket-Name, Sealed mit ;DE/;EN, Zubehör ohne Sprache, Zubehör mit Magic-Motiv (Edition ≠ 0) nie verlinken
// p = zugeordnetes Produkt, known = Name gibt es im Katalog? → { st: "ok"|"fehlt"|"falsch"|"motiv"|"offen", why, want }
export function linkCheck(link, name, p, known) {
  const kd = linkKind(link), cur = parseCmName(link), acc = !!p?.acc, lang = acc ? "" : artLang(name);
  if (p && acc && p.exp) return kd === "leer" ? { st: "motiv", why: "Motiv-Zubehör: absichtlich ohne Link (Sync zählt falsche Mengen)", want: "" } : { st: "falsch", why: "Motiv-Zubehör darf derzeit keinen Link haben (Sync zählt falsche Mengen)", want: "" };
  const noLang = p && !acc && !lang, want = p && !noLang ? p.name + (lang ? ";" + lang : "") : "", w = noLang ? "Sprache im Artikelnamen fehlt" : "";
  if (kd === "leer") return { st: "fehlt", why: "Hersteller-Link ist leer" + (!p ? ", erst das Cardmarket-Produkt zuordnen" : w ? ". " + w : ""), want };
  if (kd === "link") return { st: "falsch", why: "Webadresse statt Cardmarket-Name", want };
  if (!p) return known?.(cur.name) === false ? { st: "falsch", why: "Diesen Namen gibt es auf Cardmarket nicht", want } : { st: "offen", why: "Erst das Cardmarket-Produkt zuordnen", want };
  if (cur.name !== p.name) return { st: "falsch", why: known?.(cur.name) === false ? "Diesen Namen gibt es auf Cardmarket nicht" : "Zeigt auf ein anderes Cardmarket-Produkt", want };
  if (acc) return cur.lang ? { st: "falsch", why: "Zubehör gehört ohne Sprache", want } : { st: "ok", why: "", want };
  if (!cur.lang) return { st: "falsch", why: "Sprache am Ende fehlt (;DE oder ;EN)", want };
  if (lang && cur.lang !== lang) return { st: "falsch", why: `Sprache passt nicht zum Artikel (${lang})`, want };
  return lang ? { st: "ok", why: "", want } : { st: "offen", why: w, want };
}

// Vergleichsgruppe: Powerseller AT (ab 2), sonst alle Gewerblichen AT (ab 2), sonst mit Deutschland aufgefüllt. at/de = competitors()
export function refGroup(at, de = []) {
  const P = at.filter(c => c.power); let L = P, src = "Powerseller AT";
  if (P.length < 2) { L = at; src = "Händler AT"; } if (at.length < 2) { L = [...at, ...de].sort((a, b) => a.price - b.price); src = at.length ? "AT + DE" : "nur DE"; }
  if (!L.length) return { src: "", list: [], base: null, odd: null };
  const odd = L.length > 1 && L[0].price < L[1].price * .75 ? L[0] : null; // einzelner Ausreißer nach unten
  return { src, list: L.slice(0, 3), base: (odd ? L[1] : L[0]).price, odd, one: L.length === 1, other: P.length >= 2 ? at.find(c => !c.power && c.price < (odd ? L[1] : L[0]).price - .004) || null : null }; // other = günstigerer Händler AT ohne Powerseller-Status, nur Anzeige
}
// mode „set“: Preis am Markt halten (zu günstig → hinauf, über Markt → hinunter). mode „alt“: loswerden → auf den günstigsten Vergleichspreis, nie darunter hinaus
export function verdict(vk, ekG, g, mode, pc = 10) {
  if (!g || g.base == null) return { st: "none", price: null };
  const t = floorHalf(g.base); let st = "ok", price = null;
  if (mode === "alt") { if (vk > t + .004) { st = "high"; price = t; } else st = "cheap"; }
  else { const up = floorHalf(g.base - .01); if (vk < up - .004) { st = "low"; price = up; } else if (vk > g.base * (1 + pc / 100) + .004) { st = "high"; price = t; } }
  return { st, price, minus: price != null && ekG > 0 && price < ekG - .004 ? r2(ekG - price) : 0 };
}
// Freie Menge: Lager + bestätigter Zulauf, sonst von Hand eingetragene fixe Menge (nur solange nichts lagert), minus offene Kundenaufträge und App-Zuteilungen ohne Auftrag
export function freeOf({ qty, inc, out, app = 0, fix = 0 }) {
  const have = Math.max(0, qty), hand = fix > 0 && have === 0 && inc < fix, total = hand ? fix : have + inc; return { total, sold: out + app, free: total - out - app, hand, known: total > 0 };
}
// Set-Name je Cardmarket-Edition: kürzester Booster-/Display-Name; Commander-Editionen kommen zum Hauptset
export function setLabels(prods) {
  const by = new Map(); for (const p of prods) if (p.exp) { if (!by.has(p.exp)) by.set(p.exp, { L: [], d: "" }); const e = by.get(p.exp); e.L.push(p.name); if (p.added > e.d) e.d = p.added; }
  const lab = new Map(), rest = [];
  for (const [id, e] of by) { const b = e.L.filter(n => /\bbooster\b/i.test(n) && !/case\b/i.test(n)).map(n => n.replace(/\s*\([^)]*\)/g, "").replace(/[\s:–-]*\b((play|collector|set|draft|sleeved|jumpstart)\s+)?booster\b.*$/i, "").trim()).filter(Boolean).sort((a, c) => a.length - c.length)[0]; if (b) lab.set(id, b); else rest.push([id, e]); }
  const names = [...new Set(lab.values())].filter(n => n.length > 4).sort((a, b) => b.length - a.length);
  for (const [id, e] of rest) { const n = e.L[0].replace(/^Commander:\s*/i, ""); lab.set(id, names.find(x => n.toLowerCase().startsWith(x.toLowerCase())) || n.split(": ")[0]); }
  const date = new Map(); for (const [id, e] of by) { const l = lab.get(id); if (!(date.get(l) > e.d)) date.set(l, e.d); }
  return { lab, date };
}

// ---------- Zustand
const T = { tab: "set", game: "magic", set: "", f: "all", q: "", pc: 10, rows: {}, old: null, cat: {}, off: {}, vkIn: {}, open: "", find: {}, confirm: null, busy: "", err: "", stop: false, own: null, msg: {}, trunc: {}, query: false };
const cfg = X => { const c = X.config()?.tcgpreise || {}; return { map: c.map || {}, fix: c.fix || {} }; };
const eur = v => v == null || isNaN(v) ? "–" : (+v).toLocaleString("de-AT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const num = v => (+v || 0).toLocaleString("de-AT", { maximumFractionDigits: 1 });
const ekOf = r => r.ek * (1 + r.vat);
const extOld = X => { const v = X.extVer(); return !!v && v !== "true" && verLess(v, TP_EXT); };

// Katalog und Preise eines Spiels („acc“ = Zubehör), einmal je Sitzung
async function loadCat(X, k) {
  if (T.cat[k]) return T.cat[k];
  const acc = k === "acc", game = acc ? 1 : GAMES[k][0], cat = (await extFile(X, { what: acc ? "zubehoer" : "nonsingles", game })).b64;
  let price = null, warn = ""; try { price = (await extFile(X, { what: acc ? "zubpreise" : "spielpreise", game })).b64; } catch (e) { warn = "Preisliste nicht ladbar: " + (e.message || e); }
  let codes = null; if (k === "onepiece" || k === "gundam") try { codes = await work("codes", { b64: (await extFile(X, { what: "singles", game })).b64 }); } catch (e) { X.dlog("WARN", "TCG-Preise: Set-Codes nicht ladbar: " + (e.message || e)); }
  const r = await work("tcg", { cat, price }); if (!r.rows.length) throw new Error("Cardmarket-Katalog ist leer");
  const prods = r.rows.map(a => ({ id: a[0], name: a[1], cat: a[2], exp: a[3], added: a[4], low: a[5], trend: a[6], acc, game: k }));
  const byName = new Map(); for (const p of prods) byName.set(p.name, byName.has(p.name) ? null : p); // null = mehrdeutig
  return T.cat[k] = { prods, at: r.at, warn, codes, byName, byId: new Map(prods.map(p => [p.id, p])), ...(acc ? {} : setLabels(prods)) };
}
const isAcc = r => r.type === "Zubehör";
const catOf = r => T.cat[isAcc(r) ? "acc" : r.game];
// Zuordnung: gespeichert > exakter Hersteller-Link > Vorschlag (unbestätigt)
function assign(X, r) {
  const c = catOf(r), m = cfg(X).map; r.p = null; r.sug = null; if (!c) return;
  const s = m[r.tmpl]; if (s && c.byId.has(+s)) { r.p = c.byId.get(+s); return; }
  if (r.kind === "name") { const p = c.byName.get(parseCmName(r.link).name); if (p) { r.p = p; return; } }
  r.sug = suggest(r.name, c.prods, 1, c.codes)[0] || null;
}
const langOf = r => artLang(r.name) || (r.kind === "name" ? parseCmName(r.link).lang || "" : "");
const noLang = r => !!r.p && !r.p.acc && !LANG[langOf(r)]; // Sealed ohne erkennbare Sprache: Angebote aller Sprachen gemischt → kein Preisvorschlag
const prod = r => r.p || r.sug?.p || null;
const known = r => n => { const c = catOf(r); return c ? c.byName.has(n) : undefined; };

async function loadGame(X) {
  const k = T.game, g = TCG.find(x => x.k === k), W = GAMES[k][1], say = t => { T.busy = t; X.rerender(); };
  say("Cardmarket-Katalog und Preise laden …"); await loadCat(X, k);
  say("Artikel aus etron laden …");
  const F = ["incoming_qty", "outgoing_qty", "is_published", "allow_out_of_stock_order"], or = W.slice(1).map(() => "|"), fix = cfg(X).fix;
  const L = await etRows(X, [...or, ...W.map(w => ["name", "ilike", w])], F, 8000);
  T.trunc[k] = L.length >= 8000;
  T.rows[k] = L.map(r => ({ ...r, game: k, type: tcgType(r.name), inc: +r.raw.incoming_qty || 0, out: +r.raw.outgoing_qty || 0, web: !!r.raw.is_published, pre: !!r.raw.allow_out_of_stock_order, raw: null }))
    .filter(r => g.name.test(r.name) && !(g.not && g.not.test(r.name)) && !isAcc(r) && (r.qty > 0 || r.inc > 0 || r.out > 0 || fix[r.tmpl] || (r.web && r.pre)));
  for (const r of T.rows[k]) assign(X, r);
}
async function loadOld(X) {
  const say = t => { T.busy = t; X.rerender(); };
  say("Lagernde Artikel aus etron laden …"); const S0 = await stockRows(X); T.trunc.alt = S0.length >= 8000; const L = S0.map(r => ({ ...r, raw: null, type: tcgType(r.name), game: gameOf(r.name) })).filter(r => r.game || isAcc(r));
  const S = await loadSales(X, L.map(r => r.id), say), now = Date.now();
  const O = L.map(r => { const s = overstock(r.qty, S.get(r.id), now, r.created), young = r.created && now - +new Date(r.created) < 91 * DAY; return { ...r, s, dead: s.s3 <= 0 && !young }; }).filter(r => r.dead || r.s.over);
  const need = [...new Set(O.map(r => isAcc(r) ? "acc" : r.game))]; T.catErr = [];
  for (const [i, k] of need.entries()) { say(`Cardmarket-Kataloge laden … ${i + 1}/${need.length}`); try { await loadCat(X, k); } catch (e) { T.catErr.push(`${k === "acc" ? "Zubehör" : gname(k)}: ${e.message || e}`); } }
  for (const r of O) assign(X, r); O.sort((a, b) => ekOf(b) * b.qty - ekOf(a) * a.qty); T.old = O;
}
const gname = k => TCG.find(g => g.k === k)?.n || k;

// Angebote: erst Österreich; Deutschland nur, wenn weniger als 2 gewerbliche Händler aus Österreich
async function offers(X, r) {
  const p = r.p, key = r.id; if (!p) return; T.off[key] = { busy: true }; X.rerender();
  try {
    if (T.own == null) { T.own = await ownUser(X); if (!T.own) { T.own = null; throw new Error("Eigenes Cardmarket-Konto nicht lesbar. Ohne den Namen würde euer eigenes Angebot mitzählen."); } }
    const lang = p.acc ? 0 : LANG[langOf(r)] || 0, read = async cid => { const all = []; for (let start = 0; start < 300; start += 100) { const { data } = await cmApi(X, "articles/" + p.id, { userType: "commercial", sellerCountry: cid, idLanguage: lang || undefined, start, maxResults: 100 });
      const a = [].concat(data?.article || []).filter(Boolean); all.push(...a); if (a.length < 100) break; } return competitors(all, T.own); };
    const at = await read(1), de = at.length < 2 ? await read(7) : []; T.off[key] = { at, de, g: refGroup(at, de), t: Date.now(), pid: p.id };
  } catch (e) { T.off[key] = { err: e.message || String(e) }; }
  X.rerender();
}
async function offersAll(X, L) {
  T.stop = false; T.query = true; let bad = 0; for (const [i, r] of L.entries()) { if (T.stop || !X.isPage()) break; T.busy = `Händler abfragen … ${i + 1}/${L.length}`; await offers(X, r); if (T.off[r.id]?.err) { if (++bad >= 2) { T.err = "Abgebrochen: " + T.off[r.id].err; break; } } else bad = 0; }
  T.busy = ""; T.query = false; X.rerender();
}
const offOf = r => { const o = T.off[r.id]; return o && o.pid && o.pid !== r.p?.id ? null : o; };
const verd = (r, mode) => { const o = offOf(r); if (o?.g && noLang(r)) return { st: "nolang", price: null, minus: 0 }; return o?.g ? verdict(r.vk, ekOf(r), o.g, mode, T.pc) : null; };
// Vorläufige Einschätzung aus der Europa-Preisdatei (ohne Sprache/Land), solange Österreich nicht abgefragt ist
const rough = r => { const p = prod(r); if (!p || !(p.low > 0)) return ""; return r.vk < floorHalf(p.low - .01) - .004 ? "low" : p.trend > 0 && r.vk > p.trend * (1 + T.pc / 100) ? "high" : "ok"; };
const stateOf = (r, mode) => verd(r, mode)?.st || rough(r);

// ---------- Anzeige
const PILL = { low: ["bad", "zu günstig"], high: ["warn", "über Markt"], ok: ["ok", "passt"], cheap: ["ok", "schon günstig"], none: ["", "keine Händler"], nolang: ["", "Sprache unklar"] };
const pill = (c, t, title) => `<span class="pill tp-${c || "grey"}"${title ? ` title="${title}"` : ""}>${t}</span>`;
const LK = { ok: ["ok", "Link passt"], fehlt: ["bad", "Link fehlt"], falsch: ["bad", "Link falsch"], motiv: ["grey", "ohne Link"], offen: ["grey", "Link offen"] };
const lk = r => { const l = linkCheck(r.link, r.name, r.p, known(r)); return !r.p && isAcc(r) && l.st === "fehlt" ? { ...l, st: "offen" } : l; }; // Zubehör kann absichtlich leer sein (Magic-Motiv), erst zuordnen
function artCell(r, X) {
  const s = X.esc, p = prod(r), open = T.open === String(r.id), hits = open ? search(T.find[r.id] ?? "", catOf(r)?.prods || []) : [];
  return `<td><b>${s(r.name)}</b>${r.web === false ? ` <span class="muted">· nicht im Webshop</span>` : ""}<div class="muted tp-sm">${p ? `CM: <a target="_blank" rel="noopener" href="https://www.cardmarket.com/de/Magic/Products?idProduct=${p.id}">${s(p.name)}</a>` : "Kein Cardmarket-Produkt gefunden"}
    ${r.p ? "" : p ? ` <button class="sm" data-tpok="${r.id}">Stimmt</button>` : ""} <button class="sm" data-tpfind="${r.id}">${open ? "Schließen" : r.p ? "ändern" : "suchen"}</button></div>
    ${open ? `<div class="tp-find"><input id="tp-find-${r.id}" data-tpq="${r.id}" value="${s(T.find[r.id] ?? "")}" placeholder="Name auf Cardmarket (englisch)">${hits.map(h => `<button class="sm" data-tppick="${r.id}:${h.id}">${s(h.name)}</button>`).join("")}</div>` : ""}</td>`;
}
function linkCell(r, X) { const l = lk(r), s = X.esc; return `<td>${pill(...LK[l.st], s(l.why))}${l.st === "ok" || l.st === "motiv" ? "" : `<div class="muted tp-sm">${s(l.why)}${l.want && l.st !== "offen" ? `<br>Richtig: <span class="mono">${s(l.want)}</span>` : ""}</div>`}</td>`; }
function dealerCell(r, X) {
  const o = offOf(r), s = X.esc; if (!r.p) return `<td class="muted">erst zuordnen</td>`; if (o?.busy) return `<td class="muted">lese Angebote …</td>`; if (o?.err) return `<td><span class="bad">${s(o.err)}</span> <button class="sm" data-tpoff="${r.id}">Nochmal</button></td>`;
  if (!o) return `<td><button class="sm" data-tpoff="${r.id}" ${T.busy ? "disabled" : ""}>Österreich prüfen</button></td>`; const g = o.g; if (!g.list.length) return `<td class="muted">Kein gewerblicher Händler aus AT/DE</td>`;
  return `<td>${g.list.map(c => `<div class="nowrap">${eur(c.price)} <span class="muted tp-sm">${s(c.seller)}${c.country && c.country !== "AT" ? " · " + s(c.country) : ""}${c.power ? " · Power" : ""}${g.odd === c ? " · Ausreißer, zählt nicht" : ""}</span></div>`).join("")}${g.other ? `<div class="muted tp-sm">günstiger ohne Powerseller: ${eur(g.other.price)} ${s(g.other.seller)}</div>` : ""}<div class="muted tp-sm">${g.src}${g.one ? ", nur 1 Händler" : ""} · ${new Date(o.t).toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" })} <button class="sm" data-tpoff="${r.id}" title="Neu abfragen" ${T.busy ? "disabled" : ""}>↻</button></div></td>`;
}
function vkCell(r, X, mode) {
  const v = verd(r, mode), ekG = ekOf(r), s = X.esc, m = T.msg[r.id], cf = T.confirm?.id === r.id ? T.confirm : null, out = [];
  if (m) out.push(`<div class="${m.bad ? "bad" : "ok"}">${s(m.t)}</div>`);
  const loss = price => ekG > 0 && price < ekG - .004 ? `<div class="bad tp-sm"><b>${eur(ekG - price)} Minus je Stück</b>${r.qty > 0 || r.inc > 0 ? `, ${eur((ekG - price) * (Math.max(0, r.qty) + (r.inc || 0)))} bei ${num(Math.max(0, r.qty) + (r.inc || 0))} Stück` : ""}</div>` : "";
  if (cf) return `<td><div class="tp-ask"><b>${eur(r.vk)} auf ${eur(cf.price)} ändern?</b><div class="tp-sm">Gilt für Laden, Webshop und Cardmarket.</div>${loss(cf.price)}<div class="row" style="gap:4px;margin-top:6px"><input id="tp-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="PIN" style="width:76px"><button class="sm pri" data-tpyes="${r.id}">Ja, ändern</button><button class="sm" data-tpno="1">Abbrechen</button></div></div></td>`;
  if (v?.st === "cheap") out.push(`<div class="tp-sm">Schon so günstig wie die Händler. Eher nicht sichtbar oder kein Bedarf.</div>`);
  if (v?.st === "nolang") out.push(`<div class="muted tp-sm">Sprache fehlt im Artikelnamen, die Händlerpreise mischen alle Sprachen. Darum kein Vorschlag.</div>`);
  if (v?.price != null) { if (!(ekG > 0)) out.push(`<div class="bad tp-sm">EK fehlt in etron, Minus nicht berechenbar</div>`); out.push(loss(v.price)); if (mode === "alt" && r.qty > 0) out.push(`<div class="muted tp-sm">bringt bis zu ${eur(v.price * r.qty)} zurück</div>`); }
  if (v && X.isBoss()) { if (r.net || r.noTax) out.push(`<div class="muted tp-sm">Preis hier gesperrt: Steuer im Artikel prüfen</div>`); else if (v.price != null || T.vkIn[r.id] != null || v.st !== "none") out.unshift(`<div class="row" style="gap:4px"><input id="tp-vk-${r.id}" data-tpvkin="${r.id}" value="${s(T.vkIn[r.id] ?? (v.price ?? r.vk).toFixed(2).replace(".", ","))}" style="width:76px;text-align:right" aria-label="Neuer VK"><button class="sm${v.price != null ? " pri" : ""}" data-tpvk="${r.id}">VK ändern</button></div>`); }
  else if (v?.price != null) out.unshift(`<b>${eur(v.price)}</b>`);
  return `<td>${out.join("")}</td>`;
}
const euCell = r => { const p = prod(r); return `<td class="n">${p?.low ? eur(p.low) : "–"}<div class="muted tp-sm">Trend ${p?.trend ? eur(p.trend) : "–"}</div></td>`; };
const badLink = r => ["fehlt", "falsch"].includes(lk(r).st);

function setsOf(L) { const c = T.cat[T.game], M = new Map(); for (const r of L) { const p = prod(r), n = p ? c.lab.get(p.exp) || "Sonstiges" : "Nicht zugeordnet"; r.set = n; M.set(n, (M.get(n) || 0) + 1); }
  return [...M].map(([n, q]) => ({ n, q, d: n === "Nicht zugeordnet" ? "" : c.date.get(n) || "0" })).sort((a, b) => b.d.localeCompare(a.d)); }
function setView(X) {
  const s = X.esc, all = T.rows[T.game]; if (!all) return { html: `<p class="muted">Lädt alle Artikel dieses Spiels, die lagernd, bestellt, vorbestellt oder im Webshop vorbestellbar sind.</p>`, L: [] };
  const sets = setsOf(all), c = cfg(X); if (T.set !== "*" && !sets.some(x => x.n === T.set)) T.set = sets[0]?.n || "*";
  const inSet = all.filter(r => T.set === "*" || r.set === T.set).filter(r => match(r)), fr = r => r.fr = freeOf({ ...r, app: X.appOpen?.(r.id) || 0, fix: +c.fix[r.tmpl] || 0 }), few = r => r.fr.known && r.fr.free <= r.fr.total / 2;
  inSet.forEach(fr); const T1 = { all: () => true, low: r => stateOf(r, "set") === "low", high: r => stateOf(r, "set") === "high", few, link: badLink }, L = inSet.filter(T1[T.f] || T1.all), o = { low: 0, high: 1 };
  L.sort((a, b) => (o[stateOf(a, "set")] ?? 2) - (o[stateOf(b, "set")] ?? 2) || a.fr.free / (a.fr.total || 1) - b.fr.free / (b.fr.total || 1) || a.name.localeCompare(b.name));
  const cat = T.cat[T.game];
  return { L, html: `<div class="row tp-bar"><select id="tp-set" aria-label="Set">${sets.map(x => `<option value="${s(x.n)}" ${x.n === T.set ? "selected" : ""}>${s(x.n)} (${x.q})</option>`).join("")}<option value="*" ${T.set === "*" ? "selected" : ""}>Alle Sets (${all.length})</option></select>
      <div class="games">${[["all", "Alle"], ["low", "Zu günstig"], ["high", "Über Markt"], ["few", "Knapp"], ["link", "Link prüfen"]].map(([k, t]) => `<button data-tpf="${k}" class="${T.f === k ? "on" : ""}">${t} ${inSet.filter(T1[k]).length}</button>`).join("")}</div>
      <label class="row muted tp-sm">Über Markt ab + <input id="tp-pc" type="number" min="0" max="50" value="${T.pc}"> %</label></div>
    ${T.trunc[T.game] ? `<div class="note bad">Mehr als 8000 Artikel: die Liste ist unvollständig.</div>` : ""}${cat.warn ? `<div class="note bad">${s(cat.warn)}</div>` : ""}
    <div class="tablebox"><table class="tp"><thead><tr><th>Artikel</th><th class="n">Unser VK</th><th>Händler Österreich</th><th class="n">CM Europa ab</th><th>Bewertung</th><th>Noch frei</th><th>Hersteller-Link</th><th>Preis</th></tr></thead><tbody>${L.slice(0, 300).map(r => { const st = stateOf(r, "set"), P = PILL[st], f = r.fr;
      return `<tr>${artCell(r, X)}<td class="n"><b>${eur(r.vk)}</b><div class="muted tp-sm nowrap">EK ${r.ek > 0 ? eur(ekOf(r)) : "–"}</div></td>${dealerCell(r, X)}${euCell(r)}<td>${P ? pill(...P) : ""}${st && !verd(r, "set") ? `<div class="muted tp-sm">vorläufig (Europa)</div>` : ""}</td>
        <td><div class="nowrap ${few(r) ? "bad" : ""}">${f.known ? `${num(f.free)} von ${num(f.total)}` : f.sold ? `${num(f.sold)} verkauft` : "–"}</div>${f.known ? `<div class="bar-meter ${few(r) ? "over" : ""}"><i style="width:${Math.max(0, Math.min(100, f.free / f.total * 100))}%"></i></div>` : ""}${r.qty <= 0 && !(r.inc > 0 && !f.hand) ? `<label class="muted tp-sm">fix <input data-tpfix="${r.id}" id="tp-fix-${r.id}" type="number" min="0" value="${c.fix[r.tmpl] || ""}" placeholder="Menge"></label>` : ""}</td>${linkCell(r, X)}${vkCell(r, X, "set")}</tr>`; }).join("") || `<tr><td colspan="8" class="muted">Nichts in dieser Auswahl.</td></tr>`}</tbody></table></div>${L.length > 300 ? `<p class="muted">${L.length - 300} weitere, bitte Set oder Suche nutzen.</p>` : ""}
    <p class="muted tp-sm">„CM Europa“ ist die tägliche Cardmarket-Preisdatei${cat.at ? ` (Stand ${s(new Date(cat.at).toLocaleString("de-AT", { dateStyle: "short", timeStyle: "short" }))})` : ""}: alle Länder, alle Sprachen, auch Private. Einen Preisvorschlag gibt es erst nach „Österreich prüfen“. Noch frei = Lager und bestätigter Zulauf (oder die von Hand eingetragene fixe Menge) minus offene Kundenaufträge und App-Zuteilungen. Einzelbooster und Displays teilen sich die Ware, die Zahlen gelten also nicht zusätzlich zueinander.</p>` };
}
function oldView(X) {
  const s = X.esc; if (!T.old) return { html: `<p class="muted">Lädt alle lagernden Sammelkarten- und Zubehör-Artikel, die seit 3 Monaten nicht verkauft wurden oder bei denen Überbestand liegt. Es gelten die Kategorien der Seite „Cardmarket“.</p>`, L: [] };
  const all = T.old.filter(match), F = { all: () => true, dead: r => r.dead, over: r => !r.dead, sealed: r => !isAcc(r), acc: isAcc, link: badLink }, L = all.filter(F[T.f] || F.all), wert = L.reduce((n, r) => n + ekOf(r) * r.qty, 0);
  const P = L.map(r => [r, verd(r, "alt")]).filter(x => x[1]?.price != null), back = P.reduce((n, [r, v]) => n + v.price * r.qty, 0), minus = P.reduce((n, [r, v]) => n + v.minus * r.qty, 0);
  return { L, html: `<div class="row tp-bar"><div class="games">${[["all", "Alle"], ["dead", "3 Monate ohne Verkauf"], ["over", "Überbestand"], ["sealed", "Sealed"], ["acc", "Zubehör"], ["link", "Link prüfen"]].map(([k, t]) => `<button data-tpf="${k}" class="${T.f === k ? "on" : ""}">${t} ${all.filter(F[k]).length}</button>`).join("")}</div></div>
    ${T.trunc.alt ? `<div class="note bad">Mehr als 8000 lagernde Artikel: die Liste ist unvollständig.</div>` : ""}${T.catErr?.length ? `<div class="note bad">Katalog nicht ladbar: ${s(T.catErr.join(" · "))}</div>` : ""}
    <p><b>${eur(wert)}</b> gebunden (EK inkl. USt.)${P.length ? ` · ${P.length} Preisvorschläge: bis zu <b>${eur(back)}</b> kommen zurück${minus ? `, davon Minus zum EK <b class="bad">${eur(minus)}</b>` : ""}` : ""}</p>
    <div class="tablebox"><table class="tp"><thead><tr><th>Artikel</th><th class="n">Lagernd</th><th class="n">EK inkl. USt.</th><th class="n">Unser VK</th><th>Händler Österreich</th><th class="n">CM Europa ab</th><th>Hersteller-Link</th><th>Preis</th></tr></thead><tbody>${L.slice(0, 300).map(r => `<tr>${artCell(r, X)}<td class="n">${num(r.qty)}<div class="muted tp-sm nowrap">verkauft ${num(r.s.s3)} / ${num(r.s.s12)}</div>${r.dead ? pill("bad", "steht") : pill("warn", "Überbestand")}</td><td class="n">${r.ek > 0 ? eur(ekOf(r)) : "–"}</td><td class="n"><b>${eur(r.vk)}</b></td>${dealerCell(r, X)}${euCell(r)}${linkCell(r, X)}${vkCell(r, X, "alt")}</tr>`).join("") || `<tr><td colspan="8" class="muted">Nichts in dieser Auswahl.</td></tr>`}</tbody></table></div>${L.length > 300 ? `<p class="muted">${L.length - 300} weitere, bitte Filter oder Suche nutzen.</p>` : ""}
    <p class="muted tp-sm">„verkauft“ = letzte 3 / 12 Monate über alle Kanäle. Überbestand = in den letzten 3 Monaten weniger verkauft als im Schnitt je Quartal. Vorschlag = günstigster Powerseller aus Österreich, abgerundet auf ,50 oder ganze Euro, auch unter EK. Gibt es weniger als zwei Powerseller, zählen alle gewerblichen Händler aus Österreich, bei weniger als zwei davon auch die aus Deutschland. Ein einzelner Preis, der mehr als 25 % unter dem nächsten liegt, zählt nicht.</p>` };
}
const match = r => { const q = T.q.trim().toLowerCase(); return !q || (r.name + " " + r.code + " " + r.link).toLowerCase().includes(q); };

export function renderTcgpreise(app, X) {
  const s = X.esc; if (!X.etronOn()) { app.innerHTML = `<div class="panel"><h1>TCG-Preise</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; X.extCheck().then(v => v && X.rerender()); return; }
  const old = extOld(X), v = old ? { html: "", L: [] } : T.tab === "set" ? setView(X) : oldView(X), loaded = T.tab === "set" ? T.rows[T.game] : T.old;
  const todo = v.L.slice(0, 300).filter(r => r.p && !offOf(r)?.g), conf = v.L.slice(0, 300).filter(r => !r.p && r.sug?.sure);
  app.innerHTML = `<div class="panel"><div class="row spread"><h1>TCG-Preise</h1><div class="games"><button data-tptab="set" class="${T.tab === "set" ? "on" : ""}">Set vergleichen</button><button data-tptab="alt" class="${T.tab === "alt" ? "on" : ""}">Ladenhüter</button></div></div>
    ${old ? `<div class="note bad">Dafür braucht die Chrome-Erweiterung Version ${TP_EXT} (jetzt: ${s(X.extVer())}). <a href="download/erweiterung-${TP_EXT}.zip">Erweiterung ${TP_EXT} herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>` : `
    ${T.tab === "set" ? `<div class="games tp-g">${Object.keys(GAMES).map(k => `<button data-tpg="${k}" class="${T.game === k ? "on" : ""}" ${T.busy ? "disabled" : ""}>${s(gname(k))}</button>`).join("")}</div>` : ""}
    <div class="row"><button class="sm ${loaded ? "" : "pri"}" id="tp-load" ${T.busy ? "disabled" : ""}>${loaded ? "↻ Neu laden" : T.tab === "set" ? "Artikel laden" : "Ladenhüter laden"}</button>
      ${loaded ? `<button class="sm pri" id="tp-all" ${T.busy || !todo.length ? "disabled" : ""}>Österreich prüfen (${todo.length})</button>${conf.length ? `<button class="sm" id="tp-conf" title="Nur Vorschläge, bei denen Art und Name fast ganz übereinstimmen">${conf.length} eindeutige Zuordnungen bestätigen</button>` : ""}<input class="search" id="tp-q" placeholder="Suchen (Name, Art.-Nr., Hersteller-Link)" value="${s(T.q)}">` : ""}
      ${T.busy ? `<span class="muted">${s(T.busy)}</span>${T.query ? ` <button class="sm" id="tp-stop">Stopp</button>` : ""}` : ""}</div>
    ${T.err ? `<div class="note bad">${s(T.err)}</div>` : ""}${v.html}`}</div>`;
  if (!old) bind(app, X, v.L, todo, conf);
}

async function saveCfg(X, part) { const c = cfg(X), next = { map: { ...c.map, ...(part.map || {}) }, fix: { ...c.fix, ...(part.fix || {}) } }; for (const k of ["map", "fix"]) for (const i in next[k]) if (!next[k][i]) delete next[k][i];
  const ok = await X.writeConfig("tcgpreise", next); if (!ok) X.toast("Nicht gespeichert. Bitte nochmal versuchen."); return ok; }
function bind(app, X, L, todo, conf) {
  const q = s => app.querySelector(s), on = (sel, fn, ev = "onclick") => app.querySelectorAll(sel).forEach(b => b[ev] = () => fn(b)), row = id => [...(T.rows[T.game] || []), ...(T.old || [])].find(r => r.id === +id && (T.tab === "alt") === !!r.s), re = () => X.rerender();
  const refocus = (id, fn, t) => { clearTimeout(T.qt); T.qt = setTimeout(() => { fn(); re(); const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange?.(el.value.length, el.value.length); } }, t); };
  const again = () => { for (const r of [...Object.values(T.rows).flat(), ...(T.old || [])]) assign(X, r); re(); };
  on("[data-tptab]", b => { T.tab = b.dataset.tptab; T.f = "all"; T.confirm = null; T.err = ""; re(); });
  on("[data-tpg]", b => { T.game = b.dataset.tpg; T.set = ""; T.f = "all"; T.confirm = null; T.err = ""; re(); });
  on("[data-tpf]", b => { T.f = b.dataset.tpf; re(); });
  on("#tp-load", async () => { if (T.busy) return; T.err = ""; T.confirm = null; T.msg = {}; T.busy = "Lädt …"; const old = T.tab !== "set"; try { if (old) await loadOld(X); else await loadGame(X); } catch (e) { T.err = e.message || String(e); } T.busy = ""; re(); });
  on("#tp-all", () => { if (!T.busy) { T.err = ""; T.busy = "Händler abfragen …"; offersAll(X, todo); } });
  on("#tp-stop", () => { T.stop = true; }); on("#tp-set", b => { T.set = b.value; re(); }, "onchange");
  on("#tp-pc", b => { T.pc = Math.max(0, Math.min(50, +b.value || 0)); re(); }, "onchange");
  on("#tp-q", b => { const v = b.value; refocus("tp-q", () => { T.q = v; }, 250); }, "oninput");
  on("[data-tpoff]", b => { const r = row(b.dataset.tpoff); if (r && !T.busy) offers(X, r); });
  on("[data-tpok]", async b => { const r = row(b.dataset.tpok), p = r?.sug?.p; if (p && await saveCfg(X, { map: { [r.tmpl]: p.id } })) again(); });
  on("#tp-conf", async () => { if (await saveCfg(X, { map: Object.fromEntries(conf.map(r => [r.tmpl, r.sug.p.id])) })) again(); });
  on("[data-tpfind]", b => { const id = b.dataset.tpfind, r = row(id); T.open = T.open === id ? "" : id; if (T.open && r) T.find[id] ??= tokens(r.name).slice(0, 3).join(" "); re(); document.getElementById("tp-find-" + id)?.focus(); });
  on("[data-tpq]", b => { const id = b.dataset.tpq, v = b.value; refocus("tp-find-" + id, () => { T.find[id] = v; }, 200); }, "oninput");
  on("[data-tppick]", async b => { const [id, pid] = b.dataset.tppick.split(":"), r = row(id); if (r && await saveCfg(X, { map: { [r.tmpl]: +pid } })) { T.open = ""; delete T.off[id]; again(); } });
  on("[data-tpfix]", async b => { const r = row(b.dataset.tpfix), n = Math.max(0, Math.round(+b.value || 0)); if (r && await saveCfg(X, { fix: { [r.tmpl]: n } })) re(); }, "onchange");
  on("[data-tpvkin]", b => { T.vkIn[b.dataset.tpvkin] = b.value; }, "oninput");
  on("[data-tpvk]", b => { const r = row(b.dataset.tpvk), el = q("#tp-vk-" + b.dataset.tpvk), p = parsePrice(el?.value); if (!r) return; if (!(p > 0)) return X.toast("Bitte einen gültigen Preis eingeben."); if (p >= 1 && Math.abs(p * 2 - Math.round(p * 2)) > .001) return X.toast("Bitte auf ,50 oder ganze Euro."); if (Math.abs(p - r.vk) < .005) return X.toast("Das ist schon der aktuelle Preis."); T.confirm = { id: r.id, price: p }; delete T.msg[r.id]; re(); document.getElementById("tp-pin")?.focus(); });
  on("[data-tpno]", () => { T.confirm = null; re(); });
  on("[data-tpyes]", async b => { const r = row(b.dataset.tpyes), cf = T.confirm; if (!r || !cf || cf.id !== r.id || cf.run) return; cf.run = true; b.disabled = true; const alt = r.vk;
    if (!await X.checkPin(q("#tp-pin")?.value || "")) { cf.run = false; b.disabled = false; return X.toast("PIN stimmt nicht."); }
    try { const g = offOf(r)?.g; await writeVk(X, r, cf.price, `TCG-Preise${g?.base ? `, Vergleich ${g.src}: ${eur(g.base)}` : ""}${cf.price < ekOf(r) - .004 ? ", unter EK" : ""}`); T.msg[r.id] = { t: `✓ VK geändert von ${eur(alt)} auf ${eur(cf.price)}` }; delete T.vkIn[r.id];
      for (const x of [...Object.values(T.rows).flat(), ...(T.old || [])]) if (x.tmpl === r.tmpl) x.vk = cf.price; }
    catch (e) { T.msg[r.id] = { bad: true, t: e.message || String(e) }; } T.confirm = null; re(); });
}
export const _test = { T, GAMES };
