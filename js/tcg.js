// Einheitliches Webshop-System für alle Sammelkartenspiele (Tommy, 23.12.2026)
// - Suchbegriffe (etron-Feld „Search Keywords“, ein Begriff pro Zeile) je Spiel aus einer festen, änderbaren Liste.
// - Webshop-Hauptkategorie des Spiels bei jedem Artikel, der in einer Unterkategorie steht. Kunden sehen dadurch nichts anderes,
//   aber die Shop-Suche nach dem Spielnamen („yu-gi-oh“) findet sonst nicht alle Artikel.
// - Unterkategorien nach Artikelart NUR bei Magic und Yu-Gi-Oh! (gleiche Namen), alle anderen Spiele nur Hauptkategorie.
// - Magic-Zubehör (Hüllen, Deckboxen, Ordner, Spielmatten …) mit „Magic: The Gathering“/„MTG“ im Namen steht im allgemeinen „Zubehör“
//   UND zusätzlich unter „Magic / Zubehör“ (Tommy, 23.12.2026). Die allgemeine Kategorie bleibt immer.
// Zwei Wege: gleich bei jeder Neuanlage (tcgForNew) und einmal täglich für alle veröffentlichten Artikel (syncTcg).
// Es wird nur ergänzt, nie etwas entfernt. Ist die Artikelart nicht eindeutig, kommt nur die Hauptkategorie dazu
// (Regel Tommy 22.12.: Kategorien nur, wenn 100 % sicher). Es werden keine Kundendaten gelesen.

import { webRoots, gwTree } from "./webkat.js";

export const KW = "webshop_search_keywords";
const TYPES = ["Booster", "Displays", "Decks", "Boxen & Bundles", "Prerelease", "Zubehör"];
// root: Name der obersten Webshop-Kategorie; name: Spiel im Artikelnamen; words: Suchbegriffe; types: Unterkategorien;
// acc: so eindeutig muss das Spiel im Namen stehen, damit Artikel aus dem allgemeinen „Zubehör“ dazukommen
export const TCG = [
  { k: "pokemon", n: "Pokémon", root: /^pok[eé]mon/i, name: /pok[eé]mon|\bPKMN?\b/i, words: ["pokemon", "pokémon", "pkm", "pkmn"] },
  { k: "yugioh", n: "Yu-Gi-Oh!", root: /^yu-?gi-?oh/i, name: /\bYGO\b|yu-?gi-?oh/i, words: ["yugioh", "yu-gi-oh", "ygo"], types: TYPES },
  { k: "magic", n: "Magic: The Gathering", root: /^magic/i, name: /magic: ?the gathering|\bMTG\b|^magic (?!maze)|^modern horizons|^foundations /i, not: /magic maze/i, acc: /magic: ?the gathering|\bMTG\b(?![\s-]*(size|gr[öo](ß|ss)e|format))/i, words: ["magic the gathering", "mtg"], types: [...TYPES, "Commander Decks", "Secret Lair"] },
  { k: "onepiece", n: "One Piece", root: /^one piece/i, name: /one piece/i, words: ["one piece", "onepiece"] },
  { k: "lorcana", n: "Disney Lorcana", root: /lorcana/i, name: /lorcana/i, words: ["disney lorcana"] },
  { k: "riftbound", n: "Riftbound", root: /^riftbound/i, name: /riftbound/i, words: ["riftbound", "league of legends", "lol tcg"] },
  { k: "fab", n: "Flesh & Blood", root: /^flesh (&|and) blood/i, name: /flesh ?(&|and) ?blood|^FAB\b/i, words: ["flesh and blood", "flesh & blood", "fab tcg"] },
  { k: "swu", n: "Star Wars: Unlimited", root: /^star wars:? unlimited/i, name: /star wars:? unlimited|^SWU\b/i, words: ["swu", "star wars unlimited"] },
  { k: "gundam", n: "Gundam", root: /^gundam/i, name: /gundam (card game|tcg)/i, words: ["gundam card game", "gundam tcg"] },
  { k: "neverrift", n: "Neverrift", root: /^neverrift/i, name: /neverrift/i, words: ["neverrift tcg"] },
  { k: "naruto", n: "Naruto", root: /^naruto/i, name: /naruto (card game|tcg)/i, words: ["naruto tcg", "naruto card game"] },
  { k: "digimon", n: "Digimon", root: /^digimon/i, name: /digimon (card game|tcg)/i, words: ["digimon card game", "digimon tcg"] },
  { k: "sorcery", n: "Sorcery", root: /^sorcery/i, name: /sorcery:? (contested realm|tcg)/i, words: ["sorcery contested realm", "sorcery tcg"] },
];

