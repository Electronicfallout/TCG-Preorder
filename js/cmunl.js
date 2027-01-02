// Nicht verknüpfte Cardmarket-Listungen (Tommy, 24.12.: „Artikel, die auf CM sind, die nicht verknüpft sind, sollte es gar nicht geben. Pack mir das in ein Excel und nimm sie dann raus“).
// 1) Bestandsliste aller Spiele bei Cardmarket anfordern, mit den Hersteller-Links in etron vergleichen → Excel. 2) Löschen erst danach, nur auf Klick mit PIN.
// Einzelkarten sind ausgeschlossen: Zeilen kommen nur aus den öffentlichen Katalogen „Zubehör“ und „Sealed“; die Erweiterung prüft das beim Löschen noch einmal selbst.
import { work, extFile, fullExport, canStore } from "./stockauto.js";

export const UNL_EXT = "1.64", UNL_DEL_EXT = "1.72"; // Löschen erst ab 1.72: ältere Versionen sperren Zubehör (Spiel 99)
const ALL_GAMES = [1, 3, 6, 18, 19, 22, 16, 21, 17, 13, 8, 24, 25, 9, 10, 7, 20, 23, 15, 12, 5, 2];
// Cardmarket führt spielunabhängiges Zubehör als „Spiel 99“. Dafür gibt es nur den Zubehör-Katalog, products_singles_99/nonsingles_99 existieren nicht (HTTP 403).
const ACC_GAME = 99;
const MAX_AGE = 12 * 3600e3, CHUNK = 50;
const arr = (j, k) => { const v = j && j[k]; return Array.isArray(v) ? v : v ? [v] : []; };
const TYPE = { z: "Zubehör", s: "Sealed" };
const LANG = { 1: "Englisch", 2: "Französisch", 3: "Deutsch", 4: "Spanisch", 5: "Italienisch", 6: "Chinesisch (vereinfacht)", 7: "Japanisch", 8: "Portugiesisch", 9: "Russisch", 10: "Koreanisch", 11: "Chinesisch (traditionell)" };

// ---------- reine Helfer (ohne etron/Cardmarket testbar)
// Welche Kataloge braucht die Liste? Zubehör immer, dazu je Spiel Einzelkarten + Sealed
export const catJobs = raw => [["zubehoer", 1], ...(raw.noGame ? [...new Set([...ALL_GAMES, ...raw.games])] : raw.games).filter(g => g !== ACC_GAME).flatMap(g => [["singles", g], ["nonsingles", g]])];
const clean = n => String(n || "").replace(/""/g, '"').replace(/\s+/g, " ").trim();
// Schreibweise egal: nur Buchstaben und Ziffern, ohne „(Version 1)“/„(V.1)“ am Ende
const loose = n => clean(n).replace(/\s*\((?:V\.\s?\d+|Version \d+)\)\s*$/i, "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
// links = [{ name, idLanguage, free, active, art }] aus etron, rows = Listungen. Setzt je Zeile st: "ok" verknüpft | "neu" nicht verknüpft | "pruef" unsicher (why)
export function compare(rows, links) {
  const by = new Map(), near = new Map(), put = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const l of links) { put(by, clean(l.name), l); put(near, loose(l.name), l); }
  return rows.map(r => {
    const names = [...new Set([clean(r.name), clean(r.en)])].filter(Boolean), L = names.flatMap(n => by.get(n) || []), fits = l => !l.idLanguage || l.idLanguage === r.idLanguage;
    if (L.some(l => l.active && fits(l))) return { ...r, st: "ok", why: "", hits: L.filter(l => l.active && fits(l)) };
    if (L.some(l => l.active) && !r.idLanguage) return { ...r, st: "pruef", why: "Verknüpft, aber die Sprache der Listung ist unbekannt", hits: [], lock: true };
    if (L.some(l => l.active)) return { ...r, st: "pruef", why: "In etron mit einer anderen Sprache verknüpft", hits: [] };
    if (L.length) return { ...r, st: "pruef", why: "Nur ein archivierter etron-Artikel ist verknüpft", hits: [] };
    const N = names.flatMap(n => near.get(loose(n)) || []);
    if (N.length) return { ...r, st: "pruef", why: "Link in etron fast gleich geschrieben: " + N[0].name, hits: [] };
    return { ...r, st: "neu", why: "", hits: [] };
  });
}
// Verknüpfte Artikel: Menge auf Cardmarket gegen verfügbare Menge in etron
export function amounts(cmp, links) {
  const G = new Map(); for (const l of links) { if (!l.active) continue; const k = clean(l.name) + "|" + l.idLanguage, g = G.get(k) || { name: l.name, idLanguage: l.idLanguage, free: 0, arts: [], cm: 0, n: 0 }; g.free += l.free; if (!g.arts.includes(l.art)) g.arts.push(l.art); G.set(k, g); }
  for (const r of cmp) if (r.st === "ok") { const ks = new Set(r.hits.map(l => clean(l.name) + "|" + l.idLanguage)); /* genau die Sprache vor „ohne Sprache“, damit nichts doppelt zählt */ const k = [...ks].find(x => !x.endsWith("|0")) || [...ks][0], g = G.get(k); if (g) { g.cm += r.count; g.n++; } }
  const V = [...G.values()]; return { diff: V.filter(g => g.n && g.cm !== Math.max(0, g.free)).sort((a, b) => Math.abs(b.cm - b.free) - Math.abs(a.cm - a.free)), miss: V.filter(g => !g.n && g.free > 0) };
}

