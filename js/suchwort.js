// Suchbegriffe je Webshop-Kategorie (Tommy, 28.12.2026): eigene Seite.
// - Je Kategorie eine Zeile mit Begriffen. Sie gelten auch für alle Unterkategorien und auf Wunsch für Artikel mit einem Wort im Namen
//   (z. B. „dice“, damit auch Plüschwürfel aus einer anderen Kategorie „Würfel“ bekommen).
// - Eintragen und Importieren ändert nur den Entwurf. Nach etron geschrieben wird erst nach Prüfung, Vorschau und Bestätigung.
// - Bestätigte Begriffe (ok) bekommen neue Artikel gleich beim Anlegen und der tägliche Abgleich ergänzt sie. Entfernt wird nur nach Bestätigung.
// Kategorien werden über die etron-ID gemerkt: Namen und Oberkategorien dürfen sich ändern. Es werden keine Kundendaten gelesen.
import { KW, TCG, TS, readCats, tcgCfg } from './tcg.js';
import { lev } from './namen.js';

const DIR = "suchbegriffe-sicherungen", KEEP = 20;
const low = s => String(s || "").trim().toLowerCase();
const idOf = v => Array.isArray(v) ? +v[0] || 0 : +v || 0;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const uniq = L => { const s = new Set(); return L.filter(w => !s.has(low(w)) && s.add(low(w))); }; // erste Schreibweise bleibt
const terms = s => uniq(String(s ?? "").split(/[,;\n]/).map(x => x.replace(/\s+/g, " ").trim()).filter(x => x.length >= 2));
const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const swCfg = X => ({ on: true, last: "", rows: {}, ok: {}, old: [], okAt: "", okBy: "", run: null, ...(X.config()?.suchwort || {}) });
const save = (X, v) => X.patchConfig("suchwort", v);

// ---------- Rechnen (ohne etron testbar)
// Zeilen eines etron-Felds; Komma und Strichpunkt trennen auch („0,75“ nicht)
export const kwLines = s => String(s || "").split(/\n|;|,(?!\d)/).map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean);
const sameKw = (a, b) => kwLines(a).join("\n") === kwLines(b).join("\n");
const isTidy = s => { const a = String(s || "").split("\n").map(x => x.trim()).filter(Boolean), b = uniq(kwLines(s)); return a.length === b.length && a.every((x, i) => x === b[i]); };