const low = s => String(s || "").toLowerCase();
const idOf = v => Array.isArray(v) ? +v[0] || 0 : +v || 0;
export const splitWords = s => [...new Map(String(s || "").split(/[,;\n]/).map(x => x.replace(/\s+/g, " ").trim().slice(0, 60)).filter(x => x.length >= 2).map(x => [low(x), x])).values()].slice(0, 20);

// Artikelart aus dem Namen; "" = nicht eindeutig
const ACC = /(?<!\w)sleeves?\b|hüllen|play-?\s?mat|spielmatte|deck\s?-?box|deck\s?case|deck protector|binder|portfolio|zipfolio|\balbum\b|sammelmappe|toploader|one-?touch|life ?counter|würfel|\bdice\b|spindown/i;
export function tcgType(name) {
  const n = String(name || "");
  if (ACC.test(n)) return "Zubehör";
  if (/pre-?release/i.test(n)) return /pre-?release[\s-]*(pack|kit|box)/i.test(n) ? "Prerelease" : ""; // Turnier-Tickets haben keine Artikelart
  const cmd = /commander[\s-]*decks?\b|^commander:|collector commander/i.test(n);
  if (/display|booster[\s-]*box\b/i.test(n)) return cmd ? "" : "Displays";
  if (cmd) return "Commander Decks";
  if (/beginner box|starter[\s-]*(kit|set|deck)/i.test(n)) return "Decks";
  if (/bundle|scene box|draft night|\btins?\b|fat pack|gift (box|edition)|collection box/i.test(n)) return "Boxen & Bundles";
  if (/secret lair/i.test(n)) return "Secret Lair";
  if (/booster/i.test(n)) return "Booster";
  if (/deck[\s-]*build/i.test(n)) return ""; // „Deck Build Pack“ ist ein Booster-Produkt, „Deck Builder's Toolkit“ eine Box
  if (/\bdecks?\b|\w+deck\b/i.test(n)) return "Decks";
  if (/\bbox(en)?\b/i.test(n)) return "Boxen & Bundles";
  return "";
}