const U = { res: null, at: 0, busy: "", err: "", note: "", on: new Set(), show: "z", excel: false, tested: false, confirm: null, gone: new Set(), stop: false, log: [] };
const fresh = () => U.res && Date.now() - U.at < MAX_AGE;
const sum = L => L.reduce((n, r) => n + r.count, 0);
const time = t => new Date(t).toLocaleString("de-AT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// Alle etron-Artikel mit Hersteller-Link (auch archivierte). Sehr wenige Treffer = Lesefehler → nie als „nicht verknüpft“ werten
async function readLinks(X, E, min) {
  const c = await X.ewCfg(), f = await E.linkField(X, c);
  // Nachfragen, bis nichts mehr kommt: falls etron die Antwort still kürzt, fehlt sonst ein Teil der Links
  const V = [], got = new Set(); for (let i = 0; ; i++) { if (i >= 40) throw new Error("Die Hersteller-Links in etron konnten nicht vollständig gelesen werden.");
    const P = X.ewList(await X.ewCall(c, "GET", "/search_read/product.product", { domain: [[f.name, "!=", false], ["active", "in", [true, false]], ...(got.size ? [["id", "not in", [...got]]] : [])], fields: ["id", "name", "free_qty", "active", f.name], limit: 8000 })).filter(v => !got.has(v.id)); if (!P.length) break; for (const v of P) { got.add(v.id); V.push(v); } }
  const out = [], url = []; for (const v of V) { const t = String(v[f.name] || "").trim(); if (!t) continue; if (E.linkKind(t) === "link") { if (v.active !== false) url.push({ art: String(v.name || ""), text: t }); continue; }
    const p = E.parseCmName(t); out.push({ name: clean(p.name), text: t, idLanguage: p.idLanguage, free: +v.free_qty || 0, active: v.active !== false, art: String(v.name || "") }); }
  if (out.length < min) throw new Error(`In etron wurden nur ${out.length} Artikel mit Hersteller-Link gefunden (erwartet mindestens ${min}). Zur Sicherheit wird nichts verglichen und nichts gelöscht.`);
  return { links: out, url };
}

async function load(X, E) {
  const say = t => { U.busy = t; X.rerender(); };
  say("Hersteller-Links aus etron lesen …"); const { links, url } = await readLinks(X, E, 100);
  const x = await fullExport(X, say); say("Bestandsliste wird gelesen …");
  const raw = await work("fullRaw", { b64: x.b64 }), mb = (raw.size / 1e6).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " MB";
  const bad = async why => { await x.bad(); throw new Error(`Bestandsliste unbrauchbar (${mb}): ${why}. Ein neuer Versuch geht frühestens eine Stunde nach der letzten Anforderung.`); };
  if (raw.err) await bad(raw.err); if (x.ref ? raw.total < x.ref * 0.8 : raw.size < 2e6) await bad("viel zu klein");
  // Kataloge: Zubehör und je Spiel Sealed + Einzelkarten. Fehlt einer der nötigen Kataloge, wird abgebrochen.
  const jobs = catJobs(raw), miss = new Set();
  for (let i = 0; i < jobs.length; i++) { say(`Produktkataloge laden … ${i + 1}/${jobs.length}`); const [what, game] = jobs[i]; if (miss.has(game)) continue;
    // Spiele, die nicht sicher in der Liste vorkommen, dürfen fehlen (ihre Listungen landen dann unter „Nicht zuordenbar“)
    try { await work("fullCat", { what, game, b64: (await extFile(X, { what, game })).b64 }); } catch (e) { if (what === "zubehoer" || game === 1 || raw.games.includes(game)) throw new Error(`Produktkatalog ${what === "zubehoer" ? "Zubehör" : `${what === "singles" ? "Einzelkarten" : "Sealed"} ${gameName(game)}`}: ${e.message || e}`); miss.add(game); X.dlog("WARN", `Cardmarket nicht verknüpft: Katalog ${what} ${game}: ${e.message || e}`); } }
  const r = await work("fullOpen", { links: links.filter(l => l.active).map(l => l.name) });
  if (!r.singles) await bad("keine Einzelkarten enthalten");
  if (!r.rows.length) throw new Error(`In der Bestandsliste (${mb}, ${raw.total.toLocaleString("de-AT")} Stück) stehen nur Einzelkarten, kein Zubehör und kein Sealed. Cardmarket liefert das über diesen Weg nicht. Bitte Claude Bescheid geben.`);
  const cmp = compare(r.rows.filter(a => !U.gone.has(a.id)), links), G = new Set(r.badLinks);
  U.res = { cmp, links, unknown: r.unknown, badLinks: [...links.filter(l => l.active && G.has(l.name)).map(l => ({ art: l.art, text: l.text })), ...url], singles: r.singles, conds: r.conds, noId: r.rows.some(a => !a.id), games: [...new Set([...raw.games, ...r.rows.map(a => a.game)])], mb, ...amounts(cmp, links) };
  U.at = x.at; U.excel = false; U.on = new Set(cmp.filter(a => a.st === "neu" && a.type === "z" && a.id).map(a => a.id));
  X.dlog("INFO", `Cardmarket nicht verknüpft: ${cmp.length} Zubehör-/Sealed-Listungen, ${cmp.filter(a => a.st === "neu").length} ohne Link, ${links.length} Links in etron`);
}

// ---------- Excel
const gameName = g => ({ 1: "Magic", 2: "World of Warcraft", 3: "Yu-Gi-Oh!", 6: "Pokémon", 13: "Dragon Ball Super", 16: "Flesh and Blood", 17: "Digimon", 18: "One Piece", 19: "Lorcana", 21: "Star Wars: Unlimited", 22: "Riftbound", 99: "Zubehör (alle Spiele)" }[g] || "Spiel " + g);
const lang = r => r.lang || LANG[r.idLanguage] || "";
const order = (a, b) => a.type.localeCompare(b.type) * -1 || a.game - b.game || a.cat.localeCompare(b.cat) || a.name.localeCompare(b.name);
export function sheets(R) {
  const H = ["Cardmarket-Artikel", "Art", "Spiel", "Kategorie", "Sprache", "Menge", "Preis €", "Wert €", "Kommentar", "Produkt-Nr.", "Listungs-Nr."], line = r => [r.name, TYPE[r.type] || "", gameName(r.game), r.cat, lang(r), r.count, r.price, Math.round(r.count * r.price * 100) / 100, r.comments, r.pid, r.id];
  const by = st => R.cmp.filter(r => r.st === st).sort(order);
  return [
    ["Nicht verknüpft", H, by("neu").map(line)],
    ["Unsicher", ["Cardmarket-Artikel", "Warum unsicher", ...H.slice(1)], by("pruef").map(r => { const l = line(r); return [l[0], r.why, ...l.slice(1)]; })],
    ["Menge weicht ab", ["Hersteller-Link", "etron-Artikel", "Menge Cardmarket", "Verfügbar etron", "Unterschied", "Listungen"], R.diff.map(g => [g.name + (g.idLanguage ? " (" + LANG[g.idLanguage] + ")" : ""), g.arts.join(" / "), g.cm, g.free, g.cm - g.free, g.n])],
    ["Verknüpft, nicht gelistet", ["Hersteller-Link", "etron-Artikel", "Verfügbar etron"], R.miss.map(g => [g.name + (g.idLanguage ? " (" + LANG[g.idLanguage] + ")" : ""), g.arts.join(" / "), g.free])],
    ["Link ohne CM-Produkt", ["etron-Artikel", "Hersteller-Link"], R.badLinks.map(l => [l.art, l.text])],
    ["Nicht zuordenbar", H.filter(h => h !== "Art" && h !== "Kategorie"), R.unknown.map(r => { const l = line(r); return l.filter((v, i) => i !== 1 && i !== 3); })],
  ];
}
async function excel(X) {
  await X.loadXlsx(); const XL = window.XLSX, wb = XL.utils.book_new();
  for (const [name, head, rows] of sheets(U.res)) { const s = XL.utils.aoa_to_sheet([head, ...(rows.length ? rows : [["keine"]])]); s["!cols"] = head.map((h, i) => ({ wch: i === 0 ? 62 : /etron-Artikel|Warum/.test(h) ? 48 : Math.max(11, h.length + 2) })); if (rows.length) s["!autofilter"] = { ref: XL.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) }; XL.utils.book_append_sheet(wb, s, name); }
  X.saveFile(`cardmarket-nicht-verknuepft-${new Date(U.at).toLocaleDateString("sv-SE")}.xlsx`, new Blob([XL.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  U.excel = true;
}

// ---------- Löschen: je Listung frisch lesen → sichern → löschen → nachlesen
const read = async (X, E, r, del) => { try { const x = await E.cmApi(X, "stock/article/" + r.id, null, del ? { ext: { unl: true, game: r.game } } : {}); if (x.data && !("article" in x.data)) throw new Error("Cardmarket: unerwartete Antwort"); return { a: arr(x.data, "article").find(a => String(a.idArticle) === r.id && +a.count > 0) || null, del: x.del }; } catch (e) { if ([400, 404, 410].includes(e.status)) return { a: null, odd: e.status === 400 }; throw e; } };
async function remove(X, E, ids, test) {
  U.confirm = null; U.note = ""; U.log = []; U.stop = false; const say = t => { U.busy = t; X.rerender(); };
  if (!X.isBoss()) throw new Error("Nur Tommy (mit PIN angemeldet) kann Listungen löschen.");
  if (!fresh()) throw new Error("Die Liste ist älter als 12 Stunden. Bitte neu erstellen.");
  if (!U.excel) throw new Error("Zuerst die Excel-Datei herunterladen und ansehen.");
  let L = U.res.cmp.filter(r => ids.includes(r.id) && r.st !== "ok" && !r.lock); if (!L.length) throw new Error("Nichts ausgewählt.");
  if (test ? L.length !== 1 : !U.tested) throw new Error("Zuerst eine einzelne Listung zum Test löschen.");
  // Inzwischen verknüpft? Links frisch aus etron; deutlich weniger als vorhin = Lesefehler
  say("Hersteller-Links noch einmal prüfen …"); const { links } = await readLinks(X, E, Math.max(100, Math.floor(U.res.links.length * 0.9)));
  const now = new Map(compare(L, links).map(r => [r.id, r])), skip = (r, why) => U.log.push(`${r.name}: ${why}`);
  L = L.filter(r => { const n = now.get(r.id), ok = n.st === r.st && n.why === r.why; if (!ok) skip(r, "übersprungen, der Link in etron hat sich geändert"); return ok; });
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-"); let done = 0, was = 0, still = 0, fail = "";
  const drop = r => { U.gone.add(r.id); U.on.delete(r.id); U.res.cmp = U.res.cmp.filter(x => x.id !== r.id); };
  for (let i = 0; i < L.length && !fail && !U.stop; i += CHUNK) {
    const part = [], P = L.slice(i, i + CHUNK);
    for (let k = 0; k < P.length; k++) { say(`Listung ${i + k + 1} von ${L.length} prüfen …`); const r = P[k], x = await read(X, E, r, true);
      if (!x.a) { if (x.odd) skip(r, "übersprungen, von Cardmarket nicht lesbar"); else { was++; drop(r); } continue; } if (+x.a.idProduct !== r.pid) { skip(r, "übersprungen, andere Produktnummer"); continue; }
      // Verknüpfung noch einmal mit der frisch gelesenen Sprache prüfen, nicht nur mit den Angaben aus der Bestandsliste
      const lg = +x.a.language?.idLanguage || 0, c = compare([{ ...r, idLanguage: lg, en: String(x.a.product?.enName || r.en) }], links)[0];
      if (!lg) { skip(r, "übersprungen, Sprache nicht lesbar"); continue; } if (c.st !== r.st || c.why !== r.why) { skip(r, c.st === "ok" ? "übersprungen, ist in etron verknüpft" : "übersprungen, Angaben auf Cardmarket haben sich geändert"); continue; }
      if (x.a.inShoppingCart === true) { skip(r, "übersprungen, liegt gerade in einem Warenkorb"); continue; }
      if (x.del !== "ok") { skip(r, "gesperrt: " + (x.del || "die Erweiterung hat nicht zugestimmt")); continue; } part.push({ r, a: x.a }); }
    if (U.stop) break; if (!part.length) continue;
    say("Sicherung in der Dropbox speichern …"); // ohne gespeicherte Datei wird nichts gelöscht
    await X.writeFile(`cardmarket-geloescht-${stamp}-${i / CHUNK + 1}.json`, { stand: new Date().toISOString(), hinweis: "Nicht verknüpfte Listungen auf Cardmarket vor dem Löschen", listungen: part.map(({ r, a }) => ({ idArticle: r.id, idProduct: r.pid, name: r.name, spiel: r.game, menge: +a.count, preis: +a.price || 0, sprache: lang(r), idLanguage: r.idLanguage, kommentar: String(a.comments || "") })) }, null);
    say(`Löschen … ${i + 1} bis ${i + P.length} von ${L.length}`);
    try { await E.cmDelete(X, part.map(({ r, a }) => ({ id: r.id, count: +a.count }))); } catch (e) { fail = e.message || String(e); }
    // Kontrolle immer, auch nach einem Fehler (dann ist unklar, was schon gelöscht wurde)
    for (let k = 0; k < part.length; k++) { say(`Kontrolle … ${k + 1} von ${part.length}`); const { r } = part[k]; let x; try { x = await read(X, E, r); } catch (e) { fail = `${fail ? fail + " " : ""}Die Kontrolle hat nicht geklappt (${e.message || e}). Bitte später erneut versuchen, schon gelöschte Listungen werden dann erkannt.`; break; }
      if (x.a) { still++; skip(r, `noch zu sehen (${x.a.count} Stück)`); } else { done++; drop(r); } }
  }
  X.dlog("INFO", `Cardmarket nicht verknüpft: ${done} gelöscht, ${was} schon weg, ${still} noch da, ${U.log.length} Hinweise${fail ? ", Abbruch: " + fail : ""}`);
  const txt = `${done} gelöscht${was ? `, ${was} waren schon weg` : ""}${U.log.length ? `, ${U.log.length} nicht gelöscht (siehe unten)` : ""}`;
  if (fail) throw new Error(`Abgebrochen: ${fail} Bisher ${txt}.`);
  if (test) { if (!done) throw new Error(was ? "Diese Listung war schon weg. Bitte eine andere zum Test nehmen." : `Test nicht bestätigt: ${U.log[0] || "nichts gelöscht"}`); U.tested = true; U.note = `✓ Test erfolgreich: „${L[0].name}“ ist weg. Jetzt kannst du die ausgewählten löschen.`; }
  else U.note = `${U.stop ? "Angehalten: " : "✓ Fertig: "}${txt}. Sicherung: cardmarket-geloescht-${stamp}-….json`;
}
async function run(X, E, fn) {
  if (U.busy) return; U.busy = "…"; U.err = ""; E.reset(); X.rerender();
  try { await fn(); } catch (e) { U.err = e.message || String(e); X.dlog("WARN", "Cardmarket nicht verknüpft: " + U.err); }
  U.busy = ""; X.rerender();
}

// ---------- Anzeige
const rowsOf = v => (U.res?.cmp || []).filter(r => v === "u" ? r.st === "pruef" : r.st === "neu" && r.type === v).sort(order);
const picked = () => (U.res?.cmp || []).filter(r => r.st !== "ok" && U.on.has(r.id));
export function unlHtml(X, E) {
  const s = X.esc, dis = U.busy ? "disabled" : "", n = v => v.toLocaleString("de-AT");
  if (!X.isBoss()) return `<p class="muted">Nur für Tommy (mit PIN angemeldet).</p>`;
  const ext = X.extVer(), low = !ext || ext === "true" || E.verLess(ext, UNL_EXT), dbx = canStore(X), oldDel = !low && E.verLess(ext, UNL_DEL_EXT);
  let h = `<div class="note">Alles Zubehör und Sealed, das auf Cardmarket gelistet ist, aber in etron keinen Hersteller-Link hat. Einzelkarten sind ausgeschlossen. Zuerst die Excel-Datei ansehen, gelöscht wird erst danach auf deinen Klick mit PIN.</div>
    ${low ? `<div class="note bad">Dafür braucht es die Chrome-Erweiterung ab Version ${UNL_EXT} (jetzt: ${s(ext && ext !== "true" ? ext : "unbekannt")}). <a href="download/erweiterung-${UNL_DEL_EXT}.zip">ZIP ${UNL_DEL_EXT} herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>` : ""}${dbx ? "" : `<div class="note bad">Dafür muss die App mit der Dropbox verbunden sein.</div>`}
    <div class="row" style="gap:8px;margin:6px 0;flex-wrap:wrap"><button class="sm ${U.res ? "" : "pri"}" id="cu-load" ${dis || (low || !dbx ? "disabled" : "")}>${U.res ? "↻ Liste neu erstellen" : "Liste erstellen"}</button>${U.res ? `<button class="sm ${U.excel ? "" : "pri"}" id="cu-xls" ${dis}>Excel herunterladen</button>` : ""}${U.busy ? `<span class="muted">${s(U.busy)}</span><button class="sm" id="cu-stop" ${U.stop ? "disabled" : ""} ${/Listung|Löschen|Kontrolle|Sicherung/.test(U.busy) ? "" : "hidden"}>Anhalten</button>` : U.res ? "" : `<span class="muted">Dauert ein paar Minuten, solange bitte auf dieser Seite bleiben. Geht einmal pro Stunde.</span>`}</div>
    ${U.err ? `<div class="note bad">${s(U.err)}</div>` : ""}${U.note ? `<div class="note"><b>${s(U.note)}</b></div>` : ""}${U.log.length ? `<details class="note" open><summary>${U.log.length} nicht gelöscht</summary><ul>${U.log.slice(0, 200).map(t => `<li>${s(t)}</li>`).join("")}</ul></details>` : ""}`;
  if (!U.res) return h;
  const R = U.res, z = rowsOf("z"), se = rowsOf("s"), u = rowsOf("u"), V = rowsOf(U.show), P = picked(), cf = U.confirm, cfL = cf ? R.cmp.filter(r => cf.ids.includes(r.id)) : [], act = !dis && !low && !oldDel && !R.noId && U.excel && fresh();
  if (oldDel) h += `<div class="note bad">Liste und Excel gehen schon. Zum <b>Löschen</b> braucht es die Chrome-Erweiterung ab Version ${UNL_DEL_EXT} (jetzt: ${s(ext)}). <a href="download/erweiterung-${UNL_DEL_EXT}.zip">ZIP ${UNL_DEL_EXT} herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>`;
  h += `<p>Stand ${time(U.at)} (${s(R.mb)}): <b>${z.length + se.length} Listungen mit ${n(sum(z) + sum(se))} Stück ohne Link in etron</b>, dazu ${u.length} unsichere. Verknüpft: ${n(R.cmp.filter(r => r.st === "ok").length)}, davon ${R.diff.length} Artikel mit anderer Menge als in etron (Blatt „Menge weicht ab“).</p>
    <p class="muted">Enthaltene Spiele: ${s(R.games.map(gameName).join(", "))}</p>${R.games.every(g => g === 1 || g === ACC_GAME) ? `<div class="note bad">Cardmarket hat außer Zubehör nur Magic geliefert. Andere Spiele fehlen in dieser Liste, auch im Blatt „Verknüpft, nicht gelistet“.</div>` : ""}
    ${R.noId ? `<div class="note bad">Cardmarket liefert in der Liste keine Listungsnummern, löschen geht damit nicht.</div>` : ""}${R.unknown.length ? `<p class="muted">${R.unknown.length} Listungen stehen in keinem Cardmarket-Katalog (Blatt „Nicht zuordenbar“), sie bleiben unberührt.</p>` : ""}${R.conds ? `<p class="muted">${R.conds} weitere Listungen haben einen Kartenzustand und sind deshalb ausgeschlossen, obwohl sie in keinem Einzelkarten-Katalog stehen.</p>` : ""}
    <div class="row" style="gap:6px;flex-wrap:wrap">${[["z", "Zubehör", z], ["s", "Sealed", se], ["u", "Unsicher", u]].map(([k, t, L]) => `<button class="sm ${U.show === k ? "pri" : ""}" data-cushow="${k}">${t} (${L.length})</button>`).join("")}<span style="flex:1"></span><button class="sm" id="cu-on" ${dis}>Alle hier auswählen</button><button class="sm" id="cu-off" ${dis}>Alle hier abwählen</button></div>
    ${U.show === "s" ? `<p class="muted">Sealed ist nicht vorausgewählt: Hier können Artikel dabei sein, die du absichtlich von Hand mit kleiner Menge gelistet hast.</p>` : ""}
    <p>${!U.excel ? "<b>Zuerst die Excel-Datei herunterladen und ansehen.</b> " : U.tested ? "" : "<b>Schritt 1:</b> Bei einer Zeile „Test: nur diese löschen“ drücken. <b>Schritt 2:</b> Danach wird der Knopf für alle frei. "}<button class="sm danger" id="cu-all" ${act && U.tested && P.length ? "" : "disabled"}>Ausgewählte löschen (${P.length} mit ${n(sum(P))} Stück)</button></p>`;
  if (cf) { const c = t => cfL.filter(r => r.type === t).length;
    h += `<div class="note bad"><b>${cfL.length === 1 ? `„${s(cfL[0].name)}“ (${cfL[0].count} Stück)` : `${cfL.length} Listungen mit ${n(sum(cfL))} Stück (${c("z")} Zubehör, ${c("s")} Sealed, davon ${cfL.filter(r => r.st === "pruef").length} unsichere)`} auf Cardmarket endgültig löschen?</b> Preis, Menge und Sprache werden vorher in der Dropbox gesichert.
    <div class="row" style="gap:6px;margin-top:6px"><input id="cu-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="PIN" style="width:90px"><button class="sm danger" id="cu-ok" ${dis}>Ja, löschen</button><button class="sm" id="cu-no">Abbrechen</button></div></div>`; }
  h += V.length ? `<div class="tablebox"><table><thead><tr><th></th><th>Cardmarket-Listung</th><th>Spiel</th><th>Preis</th><th>Menge</th><th></th></tr></thead><tbody>${V.map(r => `<tr><td><input type="checkbox" data-cusel="${s(r.id)}" ${U.on.has(r.id) ? "checked" : ""} ${dis || (r.id && !r.lock ? "" : "disabled")}></td><td>${s(r.name)} <span class="muted" style="font-size:.85em">${s([r.cat, lang(r), r.comments].filter(Boolean).join(" · "))}</span>${r.why ? `<br><span class="bad" style="font-size:.85em">${s(r.why)}</span>` : ""}</td><td>${s(gameName(r.game))}</td><td>${E.eur(r.price)}</td><td>${r.count}</td><td>${U.tested || !act || !r.id || r.lock ? "" : `<button class="sm" data-cutest="${s(r.id)}">Test: nur diese löschen</button>`}</td></tr>`).join("")}</tbody></table></div>` : `<p class="ok">Hier ist nichts zu tun.</p>`;
  return h;
}
export function bindUnl(app, X, E) {
  const q = x => app.querySelector(x), all = x => app.querySelectorAll(x), on = (x, f) => { const b = q(x); if (b) b.onclick = f; };
  on("#cu-load", () => run(X, E, async () => { U.note = ""; U.log = []; U.confirm = null; U.res = null; await load(X, E); }));
  on("#cu-xls", () => run(X, E, () => excel(X)));
  on("#cu-stop", () => { U.stop = true; X.rerender(); });
  all("[data-cushow]").forEach(b => b.onclick = () => { U.show = b.dataset.cushow; X.rerender(); });
  const set = v => { for (const r of rowsOf(U.show)) if (r.id && !r.lock) v ? U.on.add(r.id) : U.on.delete(r.id); U.confirm = null; X.rerender(); };
  on("#cu-on", () => set(true)); on("#cu-off", () => set(false));
  all("[data-cusel]").forEach(b => b.onchange = () => { b.checked ? U.on.add(b.dataset.cusel) : U.on.delete(b.dataset.cusel); U.confirm = null; X.rerender(); });
  const ask = (ids, test) => { U.confirm = { ids, test }; X.rerender(); setTimeout(() => document.getElementById("cu-pin")?.focus(), 0); };
  all("[data-cutest]").forEach(b => b.onclick = () => ask([b.dataset.cutest], true));
  on("#cu-all", () => ask(picked().map(r => r.id), false)); on("#cu-no", () => { U.confirm = null; X.rerender(); });
  const ok = q("#cu-ok"); if (ok) ok.onclick = async () => { const cf = U.confirm; if (!cf || U.busy) return; ok.disabled = true;
    if (!(await X.checkPin(String(q("#cu-pin")?.value || "").trim()))) { X.toast("PIN falsch."); ok.disabled = false; const el = q("#cu-pin"); if (el) { el.value = ""; el.focus(); } return; }
    if (U.confirm !== cf) return; run(X, E, () => remove(X, E, cf.ids, cf.test)); };
}