// Kategoriebaum: id → { name, path, fam:Set (sie selbst + alle darunter), up:[Oberkategorien] }
export function swTree(cats) {
  const by = new Map(cats.map(c => [c.id, c])), T = new Map();
  for (const c of cats) { const up = [], seen = new Set([c.id]); let p = by.get(c.parent); while (p && !seen.has(p.id)) { seen.add(p.id); up.push(p); p = by.get(p.parent); } T.set(c.id, { id: c.id, name: c.name.trim(), path: [...up.map(x => x.name.trim()).reverse(), c.name.trim()].join(" / "), up: up.map(x => x.id), fam: new Set([c.id]) }); }
  for (const t of T.values()) for (const u of t.up) T.get(u).fam.add(t.id);
  return T;
}
const nameRe = n => n?.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${n.map(w => reEsc(w.trim()).replace(/\s+/g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`, "iu") : null;
const rowsOf = R => Object.entries(R || {}).map(([id, r]) => ({ id: +id, w: r?.w || [], n: r?.n || [], f: r?.f || null })).filter(r => r.id && r.w.length);
// Welche Kategorie-Zeilen gelten für einen Artikel? Bestätigte Zeilen merken sich ihre Unterkategorien (f): Kommt durch einen Umbau
// eine andere Kategorie darunter, gilt der Begriff dort erst nach neuer Bestätigung.
const matcher = (R, T) => { const L = rowsOf(R).map(r => ({ ...r, fam: r.f && T.has(r.id) ? new Set(r.f.filter(i => T.get(r.id).fam.has(i))) : T.get(r.id)?.fam, re: nameRe(r.n) })).filter(r => r.fam); return a => L.filter(r => a.pubs.some(id => r.fam.has(id)) || r.re?.test(a.name)); };
export const gKey = (id, w) => id + "|" + low(w);

// Neue Werte je Artikel. add: Set der erlaubten „Kategorie|Begriff“ (null = alle), del: Begriff → Set der Artikel aus der Vorschau, bei denen er weg soll, tidy: Schreibweise der Liste ordnen
export function swApply(arts, R, T, { add = null, del = new Map(), tidy = false } = {}) {
  const M = matcher(R, T), out = [];
  for (const a of arts) {
    const want = uniq(M(a).flatMap(r => r.w.filter(w => !add || add.has(gKey(r.id, w))))), have = kwLines(a.kw), hs = new Set(have.map(low)), wl = new Set(want.map(low));
    const miss = want.filter(w => !hs.has(low(w))), gone = h => !!del.get(low(h))?.has(a.id) && !wl.has(low(h)), drop = have.some(gone), ord = tidy && !isTidy(a.kw);
    if (!miss.length && !drop && !ord) continue;
    const base = drop || ord ? uniq(have).filter(h => !gone(h)).join("\n") : String(a.kw || "").replace(/\s+$/, "");
    out.push({ id: a.id, before: a.kw || "", after: [base, ...miss].filter(Boolean).join("\n") });
  }
  return out;
}

// Alle je bestätigten „Kategorie + Begriff“, damit die App sie später auch wieder entfernen kann
export const swOld = cfg => [...new Map([...(cfg.old || []), ...rowsOf(cfg.ok).flatMap(r => r.w.map(w => ({ id: r.id, w: low(w), n: r.n })))].map(o => [gKey(o.id, o.w), o])).values()];

// Vorschau: was käme dazu, was könnte weg
export function swPlan(arts, cfg, T, tcgW = new Set()) {
  const M = matcher(cfg.rows, T), add = new Map(), del = new Map(), tidy = [];
  for (const r of rowsOf(cfg.rows)) for (const w of r.w) add.set(gKey(r.id, w), { id: r.id, w, neu: [], da: 0, name: 0 });
  // früher bestätigte Begriffe, die in ihrer Zeile nicht mehr stehen
  const old = swOld(cfg).filter(o => !(cfg.rows[o.id]?.w || []).some(w => low(w) === o.w)), OM = old.map(o => ({ w: o.w, hit: matcher({ [o.id]: { w: [o.w], n: o.n } }, T) }));
  const vocab = new Set([...rowsOf(cfg.rows).flatMap(r => r.w.map(low)), ...old.map(o => o.w)]);
  for (const a of arts) {
    const L = M(a), have = new Set(kwLines(a.kw).map(low)), want = new Set();
    for (const r of L) { const viaName = !a.pubs.some(id => r.fam.has(id)); for (const w of r.w) { want.add(low(w)); const g = add.get(gKey(r.id, w)); have.has(low(w)) ? g.da++ : g.neu.push(a.id); if (viaName) g.name++; } }
    for (const h of have) if (!want.has(h) && !tcgW.has(h) && vocab.has(h)) { const o = OM.some(x => x.w === h && x.hit(a).length), k = (o ? "o|" : "x|") + h; if (!del.has(k)) del.set(k, { k, w: h, old: o, ids: [] }); del.get(k).ids.push(a.id); }
    if (!isTidy(a.kw)) tidy.push(a.id);
  }
  return { add: [...add.values()], del: [...del.values()], tidy };
}

// Prüfung: ergibt der Begriff Sinn? lvl 2 = geht nicht, 1 = bitte ansehen
export function swCheck(arts, cfg, T) {
  const out = new Map(), R = rowsOf(cfg.rows), put = (id, w, lvl, t) => { const k = gKey(id, w); if (!out.has(k)) out.set(k, []); out.get(k).push({ lvl, t }); };
  const names = [...T.values()].map(t => ({ id: t.id, l: low(t.name), n: t.name })).filter(x => x.l.length >= 3);
  const hay = arts.map(a => low(a.name) + "\n" + low(a.kw)), hit = new Map(), hits = l => { if (!hit.has(l)) hit.set(l, arts.map((a, i) => hay[i].includes(l) ? i : -1).filter(i => i >= 0)); return hit.get(l); };
  const kwAll = uniq(arts.flatMap(a => kwLines(a.kw))), above = (a, b) => !!T.get(a)?.fam.has(b); // a ist b oder liegt darüber
  const related = (a, b) => a === b || !!T.get(a)?.fam.has(b) || !!T.get(b)?.fam.has(a);
  for (const r of R) {
    const t = T.get(r.id), re = nameRe(r.n); if (!t) { for (const w of r.w) put(r.id, w, 2, "Diese Kategorie gibt es in etron nicht mehr"); continue; }
    const inside = arts.map(a => a.pubs.some(id => t.fam.has(id)) || !!re?.test(a.name)), nIn = inside.filter(Boolean).length;
    const noName = r.n.filter(n => { const x = nameRe([n]); return !arts.some(a => x.test(a.name)); });
    for (const w of r.w) {
      const l = low(w), H = hits(l), out1 = H.filter(i => !inside[i]).length;
      if (!nIn) put(r.id, w, 1, "In dieser Kategorie ist kein Artikel im Webshop");
      if (l.length < 3) put(r.id, w, 1, "Sehr kurz, steckt leicht in anderen Wörtern");
      if (out1 >= 20 && out1 > nIn) put(r.id, w, 1, `Sehr allgemein: kommt auch bei ${out1} anderen Artikeln vor`);
      const dup = R.filter(o => o.id !== r.id && o.w.some(x => low(x) === l)), up = dup.find(o => t.up.includes(o.id));
      if (up) put(r.id, w, 1, `Doppelt: gilt schon über „${T.get(up.id).name}“`);
      const side = dup.filter(o => T.get(o.id) && !related(o.id, r.id)); if (side.length) put(r.id, w, 1, `Steht auch bei „${side.map(o => T.get(o.id).path).slice(0, 3).join("“, „")}“`);
      // „games workshop“ enthält „orks“: Wer „orks“ sucht, fände dann auch diese Artikel
      const parts = l.split(/\s+/), cand = [...names.filter(x => !above(x.id, r.id)).map(x => x.l), ...R.filter(o => !above(o.id, r.id)).flatMap(o => o.w.map(low))].filter(x => x.length >= 3 && x !== l);
      const emb = [...new Set(cand.filter(x => !/\s/.test(x) && parts.some(p => p.indexOf(x) > 0)))].slice(0, 3);
      if (emb.length) put(r.id, w, 1, `Enthält „${emb.join("“, „")}“: Wer das sucht, findet dann auch diese Artikel`);
      if (l.length >= 5) { const known = [...names.map(x => x.n), ...R.flatMap(o => o.w), ...kwAll].filter(x => low(x).length >= 5 && low(x) !== l), ty = known.find(x => { const k = low(x); return Math.abs(k.length - l.length) <= 1 && lev(k, l) === 1 && !k.startsWith(l) && !l.startsWith(k); }) || known.find(x => swapped(low(x), l)); if (ty) put(r.id, w, 1, `Tippfehler? Fast gleich wie „${ty}“`); }
      if (noName.length) put(r.id, w, 1, `Kein Artikel mit „${noName.join("“, „")}“ im Namen gefunden`);
    }
  }
  return out;
}
// zwei Nachbarbuchstaben vertauscht („Würfle“)
const swapped = (a, b) => { if (a.length !== b.length || a === b) return false; let i = 0; while (a[i] === b[i]) i++; return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); };

// Import: Tabelle (Zeilen × Spalten) → Zeilen je Kategorie. Leere Begriffe lassen die Zeile unverändert.
export function swImport(sheets, T) {
  const nz = s => low(s).replace(/\s*[/›>|]\s*/g, "/").replace(/\s+/g, " "), byPath = new Map(), byName = new Map();
  for (const t of T.values()) { { const k = nz(t.path); byPath.set(k, byPath.has(k) ? 0 : t.id); } const k = nz(t.name); byName.set(k, byName.has(k) ? 0 : t.id); }
  for (const { rows } of sheets) {
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const H = (rows[h] || []).map(low), cN = H.findIndex(x => /im namen/.test(x)), cW = H.findIndex((x, i) => i !== cN && /suchbegriff|suchwort|keyword/.test(x)), cC = H.findIndex((x, i) => i !== cN && i !== cW && /kategorie/.test(x) && !/\bid\b|nummer/.test(x)), cI = H.findIndex(x => /kategorie/.test(x) && /\bid\b|nummer/.test(x));
      if (cW < 0 || (cC < 0 && cI < 0)) continue;
      const set = {}, miss = []; let empty = 0; // n fehlt ohne Spalte „im Namen“: dann bleibt der vorhandene Eintrag
      for (const r of rows.slice(h + 1)) {
        const nm = String(r[cC] ?? "").trim(), w = terms(r[cW]), n = cN >= 0 ? terms(r[cN]) : null; const raw = cI >= 0 ? parseInt(r[cI], 10) || 0 : 0; if (!nm && !raw) continue; if (!w.length) { empty++; continue; }
        const id = T.has(raw) ? raw : byPath.get(nz(nm)) || byName.get(nz(nm)) || 0; if (!id) { miss.push(nm || "ID " + raw); continue; }
        const x = set[id]; set[id] = { w: uniq([...(x?.w || []), ...w]), ...(n ? { n: uniq([...(x?.n || []), ...n]) } : {}) };
      }
      return { set, miss, empty };
    }
  }
  return null;
}

// ---------- etron
const Z = { cats: null, T: null, at: 0, busy: "", err: "", plan: null, res: null, imp: null, q: "", only: false, tick: null, arts: null, fail: 0, wait: Promise.resolve() };
const list = async (X, c, model, params) => X.ewList(await X.ewCall(c, "GET", "/search_read/" + model, params));
const conn = async X => { const c = await X.ewCfg(); if (!c || !c.key) throw new Error("etron-Zugang ist nicht eingerichtet (Einstellungen → etron-Schnittstelle)."); return c; };
async function tree(X, c) { const cats = await readCats(X, c); Z.cats = cats; Z.T = swTree(cats); Z.at = Date.now(); return Z.T; }
const toArts = L => L.map(toArt).filter(a => !a.odd); // unerwarteter Inhalt: Artikel nie anfassen
const toArt = r => { if (!(KW in r)) throw new Error("etron liefert das Feld für Suchbegriffe nicht, nichts geändert."); return { id: +r.id, name: String(r.name || ""), pubs: (Array.isArray(r.public_categ_ids) ? r.public_categ_ids : []).map(idOf).filter(Boolean), kw: typeof r[KW] === "string" ? r[KW] : "", odd: !!r[KW] && typeof r[KW] !== "string" }; };
const FIELDS = ["id", "name", "public_categ_ids", KW];
async function readArts(X, c) { const rows = await list(X, c, "product.template", { domain: [["is_published", "=", true]], fields: FIELDS, limit: 10000 }); if (!rows.length || rows.length >= 10000) throw new Error("Artikel nicht vollständig lesbar, nichts geändert."); return toArts(rows); }
async function readIds(X, c, ids) { const o = []; for (const p of chunks(ids, 80)) o.push(...toArts(await list(X, c, "product.template", { domain: [["id", "in", p], ["active", "in", [true, false]]], fields: FIELDS, limit: 200 }))); return o; }
// Schreiben: gleiche Werte zusammen, höchstens 100 Artikel je Aufruf
async function writeKw(X, c, L, tick) {
  const G = new Map(), errs = []; let done = 0; for (const x of L) { if (!G.has(x.after)) G.set(x.after, []); G.get(x.after).push(x.id); }
  const wr = async (ids, v) => { try { await X.ewCall(c, "POST", "/call/product.template/write", null, { ids, args: [{ [KW]: v || false }], kwargs: {} }); done += ids.length; tick?.(done); } catch (e) { if (ids.length > 1) for (const id of ids) await wr([id], v); else errs.push(`Artikel ${ids[0]}: ` + String(e.message || e).slice(0, 160)); } };
  for (const [v, ids] of G) for (const p of chunks(ids, 100)) await wr(p, v);
  return { done, errs };
}
const tcgWordSet = X => { const w = tcgCfg(X).words; return new Set(TCG.flatMap(g => [...g.words, ...(Array.isArray(w[g.k]) ? w[g.k] : [])]).map(low)); };
// Ein Lauf nach dem anderen, auch gemeinsam mit dem Abgleich der Sammelkartenspiele (beide schreiben dasselbe Feld)
async function locked(X, txt, fn, quiet) {
  if (TS.busy) { if (!quiet) X.toast("Gerade läuft schon ein Abgleich, bitte kurz warten."); return null; }
  TS.busy = true; Z.busy = txt; Z.err = ""; if (!quiet) X.rerender();
  try { return await fn(); } catch (e) { const m = String(e.message || e).slice(0, 300); X.dlog("WARN", "Suchbegriffe: " + m); if (quiet) Z.fail = Date.now(); else Z.err = m; return null; }
  finally { TS.busy = false; Z.busy = ""; X.rerender(); }
}
// Entwurf ändern: nacheinander und immer auf dem neuesten Dropbox-Stand, damit Eingaben von einem anderen PC nicht verloren gehen
const saveRows = (X, fn) => Z.wait = Z.wait.catch(() => {}).then(async () => { try { await X.freshConfig(); } catch (e) {} return save(X, { rows: fn({ ...swCfg(X).rows }) }); });
const say = (X, t) => { Z.busy = t; X.rerender(); };

export const swPreview = X => locked(X, "Artikel und Kategorien werden aus etron gelesen …", async () => {
  Z.res = null; await Z.wait.catch(() => {}); const c = await conn(X), T = await tree(X, c), arts = await readArts(X, c), cfg = swCfg(X), P = swPlan(arts, cfg, T, tcgWordSet(X)), chk = swCheck(arts, cfg, T);
  Z.arts = new Map(arts.map(a => [a.id, a.name]));
  Z.plan = { at: new Date().toLocaleString("de-AT"), key: JSON.stringify(cfg.rows), total: arts.length, ...P, chk, addOn: new Set(P.add.filter(g => !(chk.get(gKey(g.id, g.w)) || []).some(x => x.lvl === 2)).map(g => gKey(g.id, g.w))), delOn: new Set(P.del.filter(g => g.old).map(g => g.k)), tidyOn: P.tidy.length > 0 };
  return Z.plan;
});
// Welche Artikel ändern sich mit der aktuellen Auswahl?
const planIds = p => { const s = new Set(); for (const g of p.add) if (p.addOn.has(gKey(g.id, g.w))) g.neu.forEach(i => s.add(i)); for (const g of p.del) if (p.delOn.has(g.k)) g.ids.forEach(i => s.add(i)); if (p.tidyOn) p.tidy.forEach(i => s.add(i)); return s; };

export const swConfirm = X => locked(X, "Sicherung wird angelegt …", async () => {
  const p = Z.plan; if (!p) return null; const c = await conn(X);
  if (!await X.freshConfig()) throw new Error("Dropbox ist gerade nicht abgeglichen, darum nichts geändert.");
  const cfg = swCfg(X); if (JSON.stringify(cfg.rows) !== p.key) { Z.plan = null; throw new Error("Die Begriffe wurden inzwischen geändert, nichts geschrieben. Bitte noch einmal prüfen."); }
  const T = await tree(X, c), ids = [...planIds(p)], arts = await readIds(X, c, ids);
  const del = new Map(); for (const g of p.del) if (p.delOn.has(g.k)) del.set(g.w, new Set([...(del.get(g.w) || []), ...g.ids]));
  const L = swApply(arts, cfg.rows, T, { add: p.addOn, del, tidy: p.tidyOn });
  if (rowsOf(cfg.rows).some(x => !T.has(x.id) && x.w.some(w => p.addOn.has(gKey(x.id, w))))) { Z.plan = null; throw new Error("Eine Kategorie gibt es in etron nicht mehr, nichts geschrieben. Bitte noch einmal prüfen."); }
  // Bestätigt ist nur, was angehakt war; Rest bleibt Entwurf
  const ok = {}; for (const r of rowsOf(cfg.rows)) { const w = r.w.filter(x => p.addOn.has(gKey(r.id, x))); if (w.length) ok[r.id] = { w, n: r.n, f: [...T.get(r.id).fam] }; }
  const old = swOld(cfg).filter(o => !(ok[o.id]?.w || []).some(w => low(w) === o.w)).slice(-1000), left = new Set(p.del.filter(g => g.old && !p.delOn.has(g.k)).map(g => g.w));
  const at = new Date(), file = `${DIR}/${today()}_${at.toTimeString().slice(0, 8).replace(/:/g, "-")}.json`;
  await X.provider().write(file, { at: at.toISOString(), by: X.staffName?.() || "", ok: cfg.ok, old: cfg.old || [], items: L }, null);
  const run = { at: at.toLocaleString("de-AT"), file, n: L.length };
  if (!await save(X, { ok, old, okAt: at.toLocaleString("de-AT"), okBy: X.staffName?.() || "", run: L.length ? run : cfg.run })) throw new Error("Bestätigung konnte nicht gespeichert werden, darum nichts in etron geändert.");
  say(X, `${L.length} Artikel werden in etron geschrieben …`);
  const { done, errs } = await writeKw(X, c, L, n => say(X, `${n} von ${L.length} Artikeln geschrieben …`));
  say(X, "Kontrolle: Artikel werden nachgelesen …");
  let bad = 0, blind = ""; try { const now = new Map((await readIds(X, c, L.map(x => x.id))).map(a => [a.id, a.kw])); bad = L.filter(x => !sameKw(now.get(x.id), x.after)).length; } catch (e) { blind = String(e.message || e).slice(0, 160); }
  // gelöschte Begriffe nur noch merken, wenn sie noch bei Artikeln stehen oder die Zeile sie noch enthält (abgehakt)
  if (!errs.length && !bad && !blind) await save(X, { old: old.filter(o => left.has(o.w) || (cfg.rows[o.id]?.w || []).some(w => low(w) === o.w)) });
  Z.res = { at: run.at, n: L.length, done, errs, bad, blind, file }; Z.plan = null; X.dlog(errs.length || bad ? "WARN" : "INFO", `Suchbegriffe: ${L.length} Artikel geplant, ${done} geschrieben, ${bad} abweichend${errs.length ? ", Fehler: " + errs.slice(0, 5).join(" | ") : ""}, Sicherung ${file}`);
  prune(X); return Z.res;
});
async function prune(X) { try { const P = X.provider(), L = (await P.list(DIR)).filter(n => /^\d{4}-\d\d-\d\d_.*\.json$/.test(n)).sort(); if (P.remove) for (const n of L.slice(0, Math.max(0, L.length - KEEP))) await P.remove(`${DIR}/${n}`); } catch (e) {} }

// Letzten Lauf zurücknehmen: nur Artikel, die seitdem niemand geändert hat
export const swUndo = (X, file) => locked(X, "Letzter Lauf wird zurückgenommen …", async () => {
  if (!await X.freshConfig()) throw new Error("Dropbox ist gerade nicht abgeglichen, darum nichts geändert.");
  const run = swCfg(X).run; if (!run?.file || run.file !== file) throw new Error("Inzwischen gab es einen neueren Lauf (anderer PC). Nichts geändert, bitte noch einmal ansehen."); const c = await conn(X), f = await X.provider().read(run.file); if (!f?.data?.items) throw new Error("Sicherung nicht gefunden, nichts geändert.");
  const now = new Map((await readIds(X, c, f.data.items.map(x => x.id))).map(a => [a.id, a.kw])), todo = f.data.items.filter(x => now.get(x.id) !== x.before);
  const L = todo.filter(x => now.has(x.id) && sameKw(now.get(x.id), x.after)).map(x => ({ id: x.id, after: x.before }));
  // zuerst die Bestätigung zurücksetzen, sonst trägt der tägliche Abgleich alles wieder ein
  if (!await save(X, { ok: f.data.ok || {}, old: f.data.old || [], okAt: "", okBy: "" })) throw new Error("Konnte nicht gespeichert werden, nichts geändert.");
  const { done, errs } = await writeKw(X, c, L); if (!errs.length) await save(X, { run: null }); Z.plan = null;
  Z.res = { undo: true, at: new Date().toLocaleString("de-AT"), n: L.length, done, errs, bad: 0, skip: todo.length - L.length }; X.dlog("INFO", `Suchbegriffe: Lauf vom ${run.at} zurückgenommen, ${done} Artikel, ${Z.res.skip} übersprungen, Fehler ${errs.length}`); return Z.res;
});

// Einmal täglich: bestätigte Begriffe bei Artikeln ergänzen, denen sie fehlen. Entfernt nie etwas.
export function swDaily(X) {
  try {
    const cfg = swCfg(X); if (!X.etronOn() || TS.busy || !cfg.on || cfg.last === today() || Date.now() - Z.fail < 60 * 60000 || !rowsOf(cfg.ok).length) return;
    locked(X, "Täglicher Abgleich …", async () => { const c = await conn(X), T = swTree(await readCats(X, c)), L = swApply(await readArts(X, c), cfg.ok, T); const r = await writeKw(X, c, L); if (!await save(X, { last: today() })) Z.fail = Date.now();
      const neu = rowsOf(cfg.ok).filter(r => r.f && T.has(r.id) && [...T.get(r.id).fam].some(i => !r.f.includes(i))).map(r => T.get(r.id).path); if (neu.length) X.dlog("WARN", "Suchbegriffe: neue Unterkategorien, auf der Seite „Suchbegriffe“ neu bestätigen: " + neu.slice(0, 10).join(", ")); X.dlog(r.errs.length ? "WARN" : "INFO", `Suchbegriffe täglich: ${r.done} von ${L.length} Artikeln ergänzt${r.errs.length ? ", Fehler: " + r.errs.slice(0, 3).join(" | ") : ""}`); }, true);
  } catch (e) {}
}
// Neuanlage: Begriffe zusätzlich zu denen des Kartenspiels. Wirft nie.
export async function swForNew(X, c, name, pubs, words) {
  try {
    const cfg = swCfg(X); if (!cfg.on || !rowsOf(cfg.ok).length) return { words, add: [] };
    if (!Z.T || Date.now() - Z.at > 10 * 60000) await tree(X, c);
    const L = swApply([{ id: 1, name: String(name || ""), pubs, kw: words || "" }], cfg.ok, Z.T); if (!L.length) return { words, add: [] };
    const had = new Set(kwLines(words).map(low)); return { words: L[0].after, add: kwLines(L[0].after).filter(w => !had.has(low(w))) };
  } catch (e) { X.dlog("WARN", "Suchbegriffe bei Neuanlage: " + String(e.message || e).slice(0, 160)); return { words, add: [] }; }
}

// ---------- Vorlage und Import
async function template(X) {
  await X.loadXlsx(); const XL = window.XLSX, rows = swCfg(X).rows, L = [...Z.T.values()].sort((a, b) => a.path.localeCompare(b.path, "de"));
  const ws = XL.utils.aoa_to_sheet([["Kategorie-ID", "Kategorie", "Suchbegriffe (mit Komma getrennt)", "Auch Artikel mit diesem Wort im Namen"], ...L.map(t => [t.id, t.path, (rows[t.id]?.w || []).join(", "), (rows[t.id]?.n || []).join(", ")])]);
  ws["!cols"] = [{ wch: 12 }, { wch: 60 }, { wch: 60 }, { wch: 40 }]; const wb = XL.utils.book_new(); XL.utils.book_append_sheet(wb, ws, "Suchbegriffe"); XL.writeFile(wb, `Suchbegriffe-Kategorien-${today()}.xlsx`);
}
async function importFile(X, file) {
  Z.err = ""; Z.imp = null;
  try {
    let sheets; if (/\.(csv|txt)$/i.test(file.name)) sheets = [{ rows: X.parseCsv(await file.text()) }];
    else { await X.loadXlsx(); const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" }); sheets = wb.SheetNames.map(n => ({ rows: window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: "", raw: false }) })); }
    const r = swImport(sheets, await tree(X, await conn(X))); if (!r) throw new Error("Keine Spalten „Kategorie“ und „Suchbegriffe“ gefunden. Am einfachsten geht es mit „Vorlage herunterladen“.");
    const n = Object.keys(r.set).length; if (n && !await saveRows(X, rows => { for (const [id, x] of Object.entries(r.set)) rows[id] = { w: x.w, n: x.n || rows[id]?.n || [] }; return rows; })) throw new Error("Import konnte nicht gespeichert werden.");
    Z.plan = null; Z.res = null; Z.imp = { file: file.name, n, words: Object.values(r.set).reduce((s, x) => s + x.w.length, 0), miss: r.miss, empty: r.empty };
  } catch (e) { Z.err = "Import: " + String(e.message || e).slice(0, 300); }
  X.rerender();
}

// ---------- Seite
export function renderSuchwort(app, X) {
  const esc = X.esc, cfg = swCfg(X), ed = X.canEdit(), dis = Z.busy || TS.busy ? "disabled" : "", T = Z.T;
  if (TS.busy && !Z.busy) { clearTimeout(Z.bt); Z.bt = setTimeout(() => X.rerender(), 3000); } // Abgleich der Sammelkartenspiele läuft
  if (!T && !Z.busy && !Z.err && !Z.tick && X.etronOn()) { Z.tick = 1; Z.busy = "Webshop-Kategorien werden gelesen …"; (async () => { try { await tree(X, await conn(X)); } catch (e) { Z.err = String(e.message || e).slice(0, 300); } Z.busy = ""; X.rerender(); })(); }
  const ids = T ? [...T.keys()] : Object.keys(cfg.rows).map(Number), same = (a, b) => JSON.stringify([(a?.w || []).map(low).sort(), (a?.n || []).map(low).sort()]) === JSON.stringify([(b?.w || []).map(low).sort(), (b?.n || []).map(low).sort()]);
  const all = ids.concat(T ? Object.keys(cfg.rows).map(Number).filter(i => !T.has(i)) : []).map(id => ({ id, path: T?.get(id)?.path || `Kategorie ${id}${T ? " (gibt es in etron nicht mehr)" : ""}`, r: cfg.rows[id] })).sort((a, b) => a.path.localeCompare(b.path, "de"));
  const has = r => !!(r && (r.w?.length || r.n?.length)), nW = all.filter(a => has(a.r)).length, q = low(Z.q);
  const L = all.filter(a => (!Z.only || has(a.r)) && (!q || low(a.path).includes(q) || (a.r?.w || []).some(w => low(w).includes(q))));
  const pill = a => { const o = cfg.ok[a.id]; if (!has(a.r)) return has(o) ? `<span class="pill s-Warteliste">gelöscht, noch nicht bestätigt</span>` : ""; if (!a.r.w?.length) return `<span class="pill s-Warteliste">Suchbegriff fehlt</span>`; if (same(a.r, o) && o?.f && T?.has(a.id) && [...T.get(a.id).fam].some(i => !o.f.includes(i))) return `<span class="pill s-Warteliste">neue Unterkategorie, bitte neu bestätigen</span>`; return same(a.r, o) ? `<span class="pill s-Abgeholt">bestätigt</span>` : `<span class="pill s-Warteliste">noch nicht bestätigt</span>`; };
  const inp = (a, k, ph) => `<input id="sw-${k}-${a.id}" data-sw="${k}:${a.id}" value="${esc((a.r?.[k] || []).join(", "))}" placeholder="${ph}" aria-label="${k === "w" ? "Suchbegriffe" : "Wort im Namen"}: ${esc(a.path)}" style="width:100%;min-width:160px" ${ed ? "" : "disabled"}>`;
  app.innerHTML = `<div class="row spread"><h1>Suchbegriffe</h1></div>
  <p class="sub">Hier trägst du je Webshop-Kategorie Begriffe ein, mit denen Kunden alle Artikel darin finden sollen. Sie gelten auch für alle Unterkategorien. In etron ändert sich erst etwas, wenn du die Prüfung bestätigst.</p>
  ${X.etronOn() ? "" : `<div class="note bad">etron ist nicht verbunden (Erweiterung). Import und Prüfung gehen erst mit Verbindung.</div>`}
  <div class="panel"><div class="row">
    <button id="sw-tpl" ${T ? dis : "disabled"}>Vorlage herunterladen</button>
    ${ed ? `<button id="sw-impb" ${T ? dis : "disabled"}>Excel oder CSV importieren</button><input type="file" id="sw-imp" accept=".xlsx,.xls,.csv,.txt" hidden>
    <button id="sw-run" class="pri" ${X.etronOn() ? dis : "disabled"}>Jetzt alle setzen und korrigieren</button>
    ${cfg.run?.file ? `<button id="sw-undo" ${X.etronOn() ? dis : "disabled"} title="${esc(cfg.run.n)} Artikel">Lauf vom ${esc(cfg.run.at)} zurücknehmen</button>` : ""}` : ""}
    <label class="row" style="gap:6px"><input type="checkbox" id="sw-on" ${cfg.on ? "checked" : ""} ${ed ? "" : "disabled"}> automatisch (Neuanlage und täglich)</label></div>
    <p class="muted" style="margin:8px 0 0">„Jetzt alle setzen und korrigieren“ zeigt zuerst Prüfung und Vorschau. Automatisch laufen nur bestätigte Begriffe, und es wird dabei nur ergänzt.${cfg.okAt ? ` Zuletzt bestätigt: ${esc(cfg.okAt)}${cfg.okBy ? " von " + esc(cfg.okBy) : ""}.` : ""}</p>
    ${Z.busy || TS.busy ? `<div class="note" role="status">${esc(Z.busy || "Ein anderer Abgleich läuft gerade …")}</div>` : ""}${Z.err ? `<div class="note bad">${esc(Z.err)}${T || Z.busy ? "" : ` <button id="sw-cat" class="sm">Noch einmal versuchen</button>`}</div>` : ""}
    ${Z.imp ? `<div class="note ${Z.imp.miss.length ? "bad" : ""}"><b>Import „${esc(Z.imp.file)}“</b>: ${Z.imp.words} Begriffe bei ${Z.imp.n} Kategorien übernommen${Z.imp.empty ? `, ${Z.imp.empty} Zeilen ohne Begriffe übersprungen` : ""}. In etron ist noch nichts geändert.${Z.imp.miss.length ? `<br>Nicht zugeordnet (Kategorie unbekannt oder nicht eindeutig): ${esc(Z.imp.miss.slice(0, 30).join(" | "))}${Z.imp.miss.length > 30 ? " …" : ""}` : ""}</div>` : ""}
    ${Z.res ? `<div class="note ${Z.res.errs.length || Z.res.bad || Z.res.blind ? "bad" : ""}"><b>${Z.res.undo ? "Zurückgenommen" : "Fertig"} ${esc(Z.res.at)}</b>: ${Z.res.done} von ${Z.res.n} Artikeln in etron geschrieben${Z.res.undo ? (Z.res.skip ? `, ${Z.res.skip} inzwischen geänderte Artikel nicht angefasst` : "") : Z.res.blind ? `, <b>Kontrolle nicht möglich</b> (${esc(Z.res.blind)})` : Z.res.bad ? `, <b>${Z.res.bad} weichen bei der Kontrolle ab</b>` : ", Kontrolle ohne Abweichung"}.${Z.res.file ? ` Sicherung in der Dropbox: <span class="mono">${esc(Z.res.file)}</span>` : ""}${Z.res.errs.length ? `<br>${Z.res.errs.slice(0, 20).map(esc).join("<br>")}` : ""}</div>` : ""}
  </div>
  ${Z.plan ? planHtml(X, ed, dis) : ""}
  <div class="panel"><div class="row"><input id="sw-q" value="${esc(Z.q)}" placeholder="Kategorie oder Begriff suchen" style="width:260px"><label class="row" style="gap:6px"><input type="checkbox" id="sw-only" ${Z.only ? "checked" : ""}> nur mit Begriffen</label><span class="muted">${nW} von ${all.length} Kategorien mit Begriffen</span></div>
  ${all.length ? `<div class="tablebox" style="margin-top:8px"><table><thead><tr><th>Kategorie</th><th>Suchbegriffe (mit Komma getrennt)</th><th>Auch Artikel mit diesem Wort im Namen</th><th>Stand</th></tr></thead><tbody>${L.map(a => `<tr><td>${esc(a.path)}</td><td>${inp(a, "w", "")}</td><td>${inp(a, "n", "")}</td><td>${pill(a)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Nichts gefunden.</td></tr>`}</tbody></table></div>` : `<p class="muted">Die Kategorien erscheinen, sobald etron verbunden ist.</p>`}</div>`;
  bind(X);
}
const okTxt = n => n ? `Bestätigen: ${n} Artikel in etron ändern` : "Bestätigen (keine Änderung an Artikeln)";
const warnTxt = p => { const n = p.add.filter(g => p.addOn.has(gKey(g.id, g.w)) && p.chk.get(gKey(g.id, g.w))).length; return n ? `⚠ ${n} markierte Begriffe sind noch angehakt` : ""; };
function planHtml(X, ed, dis) {
  const p = Z.plan, esc = X.esc, nm = id => Z.arts?.get(id) || "ID " + id, path = id => Z.T.get(id)?.path || "Kategorie " + id, n = planIds(p).size;
  const exs = ids => ids.length ? `<details><summary>Artikel zeigen</summary>${ids.slice(0, 60).map(i => `<div>• ${esc(nm(i))}</div>`).join("")}${ids.length > 60 ? `<div class="muted">und ${ids.length - 60} weitere</div>` : ""}</details>` : "";
  const G = [...p.add].sort((a, b) => path(a.id).localeCompare(path(b.id), "de")), warn = G.filter(g => p.chk.get(gKey(g.id, g.w)));
  return `<div class="panel" id="sw-plan"><h2>Prüfung und Vorschau</h2>
  <p class="muted">Stand ${esc(p.at)}, ${p.total} Artikel im Webshop geprüft. In etron ist noch nichts geändert. Was du abhakst, wird nicht geschrieben.</p>
  ${G.length ? `<p>${warn.length ? `<b>${warn.length} von ${G.length} Begriffen bitte ansehen</b>, sie sind unten mit ⚠ markiert.` : `<b>✓ Alle ${G.length} Begriffe sehen sinnvoll aus.</b>`}</p>
  <div class="tablebox"><table><thead><tr><th></th><th>Begriff</th><th>Kategorie</th><th class="n">kommt neu dazu</th><th class="n">schon da</th><th>Prüfung</th></tr></thead><tbody>${G.map((g, i) => { const k = gKey(g.id, g.w), c = p.chk.get(k) || [], bad = c.some(x => x.lvl === 2); return `<tr><td><input type="checkbox" id="sw-a${i}" data-swa="${esc(k)}" aria-label="${esc(g.w)} setzen" ${p.addOn.has(k) ? "checked" : ""} ${bad || !ed ? "disabled" : ""}></td><td><b>${esc(g.w)}</b></td><td>${esc(path(g.id))}</td><td class="n">${g.neu.length}${exs(g.neu)}</td><td class="n">${g.da}</td><td>${c.length ? c.map(x => `<div>${x.lvl === 2 ? "✕" : "⚠"} ${esc(x.t)}</div>`).join("") : "✓ passt"}${g.name ? `<div class="muted">${g.name} Artikel über das Wort im Namen</div>` : ""}</td></tr>`; }).join("")}</tbody></table></div>` : `<p>Es sind noch keine Begriffe eingetragen.</p>`}
  ${p.del.length ? `<h3>Entfernen</h3><p class="muted">Diese Begriffe stehen bei Artikeln, für die sie laut Liste nicht (mehr) gelten. Ohne Häkchen sind Begriffe, die auch jemand von Hand eingetragen haben kann.</p><div class="tablebox"><table><thead><tr><th></th><th>Begriff</th><th class="n">Artikel</th><th>Grund</th></tr></thead><tbody>${p.del.map((g, i) => `<tr><td><input type="checkbox" id="sw-d${i}" data-swd="${esc(g.k)}" aria-label="${esc(g.w)} entfernen" ${p.delOn.has(g.k) ? "checked" : ""} ${ed ? "" : "disabled"}></td><td><b>${esc(g.w)}</b></td><td class="n">${g.ids.length}${exs(g.ids)}</td><td>${g.old ? "aus der Liste gelöscht" : "gilt für diese Artikel laut Liste nicht"}</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${p.tidy.length ? `<label class="row" style="gap:6px;margin-top:8px"><input type="checkbox" id="sw-tidy" ${p.tidyOn ? "checked" : ""} ${ed ? "" : "disabled"}> Schreibweise korrigieren bei ${p.tidy.length} Artikeln (doppelte Begriffe weg, Begriffe mit Komma auf eigene Zeilen)</label>${exs(p.tidy)}` : ""}
  <div class="row" style="margin-top:12px">${ed ? `<button id="sw-ok" class="pri" ${dis}>${okTxt(n)}</button>` : ""}<button id="sw-no" ${dis}>Verwerfen</button><span class="muted" id="sw-wn">${warnTxt(p)}</span></div>
  <p class="muted" style="margin:8px 0 0">Vor dem Schreiben speichert die App den alten Stand in der Dropbox. Der letzte Lauf lässt sich danach zurücknehmen.</p></div>`;
}
function bind(X) {
  const $ = s => document.querySelector(s), all = (s, f) => document.querySelectorAll(s).forEach(f), on = (s, ev, f) => { const e = $(s); if (e) e[ev] = f; };
  // onblur statt onchange: wird die Seite beim Tippen neu gezeichnet, käme sonst kein Ereignis mehr
  all("[data-sw]", i => { i.onkeydown = e => { if (e.key === "Enter") i.blur(); }; i.onblur = async () => {
    const [k, id] = i.dataset.sw.split(":"), v = terms(i.value), cur = swCfg(X).rows[id]?.[k] || []; if (!i.isConnected || JSON.stringify(v) === JSON.stringify(cur)) return;
    Z.plan = null; Z.res = null;
    const ok = await saveRows(X, rows => { const r = { w: [], n: [], ...(rows[id] || {}), [k]: v }; if (r.w.length || r.n.length) rows[id] = r; else delete rows[id]; return rows; });
    if (ok) X.toast("Gespeichert, noch nicht in etron"); X.rerender();
  }; });
  on("#sw-q", "oninput", e => { Z.q = e.target.value; clearTimeout(Z.qt); Z.qt = setTimeout(() => X.rerender(), 200); });
  on("#sw-only", "onchange", e => { Z.only = e.target.checked; X.rerender(); });
  on("#sw-on", "onchange", async e => { await save(X, { on: e.target.checked }); X.rerender(); });
  on("#sw-tpl", "onclick", () => template(X).catch(e => X.toast("Vorlage: " + (e.message || e), 6000)));
  on("#sw-impb", "onclick", () => $("#sw-imp").click()); on("#sw-imp", "onchange", e => { const f = e.target.files[0]; if (f) importFile(X, f); });
  on("#sw-run", "onclick", () => swPreview(X).then(p => p && document.querySelector("#sw-plan")?.scrollIntoView({ block: "start" })));
  on("#sw-ok", "onclick", () => swConfirm(X)); on("#sw-no", "onclick", () => { Z.plan = null; X.rerender(); });
  on("#sw-undo", "onclick", () => swUndo(X, swCfg(X).run?.file));
  on("#sw-cat", "onclick", () => { Z.tick = null; Z.err = ""; X.rerender(); });
  const fresh = () => { $("#sw-ok") && ($("#sw-ok").textContent = okTxt(planIds(Z.plan).size)); $("#sw-wn") && ($("#sw-wn").textContent = warnTxt(Z.plan)); }; // ohne Neuzeichnen, offene Artikellisten bleiben offen
  const flip = (set, k, v) => { v ? set.add(k) : set.delete(k); fresh(); };
  all("[data-swa]", b => b.onchange = () => flip(Z.plan.addOn, b.dataset.swa, b.checked)); all("[data-swd]", b => b.onchange = () => flip(Z.plan.delOn, b.dataset.swd, b.checked));
  on("#sw-tidy", "onchange", e => { Z.plan.tidyOn = e.target.checked; fresh(); });
}