// Webshop-Kategorien [{id,name,parent}] → je Spiel { root, fam:Set, sub:{Artikelart:id} }; gemerkte IDs (Umbenennung in etron) gehen vor
export function tcgCats(cats, ids = {}) {
  const kids = new Map(), byId = new Map(cats.map(c => [c.id, c])); for (const c of cats) { const p = c.parent || 0; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
  const family = root => { const fam = new Set([root]), st = [root]; while (st.length) for (const c of kids.get(st.pop()) || []) if (!fam.has(c.id)) { fam.add(c.id); st.push(c.id); } return fam; };
  const top = webRoots(cats), Z = top.filter(c => /^zubehör$/i.test(String(c.name).trim())), zub = Z.length === 1 ? family(Z[0].id) : new Set(); // allgemeines Zubehör
  const out = {};
  for (const g of TCG) {
    const R = top.filter(c => g.root.test(String(c.name).trim())); if (R.length !== 1) continue; // nicht eindeutig → Spiel auslassen
    const root = R[0].id, fam = family(root);
    const sub = {}; for (const t of g.types || []) { const m = +ids[g.k]?.[t] || 0; const x = byId.get(m)?.parent === root ? byId.get(m) : (kids.get(root) || []).find(c => low(c.name).trim() === low(t)); if (x) sub[t] = x.id; }
    out[g.k] = { root, fam, sub, zub: g.acc ? zub : new Set() };
  }
  return out;
}

// Spiel(e) eines Artikels: nach Kategorie und nach Name
export function tcgGames(name, pubs, CT) {
  return TCG.filter(g => (CT[g.k] && pubs.some(id => CT[g.k].fam.has(id))) || (g.name.test(name) && !(g.not && g.not.test(name))));
}

// Fehlende Suchbegriffe: nichts, was schon im Namen oder in den vorhandenen Begriffen steht (die Shop-Suche findet Teilwörter)
export function tcgWords(name, cur, games, words = {}) {
  const n = low(name), have = low(cur).split("\n").map(x => x.trim()).filter(Boolean);
  let t = [...new Set(games.flatMap(g => (Array.isArray(words[g.k]) ? words[g.k] : g.words)).map(w => String(w).trim()).filter(Boolean))].filter(w => !n.includes(low(w)));
  t = t.filter(w => !t.some(o => o !== w && low(o).includes(low(w))));
  return t.filter(w => !have.some(h => h.includes(low(w))));
}
export const joinWords = (cur, add) => { const c = String(cur || "").replace(/\s+$/, ""); return (c.trim() ? c + "\n" : "") + add.join("\n"); };

// Fehlende Webshop-Kategorien. need = Unterkategorien, die es noch nicht gibt
export function tcgPubs(name, pubs, CT) {
  const add = [], need = [];
  const inFam = TCG.filter(g => CT[g.k] && pubs.some(id => CT[g.k].fam.has(id)));
  // ganz ohne Kategorie: Hauptkategorie nur, wenn genau ein Spiel im Namen steht
  const byName = pubs.length ? [] : tcgGames(name, [], CT).filter(g => CT[g.k]);
  // nur im allgemeinen Zubehör: dazu, wenn genau ein Spiel im Namen steht und das eindeutig. Falsch einsortierte Booster, Displays usw. nicht
  const type = tcgType(name), inZub = g => !!g.acc && g.acc.test(name) && (!type || type === "Zubehör") && !/pre-?release|\bticket|turnier/i.test(name) && pubs.some(id => CT[g.k].zub.has(id));
  const named = inFam.length || !pubs.length ? [] : tcgGames(name, [], CT), byZub = named.length === 1 && CT[named[0].k] && inZub(named[0]) ? named : [];
  for (const g of inFam.length ? inFam : byName.length === 1 ? byName : byZub) {
    const K = CT[g.k]; if (!pubs.includes(K.root)) add.push(K.root);
    if (g.types && !pubs.some(id => id !== K.root && K.fam.has(id))) { const t = inZub(g) ? "Zubehör" : type; if (t && g.types.includes(t)) { if (K.sub[t]) add.push(K.sub[t]); else need.push({ g: g.k, t }); } }
  }
  return { add, need };
}

// ---------- etron
export const TS = { busy: false, res: null, err: "", cache: null };
export function tcgCfg(X) { return { on: true, last: "", words: {}, ids: {}, ...(X.config()?.tcg || {}) }; }
const list = async (X, c, model, params) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + model, params));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
export async function readCats(X, c) {
  const rows = await list(X, c, "product.public.category", { domain: [], fields: ["id", "name", "parent_id"], limit: 2000 });
  if (!rows.length || rows.length >= 2000) throw new Error("Webshop-Kategorien nicht vollständig lesbar");
  return gwTree(rows.map(r => ({ id: +r.id, name: String(r.name || ""), parent: idOf(r.parent_id) })));
}

// Neuanlage: Kategorien und Suchbegriffe für einen neuen Artikel. Wirft nie, eine Anlage darf daran nicht scheitern.
export async function tcgForNew(X, c, name, pubs) {
  const none = { pubs, words: "", msg: "" };
  try {
    const cfg = tcgCfg(X); if (!cfg.on) return none;
    if (!TS.cache || Date.now() - TS.cache.t > 10 * 60000) {
      const cats = await readCats(X, c); let kw = true;
      try { const r = await list(X, c, "product.template", { domain: [], fields: ["id", KW], limit: 1 }); kw = !!r[0] && KW in r[0]; } catch (e) { kw = false; X.dlog("WARN", "TCG: Feld für Suchbegriffe nicht lesbar: " + String(e.message || e).slice(0, 120)); }
      TS.cache = { t: Date.now(), cats, kw };
    }
    const { cats, kw } = TS.cache, CT = tcgCats(cats, cfg.ids), nm = id => cats.find(k => k.id === id)?.name || "ID " + id;
    let P = [...pubs]; const msg = [], miss = TCG.filter(g => !CT[g.k]).map(g => g.n); if (miss.length) X.dlog("WARN", "TCG: Hauptkategorie nicht eindeutig: " + miss.join(", "));
    // Beim Anlegen „Display + einzelne Booster“ bekommt der einzelne Artikel dieselbe Auswahl: „Displays“ durch die richtige Artikelart ersetzen
    const t = tcgType(name); for (const g of TCG) { const K = CT[g.k]; if (K && t && t !== "Displays" && K.sub.Displays && K.sub[t] && P.includes(K.sub.Displays)) { P = [...new Set(P.map(id => id === K.sub.Displays ? K.sub[t] : id))]; msg.push(`Webshop „${nm(K.sub[t])}“ statt „${nm(K.sub.Displays)}“`); } }
    const { add } = tcgPubs(name, P, CT); if (add.length) msg.push("Webshop dazu: " + add.map(nm).join(" + ")); P = [...new Set([...P, ...add])];
    const w = kw ? tcgWords(name, "", tcgGames(name, P, CT), cfg.words) : []; if (w.length) msg.push("Suchbegriffe: " + w.join(", "));
    return { pubs: P, words: w.join("\n"), msg: msg.join(" · ") };
  } catch (e) { X.dlog("WARN", "TCG bei Neuanlage: " + String(e.message || e).slice(0, 160)); return none; }
}

