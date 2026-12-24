// Stock-Analyse: große Dateien im Hintergrund lesen, damit die App bedienbar bleibt (Bestandsliste ca. 45 MB, verlauf.db, Kataloge)
import { parseStock, readOldDb, walkForward, mergeSnaps, catName } from './stockcore.js';

const unzip = async b64 => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const t = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text(); return t; };
const PK = ["avg", "low", "trend", "avg30", "avg-foil", "low-foil", "trend-foil", "idCategory"];
const OPS = {
  // Bestandsliste aus der Schnittstelle: { size, f }
  async stock({ b64 }) { let t = "", j; try { t = await unzip(b64); j = JSON.parse(t); } catch (e) { return { size: t.length, err: "Datei unvollständig" }; } try { return { size: t.length, f: parseStock(j) }; } catch (e) { return { size: t.length, err: e.message }; } },
  // Preisliste → { at, rows: [[pid, Ø, ab, Trend, Ø30, Ø Foil, ab Foil, Trend Foil, Kategorie]] }
  async prices({ b64 }) { const j = JSON.parse(await unzip(b64)); return { at: j.createdAt || "", rows: (j.priceGuides || []).map(p => [p.idProduct, ...PK.map(k => p[k] || 0)]) }; },
  // Katalog → nur die gesuchten Produkte { pid: [Name, Kategorie, idEdition, Meta-ID] }
  async names({ b64, want }) { const W = new Set(want), out = {}; for (const p of JSON.parse(await unzip(b64)).products || []) if (W.has(p.idProduct)) out[p.idProduct] = [p.name, catName(p.categoryName), p.idExpansion || 0, p.idMetacard || 0]; return out; },
  // Alten Verlauf (verlauf.db und/oder einzelne Stockfiles) mit dem Stand der App zusammenführen
  async merge({ st, blocks, dbs, files }) {
    const lists = [], skipped = []; if (st && st.snaps.length) lists.push(walkForward(st, blocks)); for (const b of dbs || []) lists.push(readOldDb(await b.arrayBuffer()));
    const own = []; for (const f of files || []) { const m = f.name.match(/(\d{4})-?(\d{2})-?(\d{2})(?:[ _T-]*(\d{2})[-_:h]?(\d{2}))?/), d = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || "00"}:${m[5] || "00"}:00` : f.d;
      try { own.push({ snap: { n: f.name, d }, f: parseStock(JSON.parse(await f.blob.text())) }); } catch (e) { skipped.push({ n: f.name, why: e instanceof SyntaxError ? "Datei unvollständig" : e.message }); } }
    if (own.length) lists.push(own); const r = mergeSnaps(lists); r.bad.push(...skipped); return r; },
};
self.onmessage = async e => { const { id, op, arg } = e.data; try { self.postMessage({ id, ok: await OPS[op](arg) }); } catch (x) { self.postMessage({ id, err: String(x && x.message || x) }); } };
export { OPS };
