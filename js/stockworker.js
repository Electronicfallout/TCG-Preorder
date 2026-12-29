// Stock-Analyse: große Dateien im Hintergrund lesen, damit die App bedienbar bleibt (Bestandsliste ca. 45 MB, verlauf.db, Kataloge)
import { parseStock, readOldDb, walkForward, mergeSnaps, catName } from './stockcore.js';

const unzip = async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const t = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text(); return t; };
const PK = ["avg", "low", "trend", "avg30", "avg-foil", "low-foil", "trend-foil", "idCategory"];
const OPS = {
  // Bestandsliste aus der Schnittstelle: { size, f }
  async stock({ b64 }) { let t = "", j; try { t = await unzip(b64); j = JSON.parse(t); } catch (e) { return { size: t.length, err: "Datei unvollständig" }; } try { return { size: t.length, f: parseStock(j) }; } catch (e) { return { size: t.length, err: e.message }; } },
  // Preisliste → { at, rows: [[pid, Ø, ab, Trend, Ø30, Ø Foil, ab Foil, Trend Foil, Kategorie]] }
  async prices({ b64 }) { const j = JSON.parse(await unzip(b64)); return { at: j.createdAt || "", rows: (j.priceGuides || []).map(p => [p.idProduct, ...PK.map(k => p[k] || 0)]) }; },
  // TCG-Preise (js/tcgpreise.js): Katalog + Preisliste eines Spiels → { at, rows: [[pid, Name, Kategorie, idEdition, angelegt, ab, Trend]] }
  async tcg({ cat, price }) { const P = JSON.parse(await unzip(cat)).products || [], j = price ? JSON.parse(await unzip(price)) : {}, G = new Map((j.priceGuides || []).map(p => [p.idProduct, p]));
    return { at: j.createdAt || "", rows: P.map(p => { const g = G.get(p.idProduct) || {}; return [p.idProduct, String(p.name || "").replace(/""/g, '"').replace(/\s+/g, " ").trim(), p.categoryName || "", p.idExpansion || 0, String(p.dateAdded || "").slice(0, 10), g.low || 0, g.trend || 0]; }) }; },
  // Set-Codes aus den Einzelkarten (One Piece, Gundam: „Roronoa Zoro (OP01-001)“) → [[Code, idEdition, Anzahl]]
  async codes({ b64 }) { const M = new Map(); for (const p of JSON.parse(await unzip(b64)).products || []) { const m = String(p.name || "").match(/\(([A-Z]{2,3})-?(\d{2})-\d+/); if (m) { const k = m[1] + m[2] + "|" + (p.idExpansion || 0); M.set(k, (M.get(k) || 0) + 1); } }
    return [...M].map(([k, n]) => { const [c, e] = k.split("|"); return [c, +e, n]; }); },
  // Katalog → nur die gesuchten Produkte { pid: [Name, Kategorie, idEdition, Meta-ID] }
  async names({ b64, want }) { const W = new Set(want), out = {}; for (const p of JSON.parse(await unzip(b64)).products || []) if (W.has(p.idProduct)) out[p.idProduct] = [p.name, catName(p.categoryName), p.idExpansion || 0, p.idMetacard || 0]; return out; },
  // Alten Verlauf (verlauf.db und/oder einzelne Stockfiles) mit dem Stand der App zusammenführen
  async merge({ st, blocks, dbs, files }) {
    const lists = [], skipped = []; if (st && st.snaps.length) lists.push(walkForward(st, blocks)); for (const b of dbs || []) lists.push(readOldDb(await b.arrayBuffer()));
    const own = []; for (const f of files || []) { const m = f.name.match(/(\d{4})-?(\d{2})-?(\d{2})(?:[ _T-]*(\d{2})[-_:h]?(\d{2}))?/), d = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || "00"}:${m[5] || "00"}:00` : f.d;
      try { own.push({ snap: { n: f.name, d }, f: parseStock(JSON.parse(await f.blob.text())) }); } catch (e) { skipped.push({ n: f.name, why: e instanceof SyntaxError ? "Datei unvollständig" : e.message }); } }
    if (own.length) lists.push(own); const r = mergeSnaps(lists); r.bad.push(...skipped); return r; },
};
// Vollständige Bestandsliste aller Spiele (js/cmunl.js): roh lesen, Kataloge dazu, dann nur Zubehör und Sealed herausgeben. Einzelkarten verlassen den Worker nicht.
let FULL = null;
Object.assign(OPS, {
  async fullRaw({ b64 }) {
    FULL = null; let t = "", j; try { t = await unzip(b64); j = JSON.parse(t); } catch (e) { return { size: t.length, err: "Datei unvollständig" }; }
    const L = Array.isArray(j) ? j : j && Array.isArray(j.article) ? j.article : j && j.article ? [j.article] : null; if (!L) return { size: t.length, err: "das ist keine Bestandsliste" };
    const rows = [], games = new Set(); let total = 0, noGame = false;
    for (const a of L) { const p = a.product || {}, l = a.language || {}, pid = +a.idProduct, n = parseInt(a.count, 10) || 0; if (!pid || n < 1) continue; const g = +p.idGame || 0; if (g) games.add(g); else noGame = true; total += n;
      rows.push({ id: /^\d{1,15}$/.test(String(a.idArticle)) ? String(a.idArticle) : "", pid, game: g, en: String(p.enName || p.locName || ""), count: n, price: parseFloat(a.price) || 0, idLanguage: +l.idLanguage || 0, lang: String(l.languageName || ""), comments: String(a.comments || ""), cond: !!a.condition }); }
    FULL = { rows, z: new Map(), s: new Map(), single: new Set() }; return { size: t.length, total, games: [...games], noGame };
  },
  async fullCat({ what, game, b64 }) {
    const P = JSON.parse(await unzip(b64)).products; if (!Array.isArray(P) || !P.length) throw new Error(`Produktkatalog ${what} ${game} ist leer`);
    if (what === "singles") for (const p of P) FULL.single.add(+p.idProduct); else { const m = what === "zubehoer" ? FULL.z : FULL.s; for (const p of P) m.set(+p.idProduct, [String(p.name || "").replace(/""/g, '"'), String(p.categoryName || ""), what === "zubehoer" ? 0 : game]); }
  },
  // links = Namen aus etron: welche gibt es in den geladenen Katalogen nicht?
  async fullOpen({ links }) {
    const F = FULL, rows = [], unknown = []; let singles = 0, conds = 0; FULL = null;
    for (const r of F.rows) { const z = F.z.get(r.pid), c = z || F.s.get(r.pid); if (F.single.has(r.pid)) { singles++; continue; }
      if (r.cond) { conds++; continue; } // hat einen Kartenzustand, steht aber in keinem Einzelkarten-Katalog: nie anfassen
      if (c) rows.push({ ...r, name: c[0], cat: c[1], game: r.game || c[2] || 1, type: z ? "z" : "s" }); else unknown.push({ ...r, name: r.en, cat: "", type: "" }); }
    const N = new Set(); for (const m of [F.z, F.s]) for (const c of m.values()) N.add(c[0].replace(/\s+/g, " ").trim()); return { rows, unknown, singles, conds, badLinks: links.filter(n => !N.has(n)) };
  },
});
self.onmessage = async e => { const { id, op, arg } = e.data; try { self.postMessage({ id, ok: await OPS[op](arg) }); } catch (x) { self.postMessage({ id, err: String(x && x.message || x) }); } };
export { OPS };