// Suchbegriffe erst nach dem Anlegen schreiben: ein Fehler dabei darf die Anlage nicht abbrechen
export async function tcgWordsWrite(X, c, tmplId, words) {
  try { await X.ewCall(c, "POST", "/call/product.template/write", null, { ids: [tmplId], args: [{ [KW]: words }], kwargs: {} }); return ""; }
  catch (e) { X.dlog("WARN", `TCG: Suchbegriffe für Artikel ${tmplId} nicht gesetzt: ${String(e.message || e).slice(0, 160)}`); return "Suchbegriffe noch nicht gesetzt (der tägliche Abgleich holt es nach)"; }
}

// Plan für alle Artikel (ohne etron testbar): rows [{id,name,pubs,kw}]
export function planTcg(rows, CT, words) {
  const W = new Map(), C = new Map(), need = new Map(); let nW = 0, nC = 0;
  for (const r of rows) {
    const add = tcgWords(r.name, r.kw, tcgGames(r.name, r.pubs, CT), words); if (add.length) { const v = joinWords(r.kw, add); if (!W.has(v)) W.set(v, []); W.get(v).push(r.id); nW++; }
    const p = tcgPubs(r.name, r.pubs, CT); if (p.add.length) { const k = p.add.join(","); if (!C.has(k)) C.set(k, []); C.get(k).push(r.id); nC++; }
    for (const x of p.need) { const k = x.g + "|" + x.t; if (!need.has(k)) need.set(k, []); need.get(k).push(r.id); }
  }
  return { words: [...W].map(([v, ids]) => ({ v, ids })), cats: [...C].map(([k, ids]) => ({ add: k.split(",").map(Number), ids })), need: [...need].map(([k, ids]) => ({ g: k.split("|")[0], t: k.split("|")[1], ids })), nW, nC };
}

export async function syncTcg(X, { dry = false, quiet = false } = {}) {
  if (TS.busy) return null; TS.busy = true; TS.err = ""; if (!quiet) X.rerender();
  try {
    const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle).");
    const cfg = tcgCfg(X), errs = []; TS.cache = null;
    let cats = await readCats(X, c), CT = tcgCats(cats, cfg.ids);
    const roots = Object.values(CT).map(k => k.root); if (!roots.length) throw new Error("Keine Webshop-Kategorie eines Sammelkartenspiels gefunden.");
    const NAMES = ["pokemon", "pokémon", "PKM", "YGO", "yu-gi-oh", "yugioh", "MTG", "magic", "modern horizons", "foundations", "one piece", "lorcana", "riftbound", "flesh", "FAB ", "unlimited", "SWU", "gundam", "neverrift", "naruto", "digimon", "sorcery"];
    const ors = [["public_categ_ids", "child_of", roots], ...NAMES.map(n => ["name", "ilike", n])];
    const raw = await list(X, c, "product.template", { domain: ["&", ["is_published", "=", true], ...Array(ors.length - 1).fill("|"), ...ors], fields: ["id", "name", "public_categ_ids", KW], limit: 5000 });
    if (raw.length >= 5000) throw new Error("Zu viele Artikel, nichts geändert.");
    const rows = raw.map(r => { if (!(KW in r)) throw new Error("etron liefert das Feld für Suchbegriffe nicht, nichts geändert."); return { id: +r.id, name: String(r.name || ""), pubs: (Array.isArray(r.public_categ_ids) ? r.public_categ_ids : []).map(idOf).filter(Boolean), kw: typeof r[KW] === "string" ? r[KW] : "", odd: !!r[KW] && typeof r[KW] !== "string" }; }).filter(r => !r.odd);
    let plan = planTcg(rows, CT, cfg.words); const first = plan; let done = 0; const made = [];
    if (!dry) {
      // fehlende Unterkategorie (z. B. erster „Prerelease“-Artikel bei Yu-Gi-Oh!) nur beim Knopf anlegen, nie im stillen Tageslauf
      // (zwei PCs gleichzeitig oder eine umbenannte Kategorie würden sonst doppelte Kategorien erzeugen); dann neu planen
      if (!quiet) for (const n of plan.need) { try { const r = await X.ewCall(c, "POST", "/create/product.public.category", null, { values: { name: n.t, parent_id: CT[n.g].root } }); const v = r?.result ?? r, id = typeof v === "number" ? v : +(Array.isArray(v) ? v[0]?.id ?? v[0] : v?.id) || 0; if (!id) throw new Error("keine Nummer zurück"); made.push(`${TCG.find(g => g.k === n.g).n} / ${n.t}`); } catch (e) { errs.push(`Kategorie „${n.t}“: ` + String(e.message || e).slice(0, 120)); } }
      if (made.length) { cats = await readCats(X, c); CT = tcgCats(cats, cfg.ids); plan = planTcg(rows, CT, cfg.words); }
      const wr = async (ids, vals) => { for (const p of chunks(ids, 100)) { try { await X.ewCall(c, "POST", "/call/product.template/write", null, { ids: p, args: [vals], kwargs: {} }); done += p.length; } catch (e) { if (p.length > 1) for (const id of p) await wr([id], vals); else errs.push(`Artikel ${p[0]}: ` + String(e.message || e).slice(0, 160)); } } };
      for (const o of plan.words) await wr(o.ids, { [KW]: o.v });
      for (const o of plan.cats) await wr(o.ids, { public_categ_ids: o.add.map(id => [4, id]) });
    }
    const nm = id => cats.find(k => k.id === id)?.name || "ID " + id, nameOf = id => rows.find(r => r.id === id)?.name || "ID " + id;
    TS.res = { dry, at: new Date().toLocaleString("de-AT"), total: rows.length, nW: plan.nW, nC: plan.nC, done, errs, made, need: first.need.map(n => `${TCG.find(g => g.k === n.g).n} / ${n.t}`), miss: TCG.filter(g => !CT[g.k]).map(g => g.n),
      ex: [...plan.words.map(o => ({ t: "Begriffe " + o.v.split("\n").join(", "), n: o.ids.length, ex: o.ids.slice(0, 3).map(nameOf) })), ...plan.cats.map(o => ({ t: "Kategorie dazu: " + o.add.map(nm).join(" + "), n: o.ids.length, ex: o.ids.slice(0, 3).map(nameOf) }))].slice(0, 40) };
    X.dlog(errs.length ? "WARN" : "INFO", `TCG-System ${dry ? "(Vorschau)" : ""}: ${rows.length} Artikel, Begriffe ${plan.nW}, Kategorien ${plan.nC}, geschrieben ${done}${made.length ? ", neue Kategorien " + made.join(", ") : ""}${errs.length ? ", Fehler: " + errs.slice(0, 5).join(" | ") : ""}`);
    if (!dry) await X.writeConfig("tcg", { ...tcgCfg(X), last: today(), ids: Object.fromEntries(Object.entries(CT).filter(([, v]) => Object.keys(v.sub).length).map(([k, v]) => [k, v.sub])) });
    return TS.res;
  } catch (e) { TS.err = String(e.message || e); X.dlog("WARN", "TCG-System: " + TS.err); return null; }
  finally { TS.busy = false; if (!quiet) X.rerender(); }
}

// Einmal am Tag automatisch (auf dem ersten PC, der die App öffnet)
export function tcgDaily(X) { try { if (!X.etronOn()) return; const cfg = tcgCfg(X); if (cfg.on && cfg.last !== today()) syncTcg(X, { quiet: true }); } catch (e) {} }

// ---------- Einstellungen
export function tcgPanel(X) {
  const cfg = tcgCfg(X), esc = X.esc, ed = X.canEdit(), r = TS.res;
  const res = r ? `<div class="note ${r.errs.length ? "bad" : ""}" style="margin-top:8px"><b>${r.dry ? "Vorschau" : "Abgleich"} ${esc(r.at)}</b>: ${r.total} veröffentlichte Artikel geprüft, Suchbegriffe ergänzt bei <b>${r.nW}</b>, Kategorien ergänzt bei <b>${r.nC}</b>${r.dry ? " (noch nichts geändert)" : ""}.
      ${r.made.length ? `<br>Neue Unterkategorien: ${esc(r.made.join(", "))}` : r.need.length ? `<br><b>Fehlende Unterkategorien</b> (legt „Jetzt abgleichen“ an): ${esc(r.need.join(", "))}` : ""}
      ${r.miss.length ? `<br><span class="bad">Hauptkategorie fehlt oder ist doppelt, Unterkategorien dort übersprungen: ${esc(r.miss.join(", "))}</span>` : ""}
      ${r.ex.map(o => `<br>• ${esc(o.t)}: <b>${o.n}</b> <span class="muted">(${esc(o.ex.join(" | "))}${o.n > o.ex.length ? " …" : ""})</span>`).join("")}
      ${r.errs.length ? `<br>Fehler: ${r.errs.map(esc).join("<br>")}` : ""}</div>` : "";
  return `<div class="panel"><h2>Webshop: Sammelkartenspiele</h2>
    <p class="muted">Damit Kunden alles finden, bekommt jeder Artikel die Suchbegriffe seines Spiels. Das passiert gleich beim Anlegen und einmal täglich für alle veröffentlichten Artikel. Artikel in einer Unterkategorie kommen zusätzlich in die Hauptkategorie, bei Magic und Yu-Gi-Oh! kommt die passende Unterkategorie dazu, wenn die Artikelart eindeutig im Namen steht. Zubehör mit „Magic: The Gathering“ oder „MTG“ im Namen steht im allgemeinen Zubehör und zusätzlich unter Magic / Zubehör.</p>
    <p class="muted">Es wird nur ergänzt, nie etwas entfernt. Was von Hand in etron steht, bleibt. Einen Begriff hier zu löschen nimmt ihn nicht von vorhandenen Artikeln weg. Begriffe für andere Webshop-Kategorien trägst du unter <a href="#suchbegriffe">Suchbegriffe</a> ein.${cfg.last ? ` Zuletzt abgeglichen: ${esc(cfg.last.split("-").reverse().join("."))}.` : ""}</p>
    <div class="tablebox"><table><thead><tr><th>Spiel</th><th>Suchbegriffe (mit Komma getrennt)</th></tr></thead><tbody>${TCG.map(g => `<tr><td class="nowrap">${esc(g.n)}</td><td><input data-tcgw="${g.k}" value="${esc((Array.isArray(cfg.words[g.k]) ? cfg.words[g.k] : g.words).join(", "))}" style="width:100%;min-width:220px" ${ed ? "" : "disabled"}></td></tr>`).join("")}</tbody></table></div>
    <div class="row" style="margin-top:8px"><button id="tcg-dry" ${TS.busy ? "disabled" : ""}>Vorschau</button>${ed ? `<button id="tcg-run" class="pri" ${TS.busy ? "disabled" : ""}>Jetzt abgleichen</button>` : ""}
      <label class="row" style="gap:6px"><input type="checkbox" id="tcg-on" ${cfg.on ? "checked" : ""} ${ed ? "" : "disabled"}> automatisch (Neuanlage und täglich)</label>${TS.busy ? `<span class="muted">läuft …</span>` : ""}</div>
    ${TS.err ? `<div class="note bad">${esc(TS.err)}</div>` : ""}${res}</div>`;
}
export function bindTcg(X) {
  const $ = s => document.querySelector(s); if (!$("#tcg-dry")) return;
  const off = () => { if (X.etronOn()) return false; X.toast("etron ist nicht verbunden (Erweiterung)."); return true; };
  $("#tcg-dry").onclick = () => { if (!off()) syncTcg(X, { dry: true }); };
  if ($("#tcg-run")) $("#tcg-run").onclick = () => { if (!off()) syncTcg(X).then(r => r && X.toast(`Sammelkartenspiele abgeglichen: ${r.nW + r.nC} Ergänzungen`)); };
  $("#tcg-on").onchange = async e => { await X.writeConfig("tcg", { ...tcgCfg(X), on: e.target.checked }); X.rerender(); };
  document.querySelectorAll("[data-tcgw]").forEach(i => i.onchange = async () => { const g = TCG.find(x => x.k === i.dataset.tcgw), w = splitWords(i.value); const words = { ...tcgCfg(X).words }; if (JSON.stringify(w) === JSON.stringify(g.words)) delete words[g.k]; else words[g.k] = w;
    if (await X.writeConfig("tcg", { ...tcgCfg(X), words })) X.toast(`Suchbegriffe für ${g.n} gespeichert`); });
}
