// Reicht Anfragen der App „TCG Vorbestellungen“ an die etron-API weiter (etron erlaubt keine Anfragen direkt aus Webseiten).
// Nur die App-Seite darf anfragen (externally_connectable), und nur an https://<instanz>.wawi.onretail.eu/api/…
// Cookies werden nie mitgeschickt; Zugangsdaten bringt die App selbst mit (aus der Dropbox).
// Ab 1.1: heo-Artikelseiten lesen (Seite kurz im Hintergrund öffnen, angezeigte Artikeldaten auslesen, Tab wieder schließen) und heo-Produktbilder laden.
const ALLOWED_URL = /^https:\/\/[a-z0-9-]+\.wawi\.onretail\.eu\/api\//i;
const CM_API = /^https:\/\/apiv2\.cardmarket\.com\/ws\/v2\.0\/output\.json\/(games|account|products\/find|articles\/\d+|order\/\d+|stock\/\d+|stock\/article\/\d+|stock\/articles\/[^\/?#\s]{3,150}\/\d{1,3}|orders\/seller\/\d+\/\d+|exports\/stock(\/\d+)?)(\?[^#\s]*)?$/;
// 1.61 (Tommy, 24.12.): Stock-Analyse. Einziger POST an Cardmarket: „Bestandsliste bereitstellen“ (Export anfordern), ändert keine Artikel.
// 1.64: stock/<Start> = eigene Listungen seitenweise lesen (Ersatzweg, falls die Bestandsliste kein Zubehör enthält)
const CM_EXPORT = /^https:\/\/apiv2\.cardmarket\.com\/ws\/v2\.0\/output\.json\/exports\/stock(\?idGame=\d{1,3})?$/;
const CM_ORDERS = /\/orders\/seller\/\d+\/\d+(\?|$)/, CM_CAT = 'https://downloads.s3.cardmarket.com/productCatalog/';
// Öffentliche Dateien: Preisliste (Magic; ab 1.67 je Spiel und Zubehör), Produktnamen je Spiel, Zubehör
const cmUrlOf = (msg) => { const g = /^\d{1,2}$/.test(String(msg.game || '')) ? +msg.game : 1; return { preise: CM_CAT + 'priceGuide/price_guide_1.json', singles: CM_CAT + 'productList/products_singles_' + g + '.json', nonsingles: CM_CAT + 'productList/products_nonsingles_' + g + '.json', zubehoer: CM_CAT + 'productList/products_accessories.json', spielpreise: CM_CAT + 'priceGuide/price_guide_' + g + '.json', zubpreise: CM_CAT + 'priceGuide/price_guide_accessories.json' }[msg.what]; };
// Von Bestellungen gehen nur Nummer, Datum und Artikel an die App, nie Käuferdaten. Lässt sich die Antwort nicht lesen, geht nichts weiter.
function cmOrders(text) { let j; try { j = JSON.parse(text); } catch (e) { return '{"order":null}'; }
  const L = Array.isArray(j.order) ? j.order : j.order ? [j.order] : [], d = (x) => (/^\d{4}-\d{2}-\d{2}/.test(String(x || '')) ? String(x).slice(0, 25) : null), n = (x) => Number(x) || 0;
  return JSON.stringify({ order: L.map((o) => ({ idOrder: n(o.idOrder), dateBought: d(o.state && o.state.dateBought), datePaid: d(o.state && o.state.datePaid), merged: n(o.wasMergedInto) > 0,
    article: (Array.isArray(o.article) ? o.article : o.article ? [o.article] : []).map((a) => ({ idProduct: n(a.idProduct), count: n(a.count), price: n(a.price), condition: String(a.condition || '').slice(0, 4), idLanguage: n(a.language && a.language.idLanguage), isFoil: !!a.isFoil })) })) }); }
// Export-Adressen (vorsigniert) bleiben in der Erweiterung; die App lädt nur über die Nummer
async function cmExports(text) { let j; try { j = JSON.parse(text); } catch (e) { return ''; }
  const x = j.stockExports ?? j.stockExport ?? j, L = (Array.isArray(x) ? x : [x]).filter((e) => e && e.idRequest), urls = {};
  for (const e of L) { const u = String(e.url || e.URL || ''); if (/^https:\/\//.test(u)) urls[e.idRequest] = u; }
  if (Object.keys(urls).length) await chrome.storage.session.set({ cmExp: { ...((await chrome.storage.session.get('cmExp')).cmExp || {}), ...urls } });
  return JSON.stringify({ stockExports: L.map((e) => ({ idRequest: String(e.idRequest), status: String(e.status || ''), startedAt: e.startedAt || null, finishedAt: e.finishedAt || null, file: !!urls[e.idRequest] })) }); }
// Große Dateien (Bestandsliste ca. 45 MB, Preisliste, Katalog): gepackt an die App geben, Chrome erlaubt höchstens 64 MB je Nachricht
async function cmFile(msg) {
  let url = cmUrlOf(msg); if (msg.what === 'stock') url = ((await chrome.storage.session.get('cmExp')).cmExp || {})[String(msg.id)];
  if (!url) return { error: msg.what === 'stock' ? 'Adresse der Bestandsliste fehlt' : 'Datei unbekannt' };
  let r; try { r = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(240e3) }); } catch (e) { return { error: 'Download nicht möglich (' + new URL(url).host + '): ' + String(e && e.message || e) }; }
  if (!r.ok) return { error: 'Download: HTTP ' + r.status + ' (' + new URL(url).host + ')', status: r.status };
  const raw = await r.blob(), head = new Uint8Array(await raw.slice(0, 2).arrayBuffer()), isGz = head[0] === 0x1f && head[1] === 0x8b;
  const gz = isGz ? raw : await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob(); if (gz.size > 40e6) return { error: 'Datei zu groß (' + Math.round(gz.size / 1e6) + ' MB gepackt)' };
  const buf = new Uint8Array(await gz.arrayBuffer()), out = []; for (let i = 0; i < buf.length; i += 24576) out.push(btoa(String.fromCharCode.apply(null, buf.subarray(i, i + 24576)))); // 24576 ist durch 3 teilbar
  return { b64: out.join(''), size: isGz ? null : raw.size };
}
// 1.62 (Tommy, 24.12.): falsche Listungen löschen – NUR diese Cardmarket-Produkte (gleiche Liste wie js/cmdel.js). Gelöscht werden nur Listungen,
// die die Erweiterung in den letzten 15 Minuten selbst mit einer dieser Produktnummern gelesen hat, höchstens in der gelesenen Menge.
const CM_DEL_URL = 'https://apiv2.cardmarket.com/ws/v2.0/output.json/stock';
const CM_DEL = new Set([866428, 866425, 866466, 866469, 866472, 866435, 850116, 850111, 850109, 850112, 894004, 913285, 913286, 913287, 913288, 913289, 913290, 913381, 913325, 913324, 913345, 913347, 913358, 913322, 913323, 913328, 913331, 913332, 913333, 913334, 913335, 913299, 913304, 913291, 883776, 883822, 883820, 883774, 901502, 901503, 901566, 901551, 901553, 901554, 901555, 901558, 901491, 901500, 901497, 901496, 901495, 901494, 901493, 901506, 866429, 866436, 913306, 913353, 913355, 913357, 913344, 913303, 913302, 913301, 913300, 913305, 913298, 883754, 885217, 901504, 901562, 901564, 901570, 901557, 901559, 901560, 901501, 297435, 297436, 297438, 297437, 357093, 357094, 357091, 314475, 314474, 357089, 357088, 357090, 357087, 357085, 368788, 669217, 721842, 577959, 577974, 775945, 775944, 919352, 919354, 919351, 919350, 919349, 919358, 919359, 919357, 919356, 919355]);
const CM_STOCK = /\/output\.json\/stock\/articles?\//;
let cmSeenQ = Promise.resolve(); // Lesen/Schreiben der Merkliste nacheinander
const cmSeen = (fn) => { const p = cmSeenQ.then(async () => { const o = (await chrome.storage.session.get('cmSeen')).cmSeen || {}; for (const k of Object.keys(o)) if (Date.now() - o[k].t > 15 * 60e3) delete o[k]; const r = await fn(o); await chrome.storage.session.set({ cmSeen: o }); return r; }); cmSeenQ = p.catch(() => {}); return p; };
// 1.64 (Tommy, 24.12.): Zubehör und Sealed ohne Verknüpfung in etron. NIE Einzelkarten: Die Erweiterung lädt die öffentlichen Kataloge selbst und lässt nur
// Produkte zu, die unter Zubehör oder Sealed stehen, in keinem Einzelkarten-Katalog des Spiels vorkommen und keinen Kartenzustand haben.
const CM_OK = {};
const cmCat = async (what, game) => { const r = await fetch(cmUrlOf({ what, game }), { credentials: 'omit', signal: AbortSignal.timeout(120e3) }); if (!r.ok) throw new Error('Katalog HTTP ' + r.status); const p = (await r.json()).products; if (!Array.isArray(p)) throw new Error('Katalog unlesbar'); return p.map((x) => +x.idProduct); };
function cmOkSet(game) {
  const c = CM_OK[game]; if (c && Date.now() - c.t < 6 * 3600e3) return c.p;
  const p = (async () => {
    // 1.72: „Spiel 99“ = spielunabhängiges Zubehör, dafür gibt es bei Cardmarket nur den Zubehör-Katalog
    if (game === 99) { const z = await cmCat('zubehoer', 1); if (z.length < 1000) throw new Error('Katalog unvollständig'); return new Set(z.filter((i) => i > 0)); }
    const [z, n, s] = await Promise.all([cmCat('zubehoer', 1), cmCat('nonsingles', game), cmCat('singles', game)]); if (z.length < 1000 || s.length < 100) throw new Error('Katalog unvollständig'); const S = new Set(s); return new Set(z.concat(n).filter((i) => i > 0 && !S.has(i))); })();
  CM_OK[game] = { t: Date.now(), p }; p.catch(() => { delete CM_OK[game]; }); return p;
}
// Eine frisch gelesene Listung freigeben? 'ok' oder der Grund, warum nicht
async function cmUnl(text, game) {
  const L = [].concat(JSON.parse(text).article || []).filter(Boolean), a = L[0]; if (L.length !== 1 || !/^\d{1,15}$/.test(String(a.idArticle)) || !(+a.count > 0)) return 'Listung nicht eindeutig gelesen';
  if (a.condition || a.isFoil || a.isSigned || a.isAltered) return 'Einzelkarte (hat einen Kartenzustand)';
  const g = +(a.product && a.product.idGame) || +game; if (!Number.isInteger(g) || g < 1 || g > 99) return 'Spiel unbekannt';
  let ok; try { ok = await cmOkSet(g); } catch (e) { return 'Produktkatalog nicht ladbar: ' + String(e && e.message || e); }
  if (!ok.has(+a.idProduct)) return 'steht nicht im Katalog für Zubehör oder Sealed';
  await cmSeen((o) => { o[a.idArticle] = { c: +a.count, t: Date.now() }; }); return 'ok';
}
async function cmStockRead(text) {
  const j = JSON.parse(text), L = [].concat(j.article || []).filter(Boolean);
  await cmSeen((o) => { for (const a of L) if (CM_DEL.has(+a.idProduct) && /^\d{1,15}$/.test(String(a.idArticle)) && +a.count > 0) o[a.idArticle] = { c: +a.count, t: Date.now() }; });
}
async function cmDelete(msg) {
  const L = Array.isArray(msg.items) ? msg.items : [];
  if (!L.length || L.length > 100 || typeof msg.auth !== 'string' || !/^OAuth /.test(msg.auth)) return { error: 'Löschen: ungültige Anfrage' };
  const ids = L.map((x) => String(x && x.id)); if (new Set(ids).size !== ids.length) return { error: 'Löschen: Listung doppelt' };
  // Prüfen und Austragen in einem Schritt: dieselbe Listung kann nicht zweimal gleichzeitig gelöscht werden
  const taken = {}; const bad = await cmSeen((o) => { const b = L.find((x) => !/^\d{1,15}$/.test(String(x && x.id)) || !Object.hasOwn(o, String(x.id)) || !Number.isInteger(x.count) || x.count < 1 || x.count > o[String(x.id)].c); if (!b) for (const i of ids) { taken[i] = o[i]; delete o[i]; } return b; });
  if (bad) return { error: 'Löschen abgelehnt: Die Listung ist nicht freigegeben oder wurde nicht gerade gelesen. Bitte neu laden.' };
  const body = '<?xml version="1.0" encoding="UTF-8" ?><request>' + L.map((x) => `<article><idArticle>${x.id}</idArticle><count>${x.count}</count></article>`).join('') + '</request>';
  const r = await fetch(CM_DEL_URL, { method: 'DELETE', headers: { Authorization: msg.auth, 'Content-Type': 'application/xml' }, body, credentials: 'omit', redirect: 'error' });
  // 429 = abgelehnt, nochmal erlaubt; sonst muss die App erst neu lesen
  if (r.status === 429) await cmSeen((o) => { Object.assign(o, taken); });
  return { status: r.status, text: (await r.text()).slice(0, 20000) };
}
const ALLOWED_ORIGINS = ['https://electronicfallout.github.io'];
const HEO_TOKEN = /^https:\/\/([a-z0-9-]+\.)*heo\.com\/(auth\/)?realms\/[a-z0-9-]+\/protocol\/openid-connect\/token$/i;
const HEO_API = /^https:\/\/([a-z0-9-]+\.)*heo\.com\/([a-z0-9-]+\/)?retailer-api\/v\d+\/(catalog|collections)(\/|\?|$)/i;
// 1.13: Artikelseiten von blackfire.eu (Knöpfe, Auslesen inkl. Specifications/Staffel)
// 1.4: zusätzlich Artikelseiten von cubegolem.si und Produktseiten von wpn.wizards.com (Booster-EAN)
const SCRAPE_URL = /^https:\/\/((www\.)?heo\.com\/[a-z]{2}\/[a-z]{2}\/product\/[A-Za-z0-9-]+|(www\.)?cubegolem\.si\/(([a-z]{2})\/)?product\/[A-Za-z0-9%_.-]+\/?|wpn\.wizards\.com\/[a-z]{2}(-[a-z]{2})?\/products\/[A-Za-z0-9-]+|(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/(?:[A-Za-z0-9-]+\/){0,4}(?:[A-Za-z0-9-]+-)?\d{3,8}|retail\.asmodee\.de\/[A-Za-z0-9-]+\.html|(www\.)?amigo-webshop\.de\/[a-z]{2}-[a-z]{2}\/products\/\d+|b2b\.pegasus\.de\/[A-Za-z0-9%_.-]+\/(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{2,19}\/?)([?#].*)?$/i;
const IMG_URL = /^https:\/\/(cdn\.shopify\.com(?=\/s\/files\/)|(www\.)?kosmos\.de|([a-z0-9-]+\.)*(heo|heomedia|wizards)\.com|(www\.)?cubegolem\.si|([a-z0-9-]+\.)?cubegolem\.de|([a-z0-9-]+\.)*blackfire\.eu|images\.ctfassets\.net|([a-z0-9-]+\.)*asmodee\.de|([a-z0-9-]+\.)*amigo-webshop\.de|(www\.)?burstspiele\.de|([a-z0-9-]+\.)*pegasus\.de)\//i;

// 1.12: Warteschlange von den Lieferanten-Seiten (content.js) -> App holt sie ab
const APP_URL = 'https://electronicfallout.github.io/TCG-Preorder/';
// 1.46: Bildart am Dateianfang (JPG, PNG, GIF, WebP, AVIF)
const imgSniff = (u) => { const a = (i, n) => String.fromCharCode.apply(null, u.subarray(i, i + n)); if (u[0] === 0xFF && u[1] === 0xD8 && u[2] === 0xFF) return 'image/jpeg'; if (u[0] === 0x89 && a(1, 3) === 'PNG') return 'image/png'; if (a(0, 4) === 'GIF8') return 'image/gif';
  if (a(0, 4) === 'RIFF' && a(8, 4) === 'WEBP') return 'image/webp'; if (a(4, 4) === 'ftyp' && /^avi[fs]$/.test(a(8, 4))) return 'image/avif'; return ''; };
const PRODUCT_URL = /^https:\/\/((www\.)?cubegolem\.de\/product\/[A-Za-z0-9%_.-]+\/?|(www\.)?heo\.com\/[a-z]{2}\/[a-z]{2}\/product\/[A-Za-z0-9-]+|(www\.)?cubegolem\.si\/(([a-z]{2})\/)?product\/[A-Za-z0-9%_.-]+\/?|(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/(?:[A-Za-z0-9-]+\/){0,4}(?:[A-Za-z0-9-]+-)?\d{3,8}|retail\.asmodee\.de\/[A-Za-z0-9-]+\.html|(www\.)?amigo-webshop\.de\/[a-z]{2}-[a-z]{2}\/products\/\d+|(www\.)?burstspiele\.de\/shop2\/index\.php\?(?=[^#]*\baction=details\b)[^#]*\barticleid=\d+[^#]*|b2b\.pegasus\.de\/[A-Za-z0-9%_.-]+\/(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{2,19}\/?|(www\.)?kosmos\.de\/products\/[^\/?#\s]{2,200})([?#].*)?$/i;
// 1.56 (Tommy, 17.12.): Nachbestellregel aus dem Prüffeld (Haken + Min/Max, ganze Zahlen 0–9999)
const opNum = (x) => { const n = Math.round(Number(String(x ?? '').replace(',', '.'))); return String(x ?? '').trim() !== '' && Number.isFinite(n) ? Math.max(0, Math.min(9999, n)) : null; };
const opIn = (o) => (o && typeof o === 'object' && opNum(o.min) != null ? { on: o.on === true, min: opNum(o.min), max: opNum(o.max) ?? opNum(o.min) } : null);
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'queue_add' || sender.id !== chrome.runtime.id) return;
  if (typeof msg.url !== 'string' || !PRODUCT_URL.test(msg.url)) { reply({ error: 'keine Produktseite' }); return; }
  (async () => {
    const o = await chrome.storage.local.get('q'); const q = Array.isArray(o.q) ? o.q : [];
    const vk = Number(msg.vk); const it = { url: msg.url, name: String(msg.name || '').slice(0, 200), mode: msg.mode === 'list' ? 'list' : 'one', t: Date.now(), ...(vk > 0 && vk < 100000 ? { vk: Math.round(vk * 100) / 100 } : {}), ...(/^\d{1,9}$/.test(String(msg.pub || '')) ? { pub: +msg.pub } : {}), ...(msg.pub === 0 ? { pub: 0 } : {}), ...(/^\d{1,9}$/.test(String(msg.pub2 || '')) ? { pub2: +msg.pub2 } : {}), ...(msg.pub2 === 0 ? { pub2: 0 } : {}), ...(typeof msg.publish === 'boolean' ? { publish: msg.publish } : {}), ...(typeof msg.nameFix === 'string' && msg.nameFix.trim() ? { nameFix: msg.nameFix.trim().slice(0, 200) } : {}), ...(typeof msg.oos === 'boolean' ? { oos: msg.oos } : {}), ...(typeof msg.imgData === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(msg.imgData) && msg.imgData.length < 4e6 ? { imgData: msg.imgData } : {}), ...(msg.noImg === true ? { noImg: true } : {}), ...(/^\d{1,9}$/.test(String(msg.categ || '')) ? { categ: +msg.categ } : {}), ...(/^\d{1,9}$/.test(String(msg.resp || '')) ? { resp: +msg.resp } : {}), ...(Array.isArray(msg.pick) ? { pick: msg.pick.map(String).filter((k) => /^[a-z_]{1,20}$/.test(k)).slice(0, 30) } : {}), ...(msg.confirm ? { confirm: true } : {}), ...(Array.isArray(msg.galKeep) ? { galKeep: msg.galKeep.map(String).filter((u) => /^https:\/\//.test(u) && u.length <= 800).slice(0, 12) } : {}), ...(msg.respNew === true ? { respNew: true } : {}), ...(opIn(msg.op) ? { op: opIn(msg.op) } : {}) /* 1.47: Galerie-Auswahl (fehlte in 1.45) und Hersteller neu anlegen */, ...(typeof msg.csv === 'string' && msg.csv.length < 400000 && /^\uFEFF?"?SKU"?;/.test(msg.csv) ? { csv: msg.csv } : {}), ...(typeof msg.bcsv === 'string' && msg.bcsv.length < 400000 && /^\uFEFF?"?Artikelnummer"?,/.test(msg.bcsv) ? { bcsv: msg.bcsv } : {}) };
    const old = q.find((x) => x.url === it.url && x.mode === it.mode); if (old) { if (it.vk) old.vk = it.vk; for (const k of ['pub', 'pub2', 'categ', 'resp', 'pick', 'confirm', 'publish', 'oos', 'nameFix', 'imgData', 'noImg', 'csv', 'bcsv', 'galKeep', 'respNew', 'op']) if (it[k] != null) old[k] = it[k]; } else q.push(it); await chrome.storage.local.set({ q: q.slice(-200) });
    const n = q.filter((x) => x.mode === 'list').length;
    // 1.15: „Direkt anlegen“ (Schalter in der App): App-Tab legt im Hintergrund an, die Seite zeigt nur das Ergebnis
    const cfg = await chrome.storage.local.get('auto');
    if (it.mode === 'one' && cfg.auto) {
      it.mode = 'auto'; const q2 = (await chrome.storage.local.get('q')).q || []; const x = q2.find((y) => y.url === it.url && y.mode === 'one'); if (x) { x.mode = 'auto'; if (it.vk) x.vk = it.vk; for (const k of ['pub', 'pub2', 'categ', 'resp', 'pick', 'confirm', 'publish', 'oos', 'nameFix', 'imgData', 'noImg', 'csv', 'bcsv', 'galKeep', 'respNew', 'op']) if (it[k] != null) x[k] = it[k]; else delete x[k]; } await chrome.storage.local.set({ q: q2 });
      const r0 = (await chrome.storage.local.get('res')).res || {}; delete r0[it.url]; await chrome.storage.local.set({ res: r0 });
      const tabs = await chrome.tabs.query({ url: APP_URL + '*' }); const t = tabs[0];
      if (t) { try { await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: () => { if (window.vbExtKick) window.vbExtKick(); } }); } catch (e) {} }
      else await chrome.tabs.create({ url: APP_URL + '#etartikel', active: false });
      reply({ ok: true, n, auto: true }); return;
    }
    if (it.mode === 'one') { // App-Fenster nach vorne holen bzw. öffnen
      const tabs = await chrome.tabs.query({ url: APP_URL + '*' }); const t = tabs[0];
      if (t) { await chrome.tabs.update(t.id, { active: true }); try { await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} }
      else await chrome.tabs.create({ url: APP_URL + '#etartikel' });
    }
    reply({ ok: true, n });
  })().catch((e) => reply({ error: String(e && e.message || e) }));
  return true;
});
// 1.25: Webshop-Kategorie am Knopf (Tommy, 30.11.): Liste kommt von der App, Vorschlag berechnet die App (Warteschlange, Modus „guess“)
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  if (msg.type === 'pubs_get') { chrome.storage.local.get(['pubs', 'cats']).then((o) => reply({ pubs: Array.isArray(o.pubs) ? o.pubs : [], cats: Array.isArray(o.cats) ? o.cats : [] }), () => reply({ pubs: [], cats: [] })); return true; }
  if (msg.type === 'guess_get' && typeof msg.url === 'string') { chrome.storage.local.get('g').then((o) => reply(((o.g || {})[msg.url]) || null), () => reply(null)); return true; }
  if (msg.type === 'guess_req' && typeof msg.url === 'string' && PRODUCT_URL.test(msg.url)) {
    (async () => { const q = (await chrome.storage.local.get('q')).q || []; if (!q.some((x) => x.url === msg.url && x.mode === 'guess')) q.push({ url: msg.url, name: String(msg.name || '').slice(0, 200), mode: 'guess', t: Date.now() }); await chrome.storage.local.set({ q: q.slice(-200) });
      const tabs = await chrome.tabs.query({ url: APP_URL + '*' }); const t = tabs[0]; if (t) { try { await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: () => { if (window.vbExtKick) window.vbExtKick(); } }); } catch (e) {} }
      reply({ ok: true, app: !!t }); })().catch(() => reply({ ok: false })); return true; }
});
// 1.15: Ergebnis der Direkt-Anlage für die Lieferantenseite
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'result_get' || sender.id !== chrome.runtime.id || typeof msg.url !== 'string') return;
  chrome.storage.local.get('res').then((o) => reply(((o.res || {})[msg.url]) || null), () => reply(null)); return true;
});

// 1.59 (Tommy, 23.12.): Knopf „In Asmodee-Warenkorb“ in etron → App-Seite mit dieser Bestellung öffnen
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'asm_open' || sender.id !== chrome.runtime.id || !/^\d{1,9}$/.test(String(msg.po || ''))) return;
  (async () => { const hash = (['cgkorb', 'bskorb', 'bfkorb', 'pgkorb'].includes(msg.page) ? '#' + msg.page + '-' : '#asmkorb-') + msg.po + '.' + Date.now(), t = (await chrome.tabs.query({ url: APP_URL + '*' }))[0];
    if (t) { await chrome.tabs.update(t.id, { url: t.url.split('#')[0] + hash, active: true }); try { await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} } else await chrome.tabs.create({ url: APP_URL + hash });
    reply({ ok: true }); })().catch((e) => reply({ error: String(e && e.message || e) })); return true;
});

// 1.68 (Tommy, 29.12.): Knopf „GW-Bestellung der Woche“ in etron → App-Seite „Games Workshop“ mit dieser Bestellung öffnen
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'gw_open' || sender.id !== chrome.runtime.id || !/^\d{1,9}$/.test(String(msg.po || ''))) return;
  (async () => { const hash = '#gw-' + msg.po + '.' + Date.now(), t = (await chrome.tabs.query({ url: APP_URL + '*' }))[0];
    if (t) { await chrome.tabs.update(t.id, { url: t.url.split('#')[0] + hash, active: true }); try { await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} } else await chrome.tabs.create({ url: APP_URL + hash });
    reply({ ok: true }); })().catch((e) => reply({ error: String(e && e.message || e) })); return true;
});

chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  if (!ALLOWED_ORIGINS.includes(origin)) { reply({ error: 'Herkunft nicht erlaubt' }); return; }
  if (msg && msg.type === 'hello') { reply({ ok: true, version: chrome.runtime.getManifest().version }); return; }
  if (msg && msg.type === 'guess_put') { if (typeof msg.url !== 'string' || !PRODUCT_URL.test(msg.url)) { reply({ error: 'keine Produktseite' }); return; }
    (async () => { const g = (await chrome.storage.local.get('g')).g || {}; for (const k of Object.keys(g)) if (Date.now() - (g[k].t || 0) > 86400e3) delete g[k]; g[msg.url] = { pub: /^\d{1,9}$/.test(String(msg.pub || '')) ? +msg.pub : 0, t: Date.now() }; await chrome.storage.local.set({ g }); reply({ ok: true }); })().catch((e) => reply({ error: String(e) })); return true; }
  if (msg && msg.type === 'cfg') { const L = (a) => Array.isArray(a) ? a.slice(0, 800).map((x) => ({ id: +x.id || 0, name: String(x.name || '').slice(0, 120) })).filter((x) => x.id > 0) : null, pubs = L(msg.pubs), cats = L(msg.cats);
    chrome.storage.local.set({ auto: !!msg.auto, ...(pubs ? { pubs } : {}), ...(cats ? { cats } : {}) }).then(() => reply({ ok: true }), (e) => reply({ error: String(e) })); return true; }
  if (msg && msg.type === 'result_put') { if (typeof msg.url !== 'string' || !PRODUCT_URL.test(msg.url)) { reply({ error: 'keine Produktseite' }); return; }
    (async () => { const o = await chrome.storage.local.get('res'); const res = o.res || {}; for (const k of Object.keys(res)) if (Date.now() - (res[k].t || 0) > 3600e3) delete res[k];
      const pv = msg.preview && typeof msg.preview === 'object' ? { name: String(msg.preview.name || '').slice(0, 200), categ: String(msg.preview.categ || '').replace(/\D/g, '').slice(0, 9), pub: String(msg.preview.pub || '').replace(/\D/g, '').slice(0, 9), pub2: String(msg.preview.pub2 || '').replace(/\D/g, '').slice(0, 9), publish: !!msg.preview.publish, oos: !!msg.preview.oos, oosOk: !!msg.preview.oosOk, vk: Number(msg.preview.vk) || null, ek: Number(msg.preview.ek) || null, img: !!msg.preview.img, imgUrl: typeof msg.preview.imgUrl === 'string' && /^https:\/\//.test(msg.preview.imgUrl) ? msg.preview.imgUrl.slice(0, 500) : '', miss: Array.isArray(msg.preview.miss) ? msg.preview.miss.slice(0, 8).map((x) => String(x).slice(0, 40)) : [], hints: Array.isArray(msg.preview.hints) ? msg.preview.hints.slice(0, 4).map((x) => String(x).slice(0, 200)) : [] /* 1.53: Hinweise (z. B. Pegasus-Rabatt geschätzt) */,
        // 1.42 (Tommy, 08.12.): GPSR-Auswahl, Hersteller; vorhandener Artikel mit Abweichungen zum Anhaken
        resp: String(msg.preview.resp || '').replace(/\D/g, '').slice(0, 9), maker: String(msg.preview.maker || '').slice(0, 80), resps: Array.isArray(msg.preview.resps) ? msg.preview.resps.slice(0, 3000).map((x) => ({ id: +x.id || 0, name: String(x.name || '').slice(0, 100) })).filter((x) => x.id > 0) : [],
        /* 1.54 (Tommy, 12.12.): fehlten seit 1.45/1.47 – Haken „Hersteller neu anlegen“, ähnliche Firmen, Galerie-Vorschau */ respNew: String(msg.preview.respNew || '').slice(0, 300), respSim: Array.isArray(msg.preview.respSim) ? msg.preview.respSim.slice(0, 8).map((x) => +x || 0).filter((x) => x > 0) : [], gal: Array.isArray(msg.preview.gal) ? msg.preview.gal.slice(0, 9).map(String).filter((u) => /^https:\/\//.test(u) && u.length <= 800) : [],
        ...(msg.preview.exists && typeof msg.preview.exists === 'object' ? { exists: { id: +msg.preview.exists.id || 0, name: String(msg.preview.exists.name || '').slice(0, 200), why: String(msg.preview.exists.why || '').slice(0, 80), link: typeof msg.preview.exists.link === 'string' && /^https:\/\//.test(msg.preview.exists.link) ? msg.preview.exists.link.slice(0, 300) : '' } } : {}),
        ...(msg.preview.opOk === true && opIn(msg.preview.op) ? { opOk: true, op: opIn(msg.preview.op), opCur: opIn(msg.preview.opCur) ? { ...opIn(msg.preview.opCur), active: msg.preview.opCur.active !== false } : null } : {}),
        opts: Array.isArray(msg.preview.opts) ? msg.preview.opts.slice(0, 25).map((o) => ({ k: String(o.k || '').replace(/[^a-z_]/g, '').slice(0, 20), lab: String(o.lab || '').slice(0, 120), cur: String(o.cur || '').slice(0, 120), neu: String(o.neu || '').slice(0, 120), def: !!o.def })).filter((o) => o.k) : [], skip: Array.isArray(msg.preview.skip) ? msg.preview.skip.slice(0, 4).map((x) => String(x).slice(0, 120)) : [] } : null;
      res[msg.url] = { ok: !!msg.ok, done: msg.done !== false, ...(pv ? { preview: pv } : {}), msg: String(msg.msg || '').slice(0, 400), link: typeof msg.link === 'string' && /^https:\/\//.test(msg.link) ? msg.link.slice(0, 300) : '', t: Date.now() }; await chrome.storage.local.set({ res });
      if (msg.open) { const tabs = await chrome.tabs.query({ url: APP_URL + '*' }); const t = tabs[0]; if (t) { await chrome.tabs.update(t.id, { active: true }); try { await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} } }
      reply({ ok: true }); })().catch((e) => reply({ error: String(e) })); return true; }
  if (msg && msg.type === 'queue_take') { chrome.storage.local.get('q').then(async (o) => { const q = Array.isArray(o.q) ? o.q : []; if (q.length) await chrome.storage.local.set({ q: [] }); reply({ items: q }); }, (e) => reply({ error: String(e) })); return true; }
  // 1.5: WPN-Produktseite: alle Produkt-Reiter nacheinander anklicken und die Angaben (EAN je Sprache) lesen
  if (msg && msg.type === 'tabs') {
    if (typeof msg.url !== 'string' || !SCRAPE_URL.test(msg.url) || !/wpn\.wizards\.com|127\.0\.0\.1:8792\/wpn/.test(msg.url)) { reply({ error: 'Nur WPN-Produktseiten.' }); return; }
    scrapeTabs(msg.url).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.9: Cubegolem-Suche (EAN oder Name) -> Produkt-Links
  if (msg && msg.type === 'cubefind') {
    const q = String(msg.q || '').trim().slice(0, 80); if (!q) { reply({ error: 'leer' }); return; }
    cubeFind(q, msg.url).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.13: Blackfire-Suche (EAN, Item No. oder Herstellernummer) -> Produkt-Links mit Item No.
  if (msg && msg.type === 'bffind') {
    const q = String(msg.q || '').trim().slice(0, 80); if (!q) { reply({ error: 'leer' }); return; }
    bfFind(q, msg.base).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.19: GW-Bild über trade.games-workshop.com/de/resources (Bilder und Logos, Suche nach SS Code, neuestes JPG)
  if (msg && msg.type === 'gwimg') {
    const ss = String(msg.ss || '').trim(); if (!/^[A-Z0-9]{1,6}-?\d{1,4}$/i.test(ss.replace(/\s+/g, ''))) { reply({ error: 'SS Code ungültig' }); return; }
    gwQ = gwQ.then(() => gwImg(ss, msg.base, !!msg.nameOnly, /^(DE|EN)$/.test(msg.lang || '') ? msg.lang : '')).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.22: Asmodee-Suche (EAN oder Artikelnummer) -> Produkt-Links
  if (msg && msg.type === 'asmfind') {
    const q = String(msg.q || '').trim().slice(0, 80); if (!q) { reply({ error: 'leer' }); return; }
    asmFind(q, msg.base).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.59 (Tommy, 23.12.): Asmodee-Warenkorb über die Schnellbestellung füllen (bestellt nie)
  if (msg && msg.type === 'asmcart') {
    const all = (Array.isArray(msg.items) ? msg.items : []).map((x) => ({ sku: String(x && x.sku || '').trim().toUpperCase(), qty: Math.round(Number(x && x.qty)) })), items = all.filter((x) => /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(x.sku) && x.qty > 0 && x.qty <= 9999).slice(0, 300), rej = all.filter((x) => !items.includes(x));
    if (!items.length) { reply({ error: 'Keine gültigen Artikel für den Warenkorb.' }); return; }
    // Sperre im Sitzungsspeicher: gilt auch, wenn Chrome die Erweiterung zwischendurch neu startet
    (async () => { const o = await chrome.storage.session.get('asmBusy'); if (o.asmBusy && Date.now() - o.asmBusy < 300e3) return { error: 'Der Asmodee-Warenkorb wird gerade gefüllt, bitte kurz warten.' };
      await chrome.storage.session.set({ asmBusy: Date.now() }); try { const r = await asmCart(items); if (r.rows) r.rows.push(...rej.map((x) => ({ sku: x.sku, want: x.qty || 0, got: -1, msg: 'Nummer oder Menge ungültig, nicht übertragen' }))); return r; } finally { await chrome.storage.session.remove('asmBusy'); }
    })().then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.65 (Tommy, 29.12.: „Gib uns diese Warnung früher“): Anmeldung im Shop prüfen, bevor Planer und Liste laufen. open = Shop-Tab öffnen, sonst nur nachsehen
  if (msg && msg.type === 'shoplogin') { if (msg.shop !== 'asm' && !Object.hasOwn(CG_ROOT, msg.shop)) { reply({ error: 'Shop unbekannt' }); return; }
    shopLogin(msg.shop, !!msg.open, !!msg.force, sender.tab && sender.tab.id).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true; }
  // 1.65 (Tommy, 29.12.): Warenkorb von cubegolem.de/.si – Artikel prüfen (nur lesen) bzw. hineinlegen (bestellt nie)
  if (msg && (msg.type === 'cgcheck' || msg.type === 'cgcart')) {
    const shop = msg.shop, cart = msg.type === 'cgcart', S = (v, n) => String(v == null ? '' : v).trim().slice(0, n), I = (v) => Math.round(Number(v)) || 0; if (!Object.hasOwn(CG_ROOT, shop)) { reply({ error: 'Shop unbekannt' }); return; }
    const all = Array.isArray(msg.items) ? msg.items : []; if (all.length > 300) { reply({ error: 'Mehr als 300 Artikel auf einmal gehen nicht.' }); return; }
    const okId = shop === 'burst' ? (id) => /^[^\s,;]{2,40}$/.test(id) && !/^\d+$/.test(id) : shop === 'pegasus' ? (id) => /^[0-9a-f]{32}$/.test(id) : (id) => /^\d+$/.test(id); // Burst: Artikelnummer statt interner Nummer (rein numerisch wäre beim Import von der Menge nicht zu unterscheiden)
    const items = cart ? all.map((x) => ({ k: I(x.k), id: S(x.id, 41), qty: I(x.qty), min: Math.max(1, I(x.min)), step: Math.max(1, I(x.step)) })).filter((x) => okId(x.id) && x.qty > 0 && x.qty <= 9999)
      : all.map((x) => ({ k: I(x.k), sku: S(x.sku, 40).toUpperCase(), ean: S(x.ean, 20).replace(/\D/g, '') })).filter((x) => (shop === 'bf' ? /^[A-Z0-9][A-Z0-9._\/ -]*$/ : /^[A-Z0-9][A-Z0-9._-]*$/).test(x.sku) || (x.ean.length >= 8 && !(x.sku = '')));
    if (!cart && !items.length) { reply({ rows: [] }); return; } // lauter ungültige Nummern: die App kennzeichnet die Zeilen
    if (!items.length || (cart && items.length !== all.length)) { reply({ error: 'Keine gültigen Artikel für den Warenkorb.' }); return; }
    (async () => { const o = await chrome.storage.session.get('cgBusy'); if (o.cgBusy && Date.now() - o.cgBusy < 300e3) return { error: 'Der Shop wird gerade gelesen oder gefüllt, bitte kurz warten.' };
      await chrome.storage.session.set({ cgBusy: Date.now() }); try { return await (shop === 'burst' ? (cart ? bsCart : bsCheck) : shop === 'bf' ? (cart ? bfCart : bfCheck) : shop === 'pegasus' ? (cart ? pgCart : pgCheck) : cart ? cgCart : cgCheck)(shop, items, !!msg.add); } finally { await chrome.storage.session.remove('cgBusy'); } })().then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.59: etron-Planer läuft (für den Knopf in etron: solange gesperrt)
  if (msg && msg.type === 'asm_state') { chrome.storage.local.set({ asmPl: msg.on ? Date.now() : 0 }).then(() => reply({ ok: true }), (e) => reply({ error: String(e) })); return true; }
  // 1.57 (Tommy, 18.12.): Kosmos – öffentliche Produktseiten auf kosmos.de (Shopify): Daten über <Seite>.js + Seitentext, ohne Tab; Suche per EAN
  if (msg && msg.type === 'km_get') {
    const url = typeof msg.url === 'string' ? msg.url : '', ean = String(msg.ean || '').replace(/\D/g, '');
    if (url && !KM_URL.test(url)) { reply({ error: 'keine kosmos.de-Produktseite' }); return; } if (!url && !/^\d{8,14}$/.test(ean)) { reply({ error: 'EAN fehlt' }); return; }
    kmGet(url, ean).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  if (msg && msg.type === 'scrape') {
    if (typeof msg.url !== 'string' || !SCRAPE_URL.test(msg.url)) { reply({ error: 'Nur Artikelseiten von heo.com, cubegolem.si, blackfire.eu, retail.asmodee.de, amigo-webshop.de, b2b.pegasus.de und wpn.wizards.com können gelesen werden.' }); return; }
    scrape(msg.url).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true;
  }
  if (msg && msg.type === 'img') {
    if (typeof msg.url !== 'string' || !IMG_URL.test(msg.url)) { reply({ error: 'Bildadresse nicht erlaubt' }); return; }
    // 1.46 (Tommy, 10.12.: Amigo-Bilder .avif kamen nicht an): Bildart am Dateianfang erkennen, nicht nur an der Server-Angabe; Fehler mit Grund
    fetch(msg.url, { credentials: 'include', redirect: 'follow' }).then(async (r) => { const b = await r.blob(); if (!r.ok) return reply({ error: 'kein Bild (HTTP ' + r.status + ')' }); if (b.size > 8e6) return reply({ error: 'Bild zu groß (' + Math.round(b.size / 1e6) + ' MB)' });
      const buf = new Uint8Array(await b.arrayBuffer()), typ = imgSniff(buf) || (/^image\//.test(b.type) ? b.type : ''); if (!typ) return reply({ error: 'kein Bild (' + (b.type || 'unbekannte Datei') + ')' });
      let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768)); reply({ b64: btoa(s), type: typ }); })
      .catch((e) => reply({ error: String(e && e.message || e) })); return true;
  }
  // 1.48: Marktpreise (Siren Games, Fantasywelt) für die App
  if (msg && msg.type === 'mktfind') { mkRun(msg.ean, msg.sku, !!msg.force).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true; }
  // 1.48: heo-UVP und Burst-VK von der App für die Asmodee-Seite
  if (msg && msg.type === 'mkt_put') { if (typeof msg.url !== 'string' || !PRODUCT_URL.test(msg.url)) { reply({ error: 'keine Produktseite' }); return; }
  const P = (x) => x && typeof x === 'object' && Number(x.price) > 0 ? { price: Math.round(Number(x.price) * 100) / 100, nr: String(x.nr || '').slice(0, 40), url: typeof x.url === 'string' && /^https:\/\//.test(x.url) ? x.url.slice(0, 300) : '' } : null;
  (async () => { const o = (await chrome.storage.local.get('ma')).ma || {}; for (const k of Object.keys(o)) if (Date.now() - (o[k].t || 0) > 3600e3) delete o[k];
    o[msg.url] = { heo: P(msg.heo), burst: P(msg.burst), heoNote: String(msg.heoNote || '').slice(0, 60), bsNote: String(msg.bsNote || '').slice(0, 60), t: Date.now() }; await chrome.storage.local.set({ ma: o }); reply({ ok: true }); })().catch((e) => reply({ error: String(e) })); return true;
  }
  if (msg && msg.type === 'cmdel') { cmDelete(msg).then(reply, (e) => reply({ error: 'Löschen: ' + String(e && e.message || e) })); return true; }
  // 1.35: heo Retailer-API, nur lesen: Token holen (POST) und Katalog/Verfügbarkeit/Collections (nur GET). Bestellen geht damit nicht.
  const heoTok = typeof msg.url === 'string' && HEO_TOKEN.test(msg.url) && msg.method === 'POST', heoApi = typeof msg.url === 'string' && HEO_API.test(msg.url) && (msg.method || 'GET') === 'GET';
  // 1.49: Cardmarket-API (Dedicated App), nur lesen (1.52: auch Status einer eigenen Bestellung): Spiele, Produktsuche, Angebote zu einem Produkt, eigenes Konto. Keine Artikel anlegen/ändern (Tommy, 11.12.).
  if (msg && msg.type === 'cm_file') { cmFile(msg).then(reply, (e) => reply({ error: String(e && e.message || e) })); return true; } // 1.61
  const cmPost = typeof msg.url === 'string' && msg.method === 'POST' && CM_EXPORT.test(msg.url), cmApi = cmPost || (typeof msg.url === 'string' && CM_API.test(msg.url) && (msg.method || 'GET') === 'GET');
  if (!msg || msg.type !== 'fetch' || typeof msg.url !== 'string' || !(ALLOWED_URL.test(msg.url) || heoTok || heoApi || cmApi)) { reply({ error: 'Adresse nicht erlaubt' }); return; }
  const method = ['GET', 'POST', 'PUT'].includes(msg.method) ? msg.method : 'GET';
  if (cmPost) { // höchstens ein Export pro Stunde, auch wenn die App es öfter versucht
    chrome.storage.local.get('cmPostAt').then(async (o) => { if (Date.now() - (o.cmPostAt || 0) < 60 * 60e3) return reply({ error: 'Die Bestandsliste wurde vor weniger als einer Stunde angefordert.' }); await chrome.storage.local.set({ cmPostAt: Date.now() }); go(); }).catch((e) => reply({ error: String(e) })); return true;
  }
  go(); return true; // Antwort kommt asynchron
  function go() { const headers = {};
  for (const [k, v] of Object.entries(msg.headers || {})) if (/^(authorization|content-type)$/i.test(k)) headers[k] = String(v);
  fetch(msg.url, { method, headers, body: method === 'GET' || cmPost ? undefined : msg.body, credentials: 'omit', redirect: 'error' })
    // 1.51: bei Cardmarket zusätzlich den Anfragezähler (X-Request-Limit-Count/-Max) und Retry-After zurückgeben
    .then(async (r) => { const o = { status: r.status, text: await r.text() };
      // 1.52: einzelne Cardmarket-Bestellung (nur lesen) – die Antwort enthält Käuferdaten; an die App geht NUR Bestellnummer + Status
      if (cmApi && /\/order\/\d+(\?|$)/.test(msg.url) && r.status < 300) { try { const j = JSON.parse(o.text); const od = j && j.order; const st = od && od.state; o.text = JSON.stringify({ order: { idOrder: od ? od.idOrder : null, state: st ? { state: String(st.state || ''), dateSent: st.dateSent || null, dateReceived: st.dateReceived || null, dateCanceled: st.dateCanceled || st.dateCancelled || null } : null, merged: od && /^\d{1,12}$/.test(String(od.wasMergedInto || '')) ? String(od.wasMergedInto) : null } }); } catch (e) { o.text = '{}'; } }
      if (cmApi && CM_STOCK.test(msg.url) && r.status < 300 && o.text) { await cmStockRead(o.text).catch(() => {}); if (msg.unl === true && /\/stock\/article\/\d+$/.test(msg.url)) o.del = await cmUnl(o.text, msg.game).catch(() => 'Antwort unlesbar'); }
      // 1.61: Bestellliste ohne Käuferdaten, Exporte ohne Download-Adresse
      if (cmApi && CM_ORDERS.test(msg.url)) o.text = r.status < 300 && o.text ? cmOrders(o.text) : '';
      if (cmApi && /\/exports\/stock/.test(msg.url) && r.status < 300 && o.text) o.text = await cmExports(o.text);
      if (cmApi) { const h = {}; for (const k of ['x-request-limit-count', 'x-request-limit-max', 'retry-after', 'content-range']) { const v = r.headers.get(k); if (v != null) h[k] = String(v).slice(0, 40); } o.hdr = h; }
      reply(o); })
    .catch((e) => reply({ error: String(e && e.message || e) })); }
});

// 1.10: Die Suchseite enthält auch immer dieselben Empfehlungs-Links -> mit einer Leer-Suche vergleichen und diese abziehen
const cubeBase = {};
async function cubeLinks(u) { const r = await fetch(u, { credentials: 'include', redirect: 'follow' }); const html = await r.text();
  const hits = [], seen = new Set(), re = /<a[^>]+href="((?:https:\/\/(?:www\.)?cubegolem\.si)?\/(?:[a-z]{2}\/)?product\/[^"#?]+)"[^>]*>([\s\S]{0,400}?)<\/a>/gi; let m;
  while ((m = re.exec(html)) && hits.length < 60) { const url = new URL(m[1], 'https://cubegolem.si/').href; const t = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); const h = seen.has(url) ? hits.find((x) => x.url === url) : null; if (h) { if (!h.title && t) h.title = t; continue; } seen.add(url); hits.push({ url, title: t }); }
  // nicht angemeldet: Weiterleitung auf Login oder Login-Formular statt Suchergebnis
  const login = /\/(login|prijava|signin)\b/i.test(new URL(r.url).pathname) || (/type=["']?password/i.test(html) && !/logout|odjava|odjavi/i.test(html));
  return { r, html, hits, login }; }
async function cubeFind(q, tpl) {
  const list = []; if (typeof tpl === 'string' && /^https:\/\/(www\.)?cubegolem\.si\/[^\s]*\{q\}/.test(tpl)) list.push(tpl.replace('{q}', encodeURIComponent(q)));
  list.push('https://cubegolem.si/search/' + encodeURIComponent(q).replace(/%20/g, '+') + '?search_category=magic-the-gathering', 'https://cubegolem.si/search/' + encodeURIComponent(q).replace(/%20/g, '+'));
  let last = null, lastAll = null;
  for (const u of list) { let r, html, all, login; try { ({ r, html, hits: all, login } = await cubeLinks(u)); } catch (e) { last = String(e.message || e); continue; }
    if (login) return { hits: [], login: true, via: u };
    if (/\/product\//.test(r.url)) return { hits: [{ url: r.url.split('#')[0], title: ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }], via: u, direct: true };
    const bu = u.replace('/search/' + encodeURIComponent(q).replace(/%20/g, '+'), '/search/zqxj7wv9'); let base = cubeBase[bu];
    if (!base) { try { base = cubeBase[bu] = new Set((await cubeLinks(bu)).hits.map((x) => x.url)); } catch (e) { base = new Set(); } }
    const hits = all.map((x) => ({ ...x, base: base.has(x.url) }));
    if (hits.some((x) => !x.base)) return { hits, via: u, all: all.length, base: base.size };
    lastAll = all.map((x) => ({ ...x, base: base.has(x.url) })); last = all.length && base.size ? 'nur Empfehlungen (' + all.length + ')' : 'keine Treffer (' + r.status + ')';
    // Ergebnisliste wird evtl. erst per JavaScript gebaut: Seite im Hintergrund-Tab öffnen und Links lesen
    const tab = await chrome.tabs.create({ url: u, active: false });
    try { for (let i = 0; i < 12; i++) { await wait(1000); let res; try { [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
          const out = [], seen = new Set(); if (/\/product\//.test(location.pathname)) return { direct: location.href.split('#')[0], title: (document.querySelector('h1') || {}).innerText || '' };
          for (const a of document.querySelectorAll('a[href*="/product/"]')) { if (a.closest('header,nav,footer')) continue; const url = a.href.split(/[?#]/)[0]; const t = (a.innerText || a.title || (a.querySelector('img') || {}).alt || '').replace(/\s+/g, ' ').trim();
            if (seen.has(url)) { const h = out.find((x) => x.url === url); if (h && !h.title && t) h.title = t; continue; } seen.add(url); out.push({ url, title: t }); }
          return { hits: out.slice(0, 30), done: document.readyState === 'complete' }; } }); } catch (e) { continue; }
        const o = res && res.result; if (!o) continue; if (o.direct) return { hits: [{ url: o.direct, title: o.title }], via: u, direct: true }; const th = o.hits.map((x) => ({ ...x, base: base.has(x.url) })); if (th.some((x) => !x.base) && o.done) return { hits: th, via: u, tab: true }; if (o.done && i >= 6) break; }
    } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
    break; }
  return { hits: lastAll || [], err: last };
}
async function bfFind(q, base) {
  const root = typeof base === 'string' && /^http:\/\/127\.0\.0\.1:8792\/bf\/$/.test(base) ? base : 'https://www.blackfire.eu/';
  const u = root + 'en-gb/search?q=' + encodeURIComponent(q);
  const RE = /^(?:https?:\/\/(?:www\.)?blackfire\.eu|http:\/\/127\.0\.0\.1:8792\/bf)?\/[a-z]{2}-[a-z]{2}\/([A-Za-z0-9-]+-(\d{3,8}))(?:[?#].*)?$/i;
  const tab = await chrome.tabs.create({ url: u, active: false });
  try { for (let i = 0; i < 15; i++) { await wait(1000); let res;
      try { [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (src) => { const re = new RegExp(src, 'i'); const out = [], seen = new Set();
          const login = /\/(login|account\/login|anmelden)/i.test(location.pathname);
          for (const a of document.querySelectorAll('a[href]')) { if (a.closest('header,nav,footer')) continue; const h = a.getAttribute('href') || ''; const m = h.match(re); if (!m) continue; const url = new URL(h, location.href).href.split(/[?#]/)[0]; if (seen.has(url)) continue;
            const box = a.closest('li,article,tr,[class*="product" i]') || a.parentElement; seen.add(url); out.push({ url, no: m[2], title: (a.innerText || a.title || '').replace(/\s+/g, ' ').trim().slice(0, 200), info: (box && box.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400) }); }
          const t = document.body ? document.body.innerText : ''; return { hits: out.slice(0, 20), login, none: /0 product\(s\) found|keine (produkte|artikel)|no products/i.test(t), done: document.readyState === 'complete' }; }, args: [RE.source] }); } catch (e) { continue; }
      const o = res && res.result; if (!o) continue; if (o.login) return { hits: [], login: true }; if (o.hits.length && o.done) return { hits: o.hits, via: u }; if (o.done && (o.none || i >= 8)) return { hits: [], via: u, none: !!o.none }; }
  } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
  return { hits: [], via: u, err: 'Zeitüberschreitung' };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 1.22: Asmodee (retail.asmodee.de, Magento). Reiter „Details“, „Weitere Informationen“, „GPSR“ nacheinander öffnen und lesen.
async function asmRead() { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const T = (e) => (e && (e.innerText || e.textContent) || '').replace(/[ \t\u00a0]+/g, ' ').trim();
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const tabEl = (re) => [...document.querySelectorAll('a,button,[role=tab],li,div,span')].filter((e) => e.children.length <= 2 && re.test((e.textContent || '').replace(/\s+/g, ' ').trim()))[0] || null;
  const panelOf = (e) => { if (!e) return null; const a = e.closest('a') || e.querySelector('a'); const h = a && a.getAttribute('href') || ''; if (/^#./.test(h)) { const p = document.getElementById(h.slice(1)); if (p) return p; }
    const c = e.closest('[aria-controls]') || (e.querySelector && e.querySelector('[aria-controls]')); if (c) { const p = document.getElementById(c.getAttribute('aria-controls')); if (p) return p; }
    const t = e.closest('.data.item.title,[data-role=collapsible]'); if (t && t.nextElementSibling) return t.nextElementSibling; return null; };
  const open = async (re) => { const e = tabEl(re); if (!e) return null; try { (e.closest('a,button,[role=tab]') || e).click(); } catch (x) {} await sleep(500); return panelOf(e); };
  const out = { desc: '', gpsr: '', pairs: [], tabs: 0 };
  const pd = await open(/^details$/i); if (pd) { out.tabs++; let d = vis(pd) ? pd.innerText : pd.textContent; d = String(d || '').replace(/\n\s*Kategorien[\s\S]*$/i, '').trim(); out.desc = d.slice(0, 4000); }
  const pi = await open(/^weitere informationen$/i) || document.querySelector('#additional,#product-attribute-specs-table');
  if (pi) { out.tabs++; for (const tr of pi.querySelectorAll('tr')) { const c = [...tr.children].map((x) => (x.textContent || '').replace(/\s+/g, ' ').trim()); if (c.length >= 2 && c[0] && c[1]) out.pairs.push([c[0], c[1].slice(0, 300)]); } }
  const pg = await open(/^gpsr$/i); if (pg) { out.tabs++; out.gpsr = String(vis(pg) ? pg.innerText : pg.textContent).replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500); }
  const pd2 = tabEl(/^details$/i); if (pd2) try { (pd2.closest('a,button,[role=tab]') || pd2).click(); } catch (x) {}
  return out; }
// 1.59: Asmodee-Warenkorb. Ablauf im sichtbaren Tab: Anmeldung + Warenkorb lesen → Nummern vom Shop prüfen lassen → nur die fehlenden Mengen
// über das Formular der Schnellbestellung in den Warenkorb → Warenkorb erneut lesen und vergleichen. Ein zweiter Klick legt deshalb nichts doppelt hinein.
async function asmState() { // läuft in der Asmodee-Seite: angemeldet? was liegt im Warenkorb?
  const r = await fetch('/customer/section/load/?sections=cart,customer&force_new_section_timestamp=false', { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  if (!r.ok) return { err: 'Warenkorb nicht lesbar (HTTP ' + r.status + ')' }; const j = await r.json(); if (!j.cart) return { err: 'Warenkorb nicht lesbar' };
  const n = Number(j.cart.summary_count) || 0, items = (Array.isArray(j.cart.items) ? j.cart.items : []).map((x) => ({ sku: String(x.product_sku || '').trim().toUpperCase(), qty: Number(x.qty) || 0 }));
  // summary_count = Zahl der Zeilen oder der Stücke; passt beides nicht, fehlen Zeilen → lieber abbrechen als doppelt hineinlegen
  if (n !== items.length && Math.abs(n - items.reduce((s, x) => s + x.qty, 0)) > 0.001 || items.some((x) => !x.sku)) return { err: 'Der Asmodee-Warenkorb konnte nicht vollständig gelesen werden. Bitte dort nachsehen.' };
  return { login: !(j.customer && (j.customer.firstname || j.customer.fullname)), items };
}
async function asmCheck(items) { // läuft in der Asmodee-Seite: Nummern prüfen wie beim Eintippen in der Schnellbestellung, legt nichts in den Warenkorb
  const key = (document.querySelector('input[name="form_key"]') || {}).value || '', out = {};
  for (let i = 0; i < items.length; i += 40) { const r = await fetch('/quickorder/ajax/search/', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ items: JSON.stringify(items.slice(i, i + 40)), errorType: 'item', form_key: key }) });
    if (!r.ok) return { err: 'Schnellbestellung antwortet nicht (HTTP ' + r.status + ')' }; const j = await r.json();
    for (const x of Object.values(j.items || {})) { const t = new DOMParser().parseFromString(String(x.result || ''), 'text/html').body.textContent.trim(); out[String(x.sku).toUpperCase()] = { ok: !Number(x.isError), msg: t.slice(0, 200) }; } }
  return { items: out };
}
function asmSubmit(items) { // läuft in der Asmodee-Seite: Formular „Schnellbestellung“ mit unseren Zeilen abschicken (Knopf „In den Warenkorb“)
  const form = document.querySelector('form.form-addbysku[action*="/quickorder/"]'); if (!form) return { err: 'Die Schnellbestellung sieht anders aus als erwartet. Es wurde nichts in den Warenkorb gelegt.' };
  const key = (document.querySelector('input[name="form_key"]') || {}).value; if (!key) return { err: 'Sicherheitsschlüssel der Seite fehlt. Es wurde nichts in den Warenkorb gelegt.' };
  form.querySelectorAll('[name^="items["],[name="multiple_skus"],[name="form_key"]').forEach((e) => e.removeAttribute('name'));
  const add = (n, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = n; i.value = v; form.appendChild(i); };
  items.forEach((x, i) => { add('items[' + i + '][sku]', x.sku); add('items[' + i + '][qty]', String(x.qty)); }); add('form_key', key);
  setTimeout(() => HTMLFormElement.prototype.submit.call(form), 50); return { ok: true };
}
// 1.60 (Tommy, 23.12.: „nix passiert“): Stand und Fehler groß im Asmodee-Tab zeigen, die Meldung in der App sieht man von dort nicht
function asmNote(txt, bad, done) { // läuft in der Asmodee-Seite
  let d = document.getElementById('vb-asm-note'); if (!d) { d = document.createElement('div'); d.id = 'vb-asm-note'; d.setAttribute('role', 'status'); (document.body || document.documentElement).appendChild(d); }
  d.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;max-width:640px;padding:16px 22px;border-radius:8px;color:#fff;font:600 17px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4);background:' + (bad ? '#b00020' : '#1a7f37'); d.textContent = txt + (bad || done ? ' (Klick schließt)' : ''); if (bad || done) { d.style.cursor = 'pointer'; d.onclick = () => d.remove(); } if (done) setTimeout(() => d.remove(), 20000); return { ok: true };
}
// Die Anzeige darf das Ergebnis nie aufhalten (Seite lädt nicht fertig): sofort einfügen, höchstens 2 s warten
const asmSay = (tabId, args) => Promise.race([chrome.scripting.executeScript({ target: { tabId }, injectImmediately: true, func: asmNote, args }).catch(() => {}), wait(2000)]);
async function asmCart(items) {
  const st = { step: 'Seite öffnen', tab: 0 };
  try { return await asmCart1(items, st); }
  catch (e) { const m = String(e && e.message || e); if (st.tab) await asmSay(st.tab, ['✗ Nicht fertig geworden bei „' + st.step + '“: ' + m, true]); throw new Error(m + ' (Schritt: ' + st.step + ')'); }
}
async function asmCart1(items, st) {
  const ROOT = 'https://retail.asmodee.de/', old = (await chrome.storage.session.get('asmTab')).asmTab, prev = old ? await chrome.tabs.get(old).catch(() => null) : null;
  // nur den eigenen Tab vom letzten Mal wiederverwenden, nie einen von Tommy geöffneten (oder einen, der schon in der Kassa ist)
  const tab = prev && /^https:\/\/retail\.asmodee\.de\/(checkout\/cart|quickorder|customer\/account)/.test(prev.url || '') ? await chrome.tabs.update(old, { url: ROOT + 'quickorder/?vb=' + Date.now(), active: true }) : await chrome.tabs.create({ url: ROOT + 'quickorder/', active: true });
  st.tab = tab.id; await chrome.storage.session.set({ asmTab: tab.id }); try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {} await wait(300);
  const run = async (func, args) => { const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args: args || [] }); if (!r || !r.result) throw new Error('Die Asmodee-Seite antwortet nicht.'); if (r.result.err) throw new Error(r.result.err); return r.result; };
  const loaded = async (test) => { for (let i = 0; i < 60; i++) { await wait(500); const t = await chrome.tabs.get(tab.id).catch(() => null); if (!t) throw new Error('Der Asmodee-Tab wurde geschlossen.'); if (t.status === 'complete' && test(t.url || '')) return t.url; } return ''; };
  const nk = (k) => (/^\d+$/.test(k) ? k.replace(/^0+(?=\d)/, '') : k), sum = (s) => { const m = {}; for (const x of s.items) m[nk(x.sku)] = (m[nk(x.sku)] || 0) + x.qty; return m; };
  if (!await loaded((u) => u.startsWith(ROOT + 'quickorder'))) throw new Error('Die Asmodee-Seite lädt nicht.');
  const say = async (step, txt) => { st.step = step; await asmSay(tab.id, ['⏳ ' + txt, false]); };
  await say('Warenkorb lesen', 'Asmodee-Warenkorb wird gefüllt, bitte warten und nichts anklicken …'); const s0 = await run(asmState); if (s0.login) { await chrome.tabs.update(tab.id, { url: ROOT + 'customer/account/login/' }); return { login: true }; }
  await say('Artikelnummern prüfen', items.length + ' Artikelnummern werden geprüft, bitte warten …'); const have = sum(s0), chk = (await run(asmCheck, [items])).items, msg = {};
  for (const x of items) if (!chk[x.sku] || !chk[x.sku].ok) msg[x.sku] = (chk[x.sku] && chk[x.sku].msg) || 'vom Shop nicht angenommen';
  const todo = items.filter((x) => !msg[x.sku]).map((x) => ({ sku: x.sku, qty: x.qty - (have[nk(x.sku)] || 0) })).filter((x) => x.qty > 0);
  let now = have;
  if (todo.length) { await say('In den Warenkorb legen', todo.length + ' Artikel werden in den Warenkorb gelegt, bitte warten …');
    // Das Absenden lädt die Seite neu: Marke setzen und warten, bis sie weg ist
    await run(() => { window.__vbAsm = 1; return { ok: true }; }); await run(asmSubmit, [todo]);
    let gone = false; for (let i = 0; i < 120 && !gone; i++) { await wait(500); const t = await chrome.tabs.get(tab.id).catch(() => null); if (!t) throw new Error('Der Asmodee-Tab wurde geschlossen. Bitte den Warenkorb dort prüfen.'); if (t.status !== 'complete') continue;
      try { const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => !window.__vbAsm }); gone = !!(r && r.result); } catch (e) {} }
    if (!gone) throw new Error('Der Asmodee-Shop hat nicht rechtzeitig geantwortet. Bitte den Warenkorb dort prüfen, ein zweiter Klick ergänzt nur, was fehlt.');
    st.step = 'Warenkorb nachprüfen'; now = sum(await run(asmState));
  }
  const t = await chrome.tabs.get(tab.id).catch(() => null); if (t && !/\/checkout\/cart/.test(t.url || '')) await chrome.tabs.update(tab.id, { url: ROOT + 'checkout/cart/' });
  // Zum Schluss den Warenkorb zeigen, mit Ergebnis obenauf
  { const ok = items.filter((x) => (now[nk(x.sku)] || 0) >= x.qty).length; for (let i = 0; i < 20; i++) { const q = await chrome.tabs.get(tab.id).catch(() => null); if (!q || (q.status === 'complete' && /\/checkout\/cart/.test(q.url || ''))) break; await wait(500); }
    await asmSay(tab.id, [ok + ' von ' + items.length + ' Artikeln liegen im Warenkorb. Bitte prüfen und selbst bestellen.' + (ok < items.length ? ' Was fehlt, steht in der App.' : ''), false, true]); }
  const mine = new Set(items.map((x) => nk(x.sku)));
  // Neue, unbekannte Nummern im Warenkorb und eigene fehlen: Shop führt sie anders → App sperrt den zweiten Klick
  if (todo.some((x) => !now[nk(x.sku)]) && Object.keys(now).some((k) => !mine.has(k) && (now[k] || 0) > (have[k] || 0))) return { odd: true };
  return { rows: items.map((x) => ({ sku: x.sku, want: x.qty, got: now[nk(x.sku)] || 0, msg: msg[x.sku] || '' })), other: Object.keys(now).filter((k) => !mine.has(k)).length };
}
// 1.65 (Tommy, 29.12.): Warenkorb von cubegolem.de und cubegolem.si (gleiche Shop-Software). Zwei Schritte, beide laufen in einem Tab des Shops mit der Anmeldung dort:
// cgcheck = Artikel suchen (Bestellnummer, Mindestmenge, Schritt, Preis), nur lesen · cgcart = fehlende Mengen einzeln in den Warenkorb legen und nachprüfen. Bestellt nie.
const CG_ROOT = { de: 'https://cubegolem.de/', si: 'https://cubegolem.si/', burst: 'https://www.burstspiele.de/shop2/', bf: 'https://www.blackfire.eu/', pegasus: 'https://b2b.pegasus.de/' };
const BS_CART = 'index.php?page=article&action=shoppingcart', BS_IMP = 'index.php?page=article&action=importshoppingcart';
const cgCartUrl = (shop) => CG_ROOT[shop] + (shop === 'burst' ? BS_CART + '&vb=' : shop === 'bf' ? 'en-gb/shop/basket?vb=' : shop === 'pegasus' ? 'checkout/cart?vb=' : 'cart?vb=') + Date.now(), cgLoginUrl = (shop) => CG_ROOT[shop] + (shop === 'burst' ? 'index.php' : shop === 'bf' ? 'en-gb/profile/login' : shop === 'pegasus' ? 'account/login' : 'login'); // Burst: Anmeldung ist ein Fenster auf jeder Seite
async function cgLook(items) { // läuft in der Shop-Seite: liest nur die Suche
  const ek = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, ''), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = [];
  const find = async (q) => { const r = await fetch('/search/' + encodeURIComponent(q), { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) throw new Error('Suche antwortet nicht (HTTP ' + r.status + ')');
    const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="logout"],form[action*="logout"]')) return null;
    return [...d.querySelectorAll('.product-miniature')].map((m) => { const t = m.textContent.replace(/\s+/g, ' '), box = m.querySelector('.product-detail'), k = /SKU:\s*(\S+)\s*\|\s*EAN:\s*(\d*)/i.exec(box ? box.textContent.replace(/\s+/g, ' ') : t); if (!k) return null;
      const f = m.querySelector('form[action*="/cart/add/"]'), q1 = f && f.querySelector('[name="qty"]'), id = f && (/\/cart\/add\/(\d+)/.exec(f.getAttribute('action')) || [])[1], a = m.querySelector('.product-title a[href*="/product/"],a[href*="/product/"]'), ic = m.querySelector('i[class*="fa-battery"]');
      const pr = /(\d{1,3}(?:\.\d{3})*,\d{2})\s*€/
        .exec([...m.querySelectorAll('h4')].map((e) => e.textContent).join(' ') || t.slice(t.search(/EAN:/i) + 4 + k[2].length)); // erster Preis = dein Preis, „Base Price“ steht dahinter
      return { sku: k[1].toUpperCase(), ean: k[2], id: id || '', min: Math.max(1, Math.round(Number(q1 && q1.getAttribute('min'))) || 1), step: Math.max(1, Math.round(Number(q1 && q1.getAttribute('step'))) || 1), price: pr ? Number(pr[1].replace(/\./g, '').replace(',', '.')) : 0,
        slug: a ? a.getAttribute('href').split('/product/')[1].split(/[?#]/)[0] : '', name: a ? (m.querySelector('.product-title') || a).textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : '', stock: ic ? (/fa-battery-([a-z-]+)/.exec(ic.className) || [])[1] || '' : '' }; }).filter(Boolean); };
  try { for (const x of items) { let hit = null, many = 0, bad = '';
    for (const q of [x.ean, x.sku]) { if (!q || hit) continue; const L = await find(q); if (!L) return { login: true };
      const same = L.filter((h) => (x.sku && h.sku === x.sku) || (x.ean && ek(h.ean) === ek(x.ean))), exact = same.filter((h) => x.sku && h.sku === x.sku), P = exact.length ? exact : same;
      if (P.length === 1) hit = P[0]; else if (P.length > 1) { const b = P.filter((h) => x.ean && ek(h.ean) === ek(x.ean)); if (b.length === 1) hit = b[0]; else many = P.length; } await wait(150); }
    if (!hit) bad = many ? many + ' passende Artikel im Shop, bitte dort von Hand' : 'im Shop nicht gefunden'; else if (!hit.id) bad = 'im Shop gerade nicht bestellbar';
    out.push({ k: x.k, ...(hit || {}), msg: bad }); } } catch (e) { return { err: String(e && e.message || e) }; }
  return { rows: out };
}
async function cgState() { // läuft in der Shop-Seite: was liegt im Warenkorb? Schlüssel = Artikel-ID des Shops (Mengenfeld qty[766], dieselbe Nummer wie in /cart/add/766)
  const r = await fetch('/cart', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return { err: 'Warenkorb nicht lesbar (HTTP ' + r.status + ')' };
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="logout"],form[action*="logout"]')) return { login: true };
  const tok = (d.querySelector('input[name="_token"]') || {}).value || '', items = {}, box = d.querySelector('.page-content') || d.body, F = [...box.querySelectorAll('input[name^="qty["]')], rem = box.querySelectorAll('a[href*="/cart/rem/"]').length;
  for (const i of F) { const id = (/^qty\[(\d+)\]$/.exec(i.getAttribute('name')) || [])[1], q = Number(i.getAttribute('value')); if (!id || !(q > 0)) return { err: 'Der Warenkorb sieht anders aus als erwartet. Bitte im Shop nachsehen, was schon drin liegt.' }; items[id] = (items[id] || 0) + q; }
  // alle Zeilen gelesen oder wirklich leer (keine Tabelle, kein Artikel, unabhängig vom Wortlaut), sonst lieber abbrechen als doppelt hineinlegen
  if (rem !== F.length || (!F.length && box.querySelector('table,a[href*="/product/"],input[name^="qty"]'))) return { err: 'Der Warenkorb konnte nicht sicher gelesen werden. Bitte im Shop nachsehen, was schon drin liegt.' };
  return { items, tok };
}
async function cgAdd(id, qty, tok) { // läuft in der Shop-Seite: wie der Knopf „Warenkorb“ neben dem Artikel
  if (!tok) return { err: 'Sicherheitsschlüssel der Seite fehlt.' };
  const r = await fetch('/cart/add/' + id, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ _token: tok, qty: String(qty) }) });
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'), a = d.querySelector('.alert-danger,.alert-warning,.invalid-feedback'); return { ok: r.ok, msg: r.ok ? (a ? a.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) : '') : 'Shop antwortet mit HTTP ' + r.status };
}
const cgRun = async (tabId, func, args) => { const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args: args || [] }); if (!r || !r.result) throw new Error('Der Shop antwortet nicht.'); return r.result; };
async function cgTab(shop, active) { // eigenen Tab vom letzten Mal wiederverwenden, nie einen von Tommy geöffneten oder einen in der Kassa
  const root = CG_ROOT[shop], key = 'cgTab_' + shop, old = (await chrome.storage.session.get(key))[key], prev = old ? await chrome.tabs.get(old).catch(() => null) : null, mine = prev && String(prev.url || '').startsWith(root) && (shop === 'burst' ? /[?&]action=(import)?shoppingcart(&|$)|\/index\.php$/.test(prev.url) : shop === 'bf' ? /^\/en-gb\/(shop\/basket|profile\/login)?\/?$/.test(new URL(prev.url).pathname) : shop === 'pegasus' ? /^\/(checkout\/cart|account(\/login)?|B2B-Home)\/?$/.test(new URL(prev.url).pathname) : /^\/(cart|login|account|search\/?.*)?\/?$/.test(new URL(prev.url).pathname));
  const url = cgCartUrl(shop), tab = mine ? await chrome.tabs.update(old, { url, ...(active ? { active: true } : {}) }) : await chrome.tabs.create({ url, active: !!active });
  await chrome.storage.session.set({ [key]: tab.id }); if (active) try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {}
  await wait(300); for (let i = 0; i < 60; i++) { await wait(500); const t = await chrome.tabs.get(tab.id).catch(() => null); if (!t) throw new Error('Der Shop-Tab wurde geschlossen.'); if (t.status === 'complete') { if (!String(t.url || '').startsWith(root)) throw new Error('Der Shop leitet auf eine andere Seite um.'); return tab.id; } }
  throw new Error('Der Shop lädt nicht.');
}
async function cgLogin(tabId, shop) { await chrome.tabs.update(tabId, { url: cgLoginUrl(shop), active: true }); return { login: true }; }
// Antwort: ok = angemeldet · login = Anmeldeseite ist jetzt offen · wait = noch nicht angemeldet · gone = Tab zu
async function shopLogin(shop, open, force, appTab) {
  const asm = shop === 'asm', root = asm ? 'https://retail.asmodee.de/' : CG_ROOT[shop], key = asm ? 'asmTab' : 'cgTab_' + shop, bs = shop === 'burst', page = asm ? root + 'customer/account/login/' : cgLoginUrl(shop), state = asm ? asmState : bs ? bsState : shop === 'bf' ? bfState : shop === 'pegasus' ? pgState : cgState;
  let id = (await chrome.storage.session.get(key))[key], t = id ? await chrome.tabs.get(id).catch(() => null) : null; if (t && !String(t.url || '').startsWith(root)) { if (!open) return { wait: true }; t = null; } // Anmeldung läuft evtl. über eine andere Adresse
  if (!t && !open) return { gone: true };
  if (!t) { id = (await chrome.tabs.create({ url: asm ? root + 'quickorder/' : cgCartUrl(shop), active: false })).id; await chrome.storage.session.set({ [key]: id }); }
  if (open) { t = null; for (let i = 0; i < 60; i++) { t = await chrome.tabs.get(id).catch(() => null); if (!t) return { gone: true }; if (t.status === 'complete') break; await wait(500); } if (!String(t.url || '').startsWith(root)) throw new Error('Der Shop leitet auf eine andere Seite um.'); }
  // Solange die Anmeldeseite offen ist, nichts abfragen (stört sonst evtl. das Einloggen); force = Knopf „Ich bin angemeldet“
  else if (!force && (t.status !== 'complete' || /login/i.test(new URL(t.url).pathname))) return { wait: true };
  const s = await cgRun(id, state); if (!s.login && s.err && !asm) return { ok: true }; if (s.err) throw new Error(s.err);
  if (!s.login) { if (!open && appTab) { await chrome.tabs.update(appTab, { active: true }).then((a) => chrome.windows.update(a.windowId, { focused: true })).catch(() => {}); } return { ok: true }; }
  // Beim Nachsehen nie umleiten oder nach vorne holen (sonst ginge z. B. „Passwort vergessen“ nicht), nur beim Start und beim Knopf „Ich bin angemeldet“
  if (open || (force && !bs && !/login/i.test(new URL(t.url).pathname))) { const n = await chrome.tabs.update(id, { url: page, active: true }); try { await chrome.windows.update(n.windowId, { focused: true }); } catch (e) {} }
  if (open) { for (let i = 0; i < 40; i++) { await wait(500); const n = await chrome.tabs.get(id).catch(() => null); if (!n || (n.status === 'complete' && (bs || /login/i.test(n.url || '')))) break; } if (bs) await cgRun(id, bsLoginOpen).catch(() => {}); await asmSay(id, ['Bitte hier anmelden. Danach geht es in der App von selbst weiter.', false, true]); return { login: true }; }
  return { wait: true };
}
// 1.69 (Tommy, 29.12.): Burst. Artikel, Abgabemenge (= Schritt im Shop) und lieferbare Menge kommen aus der Artikelliste (CSV) von Burst, der Rückstand aus dem Kundenkonto.
// In den Warenkorb kommt alles auf einmal über Bursts eigene Seite „Importieren“ (je Zeile Artikelnummer und Menge). Bestellt nie.
async function bsLook(items) { // läuft in der Shop-Seite: nur lesen
  try { const doc = async (u) => { const r = await fetch(u, { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) throw new Error('Burst antwortet nicht (HTTP ' + r.status + ')'); return new DOMParser().parseFromString(await r.text(), 'text/html'); };
    const b = await doc('/shop2/index.php?page=account&action=backorder'); if (!b.querySelector('a[href*="action=logout"]')) return { login: true };
    const back = {}; let odd = !!b.querySelector('table'); for (const t of b.querySelectorAll('table')) { const H = [...t.querySelectorAll('th')].map((e) => e.textContent.trim()), a = H.indexOf('Artikelnummer'), q = H.indexOf('Rückstand'); if (a < 0 || q < 0) continue; odd = false;
      for (const tr of t.querySelectorAll('tr')) { const c = tr.querySelectorAll('td'); if (c.length <= Math.max(a, q)) continue; const k = c[a].textContent.trim().toUpperCase(), n = parseInt(c[q].textContent, 10) || 0; if (k && n > 0) back[k] = (back[k] || 0) + n; } }
    const r = await fetch('/burst/files/Artikelliste.csv', { credentials: 'same-origin', cache: 'no-cache' }); if (!r.ok) throw new Error('Die Artikelliste von Burst ist nicht erreichbar (HTTP ' + r.status + ')'); const t = (await r.text()).replace(/^\uFEFF/, '');
    const up = (s) => String(s || '').trim().toUpperCase(), ek = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, ''), bySku = new Map(), byEan = new Map(), put = (m, k, v) => { if (k) { const L = m.get(k); if (L) L.push(v); else m.set(k, [v]); } };
    let H = null, row = [], c = '', q = false; const wantS = new Set(items.map((x) => up(x.sku)).filter(Boolean)), wantE = new Set(items.map((x) => ek(x.ean)).filter(Boolean)), need = ['Artikelnummer', 'EAN/ISBN', 'Abgabemenge', 'Lieferbare Menge', 'Aktueller Preis'];
    const num = (s) => { const v = String(s || '').replace(/[^\d.,-]/g, ''); return Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v) || 0; };
    const end = () => { row.push(c); c = ''; const R = row; row = []; if (!H) { H = {}; R.forEach((n, i) => { H[n.trim()] = i; }); if (need.some((n) => H[n] == null)) throw new Error('Die Artikelliste von Burst sieht anders aus als erwartet.'); return; }
      const sku = String(R[H['Artikelnummer']] || '').trim(), ean = String(R[H['EAN/ISBN']] || '').trim(), s = up(sku), e = ek(ean); if (!sku || (!wantS.has(s) && !(e && wantE.has(e)))) return;
      const st = Math.max(1, Math.round(num(R[H['Abgabemenge']])) || 1), fr = String(R[H['Lieferbare Menge']] || '').trim(), h = { sku: s, id: sku, ean, min: st, step: st, price: num(R[H['Aktueller Preis']]), ...(/^\d+$/.test(fr) ? { free: Number(fr), stock: Number(fr) > 0 ? 'full' : 'empty' } : {}), back: odd ? -1 : back[s] || 0 }; put(bySku, s, h); put(byEan, e, h); };
    for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === ',') { row.push(c); c = ''; } else if (x === '\n') end(); else if (x !== '\r') c += x; } if (c || row.length) end();
    return { rows: items.map((x) => { const S = (x.sku && bySku.get(up(x.sku))) || [], E = (x.ean && byEan.get(ek(x.ean))) || []; let hit = null, msg = '';
      if (S.length === 1) hit = S[0]; else if (S.length > 1) msg = 'Nummer gibt es bei Burst ' + S.length + '-mal, bitte dort von Hand'; else if (E.length === 1) hit = E[0]; else if (E.length) msg = E.length + ' passende Artikel bei Burst, bitte dort von Hand'; else msg = 'bei Burst nicht gefunden';
      if (hit && (bySku.get(hit.sku) || []).length > 1) { hit = null; msg = 'Nummer gibt es bei Burst mehrmals, bitte dort von Hand'; } // die Import-Seite kennt nur die Nummer
      if (hit && (/[\s,;]/.test(hit.id) || /^\d+$/.test(hit.id))) { hit = { ...hit, id: '' }; msg = 'diese Nummer kann der Burst-Import nicht lesen, bitte dort von Hand'; }
      return { k: x.k, ...(hit || {}), msg }; }) };
  } catch (e) { return { err: String(e && e.message || e) }; }
}
async function bsState(ids) { // läuft in der Shop-Seite: angemeldet? was liegt im Warenkorb? ids = unsere Artikelnummern
  const r = await fetch('/shop2/index.php?page=article&action=shoppingcart', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return { err: 'Warenkorb nicht lesbar (HTTP ' + r.status + ')' };
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="action=logout"]')) return { login: true };
  const badge = parseInt((d.querySelector('#shoppingcartnumber') || {}).textContent, 10), F = [...d.querySelectorAll('input[name^="amount"],input.shoppingcartamount')].filter((i) => Number(i.getAttribute('value')) > 0), up = (s) => String(s).toUpperCase();
  if (!F.length) return badge === 0 && /Warenkorb ist leer/i.test(d.body.textContent) ? { items: {}, n: 0, other: 0 } : { unread: true, n: badge || 0 };
  const own = new Map((ids || []).map((x) => [up(x), x])), items = {}; let other = 0;
  for (const i of F) { let e = i.closest('tr') || i.parentElement, hit = ''; // Zeile des Mengenfelds: die Artikelnummer steht als eigenes Wort darin
    for (let n = 0; e && n < 6; n++, e = e.parentElement) { if (F.some((o) => o !== i && e.contains(o))) break; const w = new Set(up([...e.querySelectorAll('*')].map((x) => [...x.childNodes].filter((y) => y.nodeType === 3).map((y) => y.nodeValue).join(' ')).join(' ') + ' ' + [...e.childNodes].filter((y) => y.nodeType === 3).map((y) => y.nodeValue).join(' ')).split(/[\s,;:()|]+/)); const H = [...own.keys()].filter((k) => w.has(k)); if (H.length === 1) { hit = own.get(H[0]); break; } if (H.length) break; }
    if (hit) items[hit] = (items[hit] || 0) + Number(i.getAttribute('value')); else other++; }
  return { items, n: F.length, other };
}
function bsLoginOpen() { const a = document.querySelector('a[href="#LoginModal"]'); if (a) a.click(); return { ok: true }; } // läuft in der Shop-Seite: Anmeldefenster öffnen
function bsImport(text) { // läuft auf der Seite „Importieren“: Liste eintragen und Bursts eigenen Knopf drücken
  const a = document.querySelector('textarea[name="import"]'), f = a && a.form, b = f && f.querySelector('button[type="submit"],input[type="submit"]'); if (!b) return { err: 'Die Import-Seite von Burst sieht anders aus als erwartet. Es wurde nichts in den Warenkorb gelegt.' };
  a.value = text; setTimeout(() => b.click(), 50); return { ok: true };
}
function bsMsg() { return { ok: true, at: performance.timeOrigin, imp: !!document.querySelector('textarea[name="import"]'), txt: [...document.querySelectorAll('.alert')].filter((e) => e.offsetParent).map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ').slice(0, 300) }; }
async function bsCheck(shop, items) { const tab = await cgTab(shop, false), r = await cgRun(tab, bsLook, [items]); if (r.login) return cgLogin(tab, shop); if (r.err) throw new Error(r.err); return { rows: r.rows }; }
async function bsCart(shop, items) {
  const tab = await cgTab(shop, true), say = (t, bad, done) => asmSay(tab, [t, !!bad, !!done]), ids = items.map((x) => x.id); let sent = false;
  const load = async () => { for (let i = 0; i < 60; i++) { await wait(500); const t = await chrome.tabs.get(tab).catch(() => null); if (!t) throw new Error('Der Shop-Tab wurde geschlossen.'); if (t.status === 'complete') return t; } throw new Error('Der Shop lädt nicht.'); };
  try { if (new Set(ids).size !== ids.length) throw new Error('Eine Artikelnummer ist doppelt in der Liste.'); const wrong = items.find((x) => x.qty % x.step); if (wrong) throw new Error(wrong.id + ': Menge ' + wrong.qty + ' geht nur in ' + wrong.step + 'er-Schritten.');
    const s0 = await cgRun(tab, bsState, [ids]); if (s0.login) return cgLogin(tab, shop); if (s0.err) throw new Error(s0.err);
    if (s0.unread && !s0.n) throw new Error('Der Warenkorb von Burst konnte nicht gelesen werden (steht der Shop auf Deutsch?). Es wurde nichts hineingelegt.'); if (s0.n || s0.unread) throw new Error('Im Warenkorb von Burst liegt schon etwas. Bitte dort zuerst bestellen oder den Warenkorb leeren, dann noch einmal klicken. Es wurde nichts hineingelegt.');
    await chrome.tabs.update(tab, { url: CG_ROOT[shop] + BS_IMP }); await load(); await say('⏳ Warenkorb wird gefüllt, bitte warten und nichts anklicken …');
    const m0 = await cgRun(tab, bsMsg), r = await cgRun(tab, bsImport, [items.map((x) => x.id + ';' + x.qty).join('\n')]); if (r.err) throw new Error(r.err); sent = true;
    let m = null; for (let i = 0; i < 60; i++) { await wait(500); const t = await chrome.tabs.get(tab).catch(() => null); if (!t) throw new Error('Der Shop-Tab wurde geschlossen.'); if (t.status !== 'complete') continue; m = await cgRun(tab, bsMsg).catch(() => null); if (m && m.at !== m0.at) break; m = null; } // neue Seite geladen = Burst hat die Liste verarbeitet
    const s = await cgRun(tab, bsState, [ids]); if (s.err || s.login || s.unread || !s.n || !m) throw new Error('Die Liste wurde an Burst geschickt, der Warenkorb konnte aber nicht nachgeprüft werden.' + (m && m.txt ? ' Burst meldet: ' + m.txt : ''));
    const now = s.items, ok = items.filter((x) => (now[x.id] || 0) >= x.qty).length; if (s.other) throw new Error('Die Liste wurde an Burst geschickt, bei ' + s.other + ' Zeilen im Warenkorb konnte die Artikelnummer aber nicht gelesen werden. Bitte dort von Hand prüfen.'); // vorher leer, also sind es unsere
    await chrome.tabs.update(tab, { url: CG_ROOT[shop] + BS_CART }); await load(); await say(ok + ' von ' + items.length + ' Artikeln liegen im Warenkorb. Bitte prüfen und selbst bestellen.' + (ok < items.length ? ' Was fehlt, steht in der App.' : ''), false, true);
    return { rows: items.map((x) => ({ k: x.k, want: x.qty, got: now[x.id] || 0, msg: (now[x.id] || 0) < x.qty && m.txt ? 'Burst meldet: ' + m.txt : '' })), other: s.other };
  } catch (e) { const m = String(e && e.message || e); await say('✗ ' + m, true); return { error: m + ' (burstspiele.de)', odd: sent, k: 0, added: sent ? 1 : 0 }; }
}
// 1.70 (Tommy, 29.12.): Blackfire (Sana Commerce). Die Trefferliste der Suche nennt Item No., Product No. (Hersteller), EAN, Preis, Bestand, Mindestmenge und eigenen Rückstand.
// Findet die Suche nichts, zeigt sie den ganzen Katalog → nur Treffer zählen, deren EAN oder Nummer passt. In den Warenkorb kommt alles auf einmal über dieselbe Schnittstelle wie Blackfires CSV-Upload. Bestellt nie.
async function bfLook(items) { // läuft in der Shop-Seite: nur lesen
  const T = (e) => (e ? e.textContent : '').replace(/\s+/g, ' ').trim(), ek = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, ''), up = (s) => String(s || '').trim().toUpperCase(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const real = (e) => { const d = String(e || '').replace(/\D/g, ''), k = ek(d); return k.length >= 8 && !(d.length === 13 && d[0] === '2'); }; // 2… = in etron selbst vergebene EAN
  const code = (s) => up(s).replace(/^\d+\//, ''); // „449/61858“ → „61858“
  const find = async (q) => { let r; for (let i = 0; i < 2; i++) { r = await fetch('/en-gb/search?q=' + encodeURIComponent(q), { credentials: 'same-origin', cache: 'no-store' }); if (r.ok) break; await wait(1500); } if (!r.ok) throw new Error('Suche antwortet nicht (HTTP ' + r.status + ')');
    const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="/profile/logout"]')) return null;
    const n = /(\d+)\s*product\(s\) found/i.exec(d.body.textContent), L = [...d.querySelectorAll('.product-info')]; if (!n && !L.length) throw new Error('Die Suche von Blackfire sieht anders aus als erwartet.');
    return L.map((m) => { const id = T(m.querySelector('.product-id-value')); if (!/^\d+$/.test(id)) return null; const at = T(m.querySelector('.product-attributes')), g = (re) => (re.exec(at) || [])[1] || '';
      const i = m.querySelector('input[data-min]'), num = (v) => Math.max(1, Math.round(Number(v)) || 1), U = [...m.querySelectorAll('[name="unitOfMeasureId"]')], st = T(m.querySelector('.erpbase_stocklevel')), pr = m.querySelector('[itemprop="price"]'), own = T(m.querySelector('.backorder_preorder_quantity_plp')), sum = (re) => [...own.matchAll(re)].reduce((s, x) => s + Number(x[1]), 0);
      return { id, sku: id, code: g(/Product No:\s*(.*?)\s*(?:EAN:|Preorder Deadline:|Release Date:|Sales Status:|$)/), ean: g(/EAN:\s*(\d+)/), min: num(i && i.dataset.min), step: num(i && i.dataset.step), price: Number(pr && pr.getAttribute('content')) || 0, name: T(m.querySelector('.product-title')).slice(0, 160),
        many: U.length !== 1 || U[0].tagName === 'SELECT', uid: U[0] ? U[0].value : '', uom: T(m.querySelector('.lbl-uom')), can: !!i, st, sale: g(/Sales Status:\s*(.*?)\s*$/), rel: g(/Release Date:\s*([\d/]+)/), stock: /^in stock/i.test(st) ? 'full' : /^low/i.test(st) ? 'half' : 'empty', back: sum(/back\s?order\s*:\s*(\d+)/gi), pre: sum(/pre\s?order\s*:\s*(\d+)/gi) }; }).filter(Boolean); };
  const one = async (x) => { const E = real(x.ean) ? [...new Set([x.ean, x.ean.replace(/^0/, ''), ek(x.ean), ek(x.ean).padStart(12, '0'), ek(x.ean).padStart(13, '0')])] : []; let hits = [], how = '';
    if (!E.length && !x.sku) return { k: x.k, msg: 'keine brauchbare Nummer oder EAN in etron' }; // nicht gesucht ist nicht „gibt es nicht mehr“
    for (const q of E) { const L = await find(q); if (!L) return { login: true }; hits = L.filter((h) => ek(h.ean) === ek(x.ean)); if (hits.length) { how = 'ean'; break; } }
    let other = ''; if (!hits.length && x.sku) { const L = await find(x.sku); if (!L) return { login: true }; const c = L.filter((h) => h.code && (up(h.code) === x.sku || code(h.code) === code(x.sku))), no = L.filter((h) => h.id === x.sku);
      const clash = (h) => real(h.ean) && real(x.ean); // beide haben eine echte EAN, aber verschiedene
      if (c.length) { hits = [...c, ...no.filter((h) => !c.some((y) => y.id === h.id) && !clash(h))]; how = hits.length > c.length ? 'no' : 'code'; } else if (no.length && !clash(no[0])) { hits = no; how = 'no'; } else if (no.length) other = 'die Nummer ' + x.sku + ' gehört bei Blackfire zu „' + no[0].name + '“';
      if (how === 'code' && hits.some(clash)) how = 'clash'; }
    if (hits.length > 1 && how !== 'no') { const b = hits.filter((h) => x.sku && (h.id === x.sku || code(h.code) === code(x.sku))); if (b.length === 1) hits = b; }
    if (!hits.length) return { k: x.k, gone: true, msg: 'bei Blackfire nicht gefunden' + (other ? ' (' + other + ')' : '') }; if (hits.length > 1) return { k: x.k, msg: hits.length + ' passende Artikel bei Blackfire, bitte dort von Hand' };
    const h = hits[0], bad = h.many ? 'mehrere Einheiten bei Blackfire, bitte dort von Hand' : !h.can || !h.price ? 'bei Blackfire gerade nicht bestellbar' : ''; const { many, can, ...o } = h; return { k: x.k, ...o, how, ...(bad ? { id: '' } : {}), msg: bad }; };
  try { const rows = []; for (let i = 0; i < items.length; i += 3) { const R = await Promise.all(items.slice(i, i + 3).map(one)); if (R.some((r) => r.login)) return { login: true }; rows.push(...R); } return { rows }; } catch (e) { return { err: String(e && e.message || e) }; }
}
async function bfState() { // läuft in der Shop-Seite: angemeldet? was liegt im Warenkorb? Schlüssel = Item No.
  const r = await fetch('/en-gb/shop/basket', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return { err: 'Warenkorb nicht lesbar (HTTP ' + r.status + ')' };
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="/profile/logout"]')) return { login: true };
  const odd = { err: 'Der Warenkorb von Blackfire konnte nicht sicher gelesen werden. Bitte im Shop nachsehen, was schon drin liegt.' }, box = d.querySelector('#basketPage'); if (!box) return odd;
  const R = [...box.querySelectorAll('tr[data-productid]')], F = box.querySelectorAll('input[name^="lines["][name$="].Quantity"]').length, items = {}; if (R.length !== F || (!R.length && !box.classList.contains('basket-empty'))) return odd;
  for (const t of R) { const id = t.dataset.productid, q = Number(String((t.querySelector('input[name$="].Quantity"]') || { getAttribute() {} }).getAttribute('value') || '').replace(',', '.')); if (!id || !(q > 0)) return odd; items[id] = (items[id] || 0) + q; }
  return { items, n: R.length };
}
async function bfPost(lines) { // läuft in der Shop-Seite selbst (world MAIN): dieselbe Funktion wie Blackfires CSV-Upload
  const A = window.Sana && window.Sana.Api; if (!A || !A.post) return { err: 'Die Seite von Blackfire sieht anders aus als erwartet. Es wurde nichts in den Warenkorb gelegt.' };
  return await new Promise((ok) => { const t = setTimeout(() => ok({ late: true }), 90000), end = (v) => { clearTimeout(t); ok(v); }; A.post('/api/v1/basket/lines', { lines }).done((x) => end({ bad: (Array.isArray(x) ? x : []).map((y) => ({ id: String(y.ProductId || ''), st: Number(y.RejectedStatus) })) })).fail((x) => end({ fail: Number(x && x.status) || 0 })); });
}
async function bfCheck(shop, items) { const tab = await cgTab(shop, false), rows = []; for (let i = 0; i < items.length; i += 9) { const r = await cgRun(tab, bfLook, [items.slice(i, i + 9)]); if (r.login) return cgLogin(tab, shop); if (r.err) throw new Error(r.err); rows.push(...r.rows); } return { rows }; }
async function bfCart(shop, items, add) {
  const tab = await cgTab(shop, true), say = (t, bad, done) => asmSay(tab, [t, !!bad, !!done]); let sent = false;
  try { if (new Set(items.map((x) => x.id)).size !== items.length) throw new Error('Eine Artikelnummer ist doppelt in der Liste.');
    const s0 = await cgRun(tab, bfState); if (s0.login) return cgLogin(tab, shop); if (s0.err) throw new Error(s0.err);
    if (s0.n && !add) { await say('Im Warenkorb liegt schon etwas. Bitte in der App entscheiden, ob die Bestellung dazukommt.', true, true); return { full: s0.n }; }
    // Nur was fehlt: ein zweiter Klick legt nichts doppelt hinein. Der Shop prüft die Mindestmenge hier nicht, deshalb wir
    const msg = {}, L = []; for (const x of items) { const have = s0.items[x.id] || 0, rest = x.qty - have; if (rest <= 0) continue; if (x.qty < x.min || (x.qty - x.min) % x.step) { msg[x.id] = 'Die Menge passt nicht zur Mindestmenge ' + x.min + ' (Schritt ' + x.step + ')'; continue; } L.push({ ProductId: x.id, Quantity: String(rest), UnitOfMeasureId: '', VariantId: '' }); }
    let late = ''; if (L.length) { await say('⏳ Warenkorb wird gefüllt, bitte warten und nichts anklicken …'); sent = true;
      const [q] = await chrome.scripting.executeScript({ target: { tabId: tab }, world: 'MAIN', func: bfPost, args: [L] }), r = q && q.result; if (!r) throw new Error('Der Shop antwortet nicht.'); if (r.err) { sent = false; throw new Error(r.err); }
      if (r.late || r.fail != null) late = r.late ? 'Blackfire hat nicht rechtzeitig geantwortet' : 'Blackfire meldet einen Fehler (HTTP ' + r.fail + ')'; for (const b of r.bad || []) msg[b.id] = 'von Blackfire abgelehnt: ' + (['Artikel nicht verfügbar', 'nicht lagernd', 'Variante fehlt', 'Variante ungültig', 'Menge ungültig', 'Einheit ungültig'][b.st] || 'ohne Grund'); }
    const s = await cgRun(tab, bfState); if (s.err || s.login) throw new Error((L.length ? 'Die Artikel wurden an Blackfire geschickt, der Warenkorb konnte aber nicht nachgeprüft werden.' : 'Der Warenkorb konnte nicht nachgeprüft werden.') + (late ? ' ' + late + '.' : ''));
    if (late && !Object.keys(s.items).some((k) => (s.items[k] || 0) !== (s0.items[k] || 0))) { if (/rechtzeitig/.test(late)) throw new Error(late + '. Bitte im Warenkorb nachsehen.'); sent = false; throw new Error(late + '. Es wurde nichts in den Warenkorb gelegt.'); }
    const now = s.items, mine = new Set(items.map((x) => x.id)), ok = items.filter((x) => now[x.id] === x.qty).length;
    const t = await chrome.tabs.update(tab, { url: cgCartUrl(shop) }); for (let i = 0; i < 40; i++) { await wait(500); const q = await chrome.tabs.get(t.id).catch(() => null); if (!q || q.status === 'complete') break; }
    await say(ok + ' von ' + items.length + ' Artikeln liegen im Warenkorb. Bitte prüfen und selbst bestellen.' + (ok < items.length ? ' Was abweicht, steht in der App.' : ''), false, true);
    return { rows: items.map((x) => ({ k: x.k, want: x.qty, got: now[x.id] || 0, msg: msg[x.id] || '' })), other: Object.keys(now).filter((k) => !mine.has(k)).length };
  } catch (e) { const m = String(e && e.message || e); await say('✗ ' + m, true); return { error: m + ' (blackfire.eu)', odd: sent, k: 0, added: sent ? 1 : 0 }; }
}
// 1.71 (Tommy, 29.12.): Pegasus (b2b.pegasus.de, Shopware). Die genaue Artikelnummer führt in der Suche direkt auf die Produktseite. In den Warenkorb kommt alles auf einmal über dieselbe Adresse
// wie der Knopf „In den Warenkorb“, nachgeprüft wird über die Warenkorb-Daten des Shops (/checkout/cart.json). Bestellt nie, „Offene Positionen versenden“ wird nie angefasst.
async function pgBack() { // läuft in der Shop-Seite: Bestellrückstände je Artikelnummer (nur lesen)
  const r = await fetch('/account/back-orders', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return { err: 'Pegasus antwortet nicht (HTTP ' + r.status + ')' };
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="/account/logout"]')) return { login: true };
  const back = {}, box = d.querySelector('.order-table-wrapper'), R = box ? [...box.children].filter((e) => e.querySelector('.line-item-quantity-value')) : []; let odd = !/Bestellrückstände/i.test((d.querySelector('h1') || {}).textContent || '') || !!d.querySelector('.pagination') || (!!d.querySelector('.line-item-quantity-value') && !R.length);
  for (const e of R) { const k = (/Produkt-Nr\.?:\s*([A-Z0-9._-]+)/i.exec([...e.querySelectorAll('*')].filter((x) => !/^(SCRIPT|STYLE)$/.test(x.tagName)).flatMap((x) => [...x.childNodes]).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ').replace(/\s+/g, ' ')) || [])[1], q = parseInt(e.querySelector('.line-item-quantity-value').textContent, 10); if (!k || !(q > 0)) { odd = true; continue; } back[k.toUpperCase()] = (back[k.toUpperCase()] || 0) + q; }
  return { back, odd };
}
async function pgLook(items, back, odd) { // läuft in der Shop-Seite: liest nur Suche und Produktseiten
  const same = (a, b) => String(a || '').replace(/\D/g, '').length >= 8 && ek(a) !== '' && ek(a) === ek(b), ek = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, ''), up = (s) => String(s || '').trim().toUpperCase(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), last = (p) => { try { return up(decodeURIComponent(p.replace(/\/+$/, '').split('/').pop())); } catch (e) { return ''; } };
  const get = async (u) => { const r = await fetch(u, { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) throw new Error('Pegasus antwortet nicht (HTTP ' + r.status + ')'); const d = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!d.querySelector('a[href*="/account/logout"]')) throw Object.assign(new Error('login'), { login: true }); return { d, path: new URL(r.url).pathname }; };
  const page = ({ d, path }) => { const box = d.querySelector('.product-detail-buy') || d, m = (n) => { const e = box.querySelector('[itemprop="' + n + '"]'); return e ? String(e.getAttribute('content') || '').trim() : ''; }, f = d.querySelector('.product-detail-buy form[action*="/checkout/line-item/add"]'), q = f && [...f.querySelectorAll('input,select')].find((i) => /^lineItems\[[0-9a-f]{32}\]\[quantity\]$/.test(i.name)), sku = last(path);
    if (!sku || path === '/search' || !d.querySelector('.product-detail-buy')) return null; const n = (a) => Math.max(1, Math.round(Number(q && q.getAttribute(a))) || 1), dl = d.querySelector('.product-detail-buy .delivery-information'), note = dl ? dl.textContent.replace(/\s+/g, ' ').trim().replace(/\. Voraussichtlich wieder erhältlich ab /, ', ab ').slice(0, 120) : '', there = !!dl && (/delivery-available/.test(dl.className) || /^sofort verfügbar/i.test(note));
    return { sku, id: q ? /\[([0-9a-f]{32})\]/.exec(q.name)[1] : '', ean: m('gtin13') || m('gtin'), min: n('min'), step: n('step'), price: Number(m('price')) || 0, note: there ? '' : note, stock: there ? 'full' : 'empty', ...(there ? {} : { free: 0 }) }; };
  const out = [];
  try { for (const x of items) { let hit = null, many = 0;
    for (const q of [x.sku, x.ean]) { if (!q || hit) continue; const r = await get('/search?search=' + encodeURIComponent(q)), p = page(r); await wait(150);
      if (p) { if (p.sku === up(x.sku) || same(x.ean, p.ean)) hit = p; continue; }
      const L = [...new Set([...r.d.querySelectorAll('main a[href]')].map((a) => { try { const u = new URL(a.getAttribute('href'), location.origin); return u.origin === location.origin ? u.pathname : ''; } catch (e) { return ''; } }).filter((p) => /^\/[^/]+\/[A-Za-z0-9-]*\d[A-Za-z0-9-]*\/?$/.test(p) && !/^\/(account|checkout|search|media|theme)\//.test(p)))], own = L.filter((p) => last(p) === up(x.sku));
      if (!own.length && L.length > 5) { if (q === x.ean) many = L.length; continue; } // Suche nach EAN liefert sonst genau den Artikel
      const H = []; for (const u of own.length ? own : L) { const h = page(await get(u)); await wait(150); if (h && (h.sku === up(x.sku) || same(x.ean, h.ean))) H.push(h); }
      if (H.length === 1) hit = H[0]; else if (H.length) many = H.length; }
    out.push({ k: x.k, ...(hit ? { ...hit, back: back[hit.sku] || (odd ? -1 : 0) } : {}), msg: !hit ? (many ? many + ' mögliche Artikel bei Pegasus, bitte dort von Hand' : 'bei Pegasus nicht gefunden') : hit.id ? '' : 'bei Pegasus gerade nicht bestellbar' + (hit.note ? ' (' + hit.note + ')' : '') }); } } catch (e) { return e.login ? { login: true } : { err: String(e && e.message || e) }; }
  return { rows: out };
}
async function pgState() { // läuft in der Shop-Seite: angemeldet? was liegt im Warenkorb? Schlüssel = Artikel-ID des Shops
  const r = await fetch('/checkout/cart', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) return { err: 'Warenkorb nicht lesbar (HTTP ' + r.status + ')' };
  const d = new DOMParser().parseFromString(await r.text(), 'text/html'), empty = /Warenkorb ist leer/i.test((d.querySelector('main') || d.body).textContent); if (!d.querySelector('a[href*="/account/logout"]')) return { login: true };
  const c = await fetch('/checkout/cart.json', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }), j = c.ok ? await c.json().catch(() => null) : null; if (!j || !Array.isArray(j.lineItems)) return { err: 'Der Warenkorb von Pegasus konnte nicht gelesen werden. Bitte im Shop nachsehen, was schon drin liegt.' };
  if (empty !== !j.lineItems.length) return { err: 'Der Warenkorb von Pegasus konnte nicht sicher gelesen werden (steht der Shop auf Deutsch?). Bitte im Shop nachsehen, was schon drin liegt.' }; // Seite und Daten müssen zusammenpassen
  const items = {}; let other = 0, odd = 0; for (const l of j.lineItems) { const id = String(l.referencedId || l.id || ''); if (l.type === 'product' && /^[0-9a-f]{32}$/.test(id) && l.quantity > 0) items[id] = (items[id] || 0) + l.quantity; else { other++; if (l.type !== 'promotion') odd++; } }
  return { items, n: j.lineItems.length, other, odd };
}
async function pgAdd(L) { // läuft in der Shop-Seite: alle Artikel in einem Schritt, gleiche Felder wie das Formular auf der Produktseite
  const b = new URLSearchParams({ redirectTo: 'frontend.checkout.cart.page' }); for (const x of L) for (const [k, v] of Object.entries({ id: x.id, type: 'product', referencedId: x.id, stackable: 1, removable: 1, quantity: x.qty })) b.append('lineItems[' + x.id + '][' + k + ']', String(v));
  const r = await fetch('/checkout/line-item/add', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: b }), d = new DOMParser().parseFromString(await r.text(), 'text/html');
  return { ok: r.ok, st: r.status, msg: [...d.querySelectorAll('main .alert-danger,main .alert-warning,.flashbags .alert-danger,.flashbags .alert-warning')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((t, i, a) => t && a.indexOf(t) === i).join(' · ').slice(0, 300) };
}
async function pgCheck(shop, items) {
  const tab = await cgTab(shop, false), b = await cgRun(tab, pgBack), rows = []; if (b.login) return cgLogin(tab, shop); const back = b.back || {}, odd = !!(b.err || b.odd);
  for (let i = 0; i < items.length; i += 5) { const r = await cgRun(tab, pgLook, [items.slice(i, i + 5), back, odd]); if (r.login) return cgLogin(tab, shop); if (r.err) throw new Error(r.err); rows.push(...r.rows); }
  return { rows };
}
async function pgCart(shop, items, add) { // add = Tommy hat bestätigt, dass zum vorhandenen Inhalt dazugelegt wird
  const tab = await cgTab(shop, true), say = (t, bad, done) => asmSay(tab, [t, !!bad, !!done]); let sent = false;
  try { if (new Set(items.map((x) => x.id)).size !== items.length) throw new Error('Ein Artikel ist doppelt in der Liste.'); if (items.length > 150) throw new Error('Mehr als 150 Artikel auf einmal gehen bei Pegasus nicht.'); /* 6 Felder je Artikel, der Server nimmt meist höchstens 1000 */
    const s0 = await cgRun(tab, pgState); if (s0.login) return cgLogin(tab, shop); if (s0.err) throw new Error(s0.err);
    if (s0.n && !add) { await say('Im Warenkorb liegt schon etwas. Bitte in der App entscheiden, ob dazugelegt wird.', false, true); return { full: s0.n }; }
    if (s0.odd) throw new Error('Im Warenkorb von Pegasus liegen Zeilen, die die App nicht lesen kann. Bitte dort zuerst bestellen oder den Warenkorb leeren. Es wurde nichts hineingelegt.');
    const have = s0.items, wrong = items.find((x) => x.qty > (have[x.id] || 0) && (x.qty < x.min || (x.qty - x.min) % x.step)), todo = items.map((x) => ({ ...x, qty: x.qty - (have[x.id] || 0) })).filter((x) => x.qty > 0); // was schon drin liegt, nur auffüllen
    if (wrong) throw Object.assign(new Error('Die Menge ' + wrong.qty + ' passt nicht zur Mindestmenge ' + wrong.min + ' (Schritt ' + wrong.step + ').'), { k: wrong.k });
    if (todo.length) await say('⏳ Warenkorb wird gefüllt, bitte warten und nichts anklicken …');
    sent = !!todo.length; const r = todo.length ? await cgRun(tab, pgAdd, [todo]) : { ok: true, msg: '' }, s = await cgRun(tab, pgState); if (s.err || s.login) throw new Error('Die Artikel wurden an Pegasus geschickt, der Warenkorb konnte aber nicht nachgeprüft werden.');
    if (!r.ok && !todo.some((x) => (s.items[x.id] || 0) > (have[x.id] || 0))) { sent = false; throw new Error('Pegasus hat die Artikel nicht angenommen (HTTP ' + r.st + '). Es wurde nichts hineingelegt.'); }
    const now = s.items, more = items.find((x) => (now[x.id] || 0) > Math.max(x.qty, have[x.id] || 0)); if (more) throw Object.assign(new Error('Im Warenkorb liegen ' + now[more.id] + ' statt ' + more.qty + ' Stück. Bitte dort prüfen.'), { k: more.k });
    const ok = items.filter((x) => (now[x.id] || 0) >= x.qty).length, mine = new Set(items.map((x) => x.id)), other = s.other + Object.keys(now).filter((k) => !mine.has(k)).length;
    try { await chrome.tabs.update(tab, { url: CG_ROOT[shop] + 'checkout/cart' }); await wait(300); for (let i = 0; i < 40; i++) { const q = await chrome.tabs.get(tab).catch(() => null); if (!q || q.status === 'complete') break; await wait(500); } } catch (e) {} // Tab zu: das Ergebnis stimmt trotzdem
    await say(ok + ' von ' + items.length + ' Artikeln liegen im Warenkorb. Bitte prüfen und selbst bestellen.' + (ok < items.length ? ' Was fehlt, steht in der App.' : ''), false, true);
    return { rows: items.map((x) => ({ k: x.k, want: x.qty, got: now[x.id] || 0, msg: (now[x.id] || 0) < x.qty && r.msg ? 'Pegasus meldet: ' + r.msg : '' })), other };
  } catch (e) { const m = String(e && e.message || e); await say('✗ ' + m, true); return { error: m + ' (b2b.pegasus.de)', odd: sent, k: (e && e.k) || 0, added: sent ? 1 : 0 }; }
}
async function cgCheck(shop, items) {
  const tab = await cgTab(shop, false), rows = []; for (let i = 0; i < items.length; i += 5) { const r = await cgRun(tab, cgLook, [items.slice(i, i + 5)]); if (r.login) return cgLogin(tab, shop); if (r.err) throw new Error(r.err); rows.push(...r.rows); }
  return { rows };
}
async function cgCart(shop, items) {
  const tab = await cgTab(shop, true), say = (t, bad, done) => asmSay(tab, [t, !!bad, !!done]), name = 'cubegolem.' + shop; let added = 0;
  try { await say('⏳ Warenkorb wird gefüllt, bitte warten und nichts anklicken …');
    const s0 = await cgRun(tab, cgState); if (s0.login) return cgLogin(tab, shop); if (s0.err) throw new Error(s0.err);
    const have = s0.items, msg = {}; let now = have, proof = false, proofTop = false;
    for (const x of items) { const rest = x.qty - (have[x.id] || 0); if (rest <= 0) continue;
      if (rest < x.min || (rest - x.min) % x.step) { msg[x.k] = (have[x.id] ? have[x.id] + ' liegen schon im Warenkorb, der Rest' : 'Die Menge') + ' passt nicht zur Mindestmenge ' + x.min + ' (Schritt ' + x.step + ')'; continue; }
      await say('⏳ ' + (added + 1) + '. Artikel wird in den Warenkorb gelegt, bitte warten …'); const r = await cgRun(tab, cgAdd, [x.id, rest, s0.tok]); if (r.err) throw new Error(r.err); if (r.msg) msg[x.k] = r.msg; if (r.ok) added++;
      // Nach dem ersten Artikel (und dem ersten, von dem schon etwas drin lag) nachsehen, ob er wirklich so im Warenkorb steht. Wenn nicht: sofort aufhören, statt alles blind hineinzulegen
      const had = have[x.id] || 0; if (r.ok && (!proof || (had && !proofTop))) { const s = await cgRun(tab, cgState); if (s.err || s.login) throw Object.assign(new Error('Der erste Artikel wurde hineingelegt, der Warenkorb sieht aber anders aus als erwartet. Es wurde angehalten.'), { odd: true }); const got = s.items[x.id] || 0; if (got >= x.qty) { proof = true; if (had) proofTop = true; } else if (!had && got > 0) { proof = true; msg[x.k] = msg[x.k] || 'der Shop nimmt nur ' + got + ' Stück an'; } else if (!msg[x.k]) throw Object.assign(new Error('Ein Artikel liegt mit ' + got + ' statt ' + x.qty + ' Stück im Warenkorb. Es wurde angehalten.'), { odd: true, k: x.k }); }
      await wait(250); }
    if (added) { const s = await cgRun(tab, cgState); if (s.err || s.login) throw Object.assign(new Error('Der Warenkorb konnte am Ende nicht nachgeprüft werden.'), { odd: true }); now = s.items; const own = new Set(items.map((x) => x.id));
      if (!items.some((x) => (now[x.id] || 0) > (have[x.id] || 0)) && Object.keys(now).some((k) => !own.has(k) && now[k] > (have[k] || 0))) throw Object.assign(new Error('Die Artikel liegen unter anderen Nummern im Warenkorb als erwartet. Bitte dort von Hand prüfen.'), { odd: true }); }
    await chrome.tabs.update(tab, { url: CG_ROOT[shop] + 'cart' }); await wait(300); for (let i = 0; i < 20; i++) { const q = await chrome.tabs.get(tab).catch(() => null); if (!q || q.status === 'complete') break; await wait(500); }
    const ok = items.filter((x) => (now[x.id] || 0) >= x.qty).length, mine = new Set(items.map((x) => x.id)); await say(ok + ' von ' + items.length + ' Artikeln liegen im Warenkorb. Bitte prüfen und selbst bestellen.' + (ok < items.length ? ' Was fehlt, steht in der App.' : ''), false, true);
    return { rows: items.map((x) => ({ k: x.k, want: x.qty, got: now[x.id] || 0, msg: msg[x.k] || '' })), other: Object.keys(now).filter((k) => !mine.has(k)).length };
  } catch (e) { const m = String(e && e.message || e); await say('✗ ' + m, true); return { error: m + ' (' + name + ')', odd: !!(e && e.odd), k: (e && e.k) || 0, added }; }
}
async function asmFind(q, base) {
  const root = typeof base === 'string' && /^http:\/\/127\.0\.0\.1:8792\/asm\/$/.test(base) ? base : 'https://retail.asmodee.de/';
  const u = root + 'catalogsearch/result/?q=' + encodeURIComponent(q);
  const tab = await chrome.tabs.create({ url: u, active: false });
  try { for (let i = 0; i < 15; i++) { await wait(1000); let res;
      try { [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { const T = (e) => (e && e.innerText || '').replace(/\s+/g, ' ').trim();
          const login = /customer\/account\/login/i.test(location.pathname) || [...document.querySelectorAll('input[type=password]')].some((e) => e.offsetWidth);
          const t = T(document.body); if ((/\bSKU\b/i.test(t) || document.querySelector('.product-info-main')) && (/in den warenkorb/i.test(t) || document.querySelector('#product-addtocart-button')) && !/suchergebnisse/i.test(T(document.querySelector('h1')))) return { direct: location.href.split(/[?#]/)[0], title: T(document.querySelector('h1')), done: document.readyState === 'complete' };
          const out = [], seen = new Set();
          for (const it of document.querySelectorAll('.product-item,li.item.product,[class*="product-item" i]')) { const a = it.querySelector('a.product-item-link') || [...it.querySelectorAll('a[href]')].find((x) => /\.html(\?|$)/.test(x.getAttribute('href') || ''));
            if (!a) continue; const url = a.href.split(/[?#]/)[0]; if (seen.has(url)) continue; seen.add(url); out.push({ url, title: T(a).slice(0, 200), info: T(it).slice(0, 500) }); }
          return { hits: out.slice(0, 20), login, none: /keine (ergebnisse|treffer|produkte)|ihre suche (lieferte|ergab) keine|no results/i.test(t), done: document.readyState === 'complete' }; } }); } catch (e) { continue; }
      const o = res && res.result; if (!o) continue; if (o.login) return { hits: [], login: true }; if (o.direct && o.done) return { hits: [{ url: o.direct, title: o.title, info: '' }], direct: true, via: u };
      if (o.hits && o.hits.length && o.done) return { hits: o.hits, via: u }; if (o.done && (o.none || i >= 8)) return { hits: [], via: u, none: !!o.none }; }
  } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
  return { hits: [], via: u, err: 'Zeitüberschreitung' }; }
// 1.19: GW-Trade-Portal. Ein Tab wird für mehrere Suchen wiederverwendet und nach 90 s ohne Anfrage geschlossen.
// 1.68 (29.12.): GW sperrt die Suche nach rund 40 Anfragen in wenigen Minuten (HTTP 429) → höchstens alle 10 s suchen, Sperre erkennen und der App melden.
let gwQ = Promise.resolve(), gwTab = null, gwTimer = null, gwLast = 0; const GW_GAP = 10000;
// Sprache aus dem Titel: 2 = passt, 1 = ohne Angabe, 0 = andere Sprache
function gwLangRank(title, lang) { if (!lang) return 1; const t = ' ' + String(title || '').toUpperCase().replace(/[^A-Z]+/g, ' ') + ' ', has = (l) => l.some((x) => t.includes(' ' + x + ' '));
  const de = has(['GER', 'DEU', 'GERMAN', 'DEUTSCH']), en = has(['ENG', 'ENGLISH', 'USA']); if (lang === 'DE' ? de : en) return 2; return de || en || has(['FRE', 'FRA', 'FRENCH', 'ITA', 'ITL', 'ITALIAN', 'SPA', 'SPANISH', 'JPN', 'JAPANESE', 'CHN', 'CHI', 'CHINESE', 'POL', 'RUS']) ? 0 : 1; }
function gwPage(ss, go) { // läuft in der GW-Seite
  const T = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  if (/\/(login|account\/login|signin)/i.test(location.pathname) || [...document.querySelectorAll('input[type=password]')].some(vis)) return { login: true };
  const S = window.__gw = window.__gw || {};
  // 1.20: bei jedem Aufruf prüfen, ob der Reiter „Bilder und Logos“ aktiv ist (Filter „Alles | Bilder | Logos“ sichtbar); sonst anklicken (Tommy, 30.11.: es wurde unter „Grundbedarf“ gesucht)
  const imgTab = [...document.querySelectorAll('a,button,li,span,div,label')].filter(vis).some((e) => /^logos$/i.test(T(e)) && e.children.length <= 2);
  if (!imgTab) { if ((S.tabTries || 0) >= 4) return { step: 'notab', url: location.href };
    const L = [...document.querySelectorAll('a,button,li,div,span,p,h2,h3')].filter(vis).filter((e) => /^(bilder und logos|images (and|&) logos)$/i.test(T(e)));
    const el = L.sort((a, b) => a.children.length - b.children.length)[0];
    if (el) { const c = el.closest('a,button,[role=tab],li') || el; S.tabTries = (S.tabTries || 0) + 1; c.click(); if (c !== el) try { el.click(); } catch (e) {} S.t = 0; return { step: 'tab' }; } }
  const inp = [...document.querySelectorAll('input[type=text],input[type=search],input:not([type])')].filter((e) => vis(e) && !e.closest('header,nav,footer'))[0];
  if (go) { if (!inp) return { step: 'noinput' }; try { performance.clearResourceTimings(); } catch (e) {} S.p = performance.now();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, ss); for (const ev of ['input', 'change', 'keyup']) inp.dispatchEvent(new Event(ev, { bubbles: true }));
    const btn = [...document.querySelectorAll('button,input[type=submit],a')].filter(vis).find((e) => /^(absenden|submit|suchen|search)$/i.test(T(e) || e.value || ''));
    if (btn) btn.click(); else inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    S.t = Date.now(); return { step: 'search' }; }
  const esc = ss.replace(/[-]/g, '\\-'), re = new RegExp('(^|[^0-9A-Z])' + esc + '($|[^0-9])', 'i');
  const D = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM)?)?/i, cards = [], seen = new Set();
  for (const dl of document.querySelectorAll('a,button,[role=button],span,div,p')) { if (!dl.matches('a,button,[role=button]') && dl.querySelectorAll('*').length > 6) continue; const lt = T(dl); if (lt.length > 40) continue; const m = lt.match(/download\s*(jpe?g|png)/i); if (!m || !vis(dl)) continue; if (dl.parentElement && /^download\s*(jpe?g|png)$/i.test(T(dl.parentElement)) && dl.parentElement.matches('a,button,[role=button]')) continue;
    let box = dl.closest('[class*="media-tile" i]:not(a)'); if (!box || !D.test(T(box))) { box = dl.parentElement; for (let i = 0; i < 6 && box && !D.test(T(box)); i++) box = box.parentElement; } if (!box) continue;
    const tx = T(box), dm = tx.match(D), title = tx.replace(D, '').replace(/download\s*(jpe?g|png)/ig, '').trim();
    const href = dl.href || (dl.closest('a[href]') || {}).href || dl.getAttribute('data-href') || dl.getAttribute('data-url') || dl.getAttribute('data-src') || (dl.closest('a') || {}).href || '';
    const im0 = box.querySelector('img') || {}; const img = ((im0.srcset || '').split(',').pop().trim().split(' ')[0]) || im0.currentSrc || im0.src || ''; const key = href || img || title; if (seen.has(key)) continue; seen.add(key);
    const us = dm && +dm[2] > 12, t = dm ? Date.UTC(+dm[3], +dm[us ? 1 : 2] - 1, +dm[us ? 2 : 1], /* deutsche Seite: TT/MM/JJJJ */ ((+dm[4] || 0) % 12) + (/pm/i.test(dm[6] || '') ? 12 : 0), +dm[5] || 0) : 0;
    cards.push({ title: title.slice(0, 200), date: dm ? dm[0] : '', t, kind: m[1].toLowerCase().replace('jpeg', 'jpg'), href, img, hit: re.test(title) }); }
  const none = /keine ergebnisse|no results|nothing found|0 ergebnisse/i.test(T(document.body || document.documentElement));
  const dbg = { url: location.href, val: inp ? inp.value : '', nDl: cards.length, tab: imgTab, sample: cards.slice(0, 3).map((c) => c.title.slice(0, 60)), text: T(document.querySelector('main') || document.body).slice(0, 300) };
  // Antwort der Portal-Suche selbst (Status aus der Zeitmessung des Browsers): 429 = gesperrt, 200 = echt gesucht
  let st = 0; try { for (const e of performance.getEntriesByType('resource')) if (e.startTime >= (S.p || 0) && /\/wp-json\/gw\/v\d+\/media/.test(e.name)) st = e.responseStatus || st; } catch (e) {}
  if (!st && Date.now() - (S.t || 0) > 2500 && /rate limited|too many requests/i.test(T(document.body || document.documentElement).slice(0, 20000))) st = 429;
  return { cards, none, st, age: Date.now() - (S.t || 0), inp: !!inp, dbg }; }
async function gwImg(ss, base, nameOnly, lang) { // 1.30: nameOnly = nur Titel/Dateiname der Treffer (englischer Name, Tommy 30.11.)
  const root = typeof base === 'string' && /^http:\/\/127\.0\.0\.1:8792\/gw\/$/.test(base) ? base : 'https://trade.games-workshop.com/de/resources/';
  clearTimeout(gwTimer); let fresh = false;
  if (gwTab) { try { const t = await chrome.tabs.get(gwTab); if (!t.url || !t.url.startsWith(root.replace(/de\/resources\/$/, ''))) gwTab = null; } catch (e) { gwTab = null; } }
  if (!gwTab) { gwTab = (await chrome.tabs.create({ url: root, active: false })).id; fresh = true; }
  const run = async (go) => { const [res] = await chrome.scripting.executeScript({ target: { tabId: gwTab }, func: gwPage, args: [ss, go] }); return res && res.result; };
  try {
    let searched = false, last = null;
    for (let i = 0; i < 30; i++) { await wait(fresh && i < 2 ? 1500 : 800); let o; try { o = await run(false); } catch (e) { continue; }
      if (!o) continue; if (o.login) return { login: true }; if (o.step === 'tab') { await wait(1500); searched = false; continue; } if (o.step === 'notab') return { error: 'Reiter „Bilder und Logos“ nicht gefunden', dbg: o };
      if (!searched) { if (!o.inp) continue; const gap = gwLast + GW_GAP - Date.now(); if (gap > 0) await wait(gap); gwLast = Date.now(); const g = await run(true); if (g && g.step === 'search') searched = true; continue; }
      last = o; if (o.st === 429) { chrome.tabs.remove(gwTab).catch(() => {}); gwTab = null; return { limited: true }; } const hits = o.cards.filter((c) => c.hit);
      if (hits.length && o.age > 1500) { const R = (c) => gwLangRank(c.title + ' ' + String(c.href || c.img).split('?')[0].split('/').pop(), lang), top = Math.max(...hits.map(R)); for (let k = hits.length; k--;) if (R(hits[k]) !== top) hits.splice(k, 1); const other = top === 0; hits.sort((a, b) => (b.t - a.t) || ((a.kind === 'jpg' ? 0 : 1) - (b.kind === 'jpg' ? 0 : 1)));
        const c = hits.find((x) => x.t === hits[0].t && x.kind === 'jpg') || hits[0]; const url = c.href || c.img; if (nameOnly) return { other, title: c.title, href: c.href || '', img: c.img || '', date: c.date, titles: hits.slice(0, 6).map((x) => x.title), files: hits.slice(0, 6).map((x) => String(x.href || x.img || '').split('?')[0].split('/').pop()) }; if (!url) return { error: 'Kein Download-Link gefunden', card: c };
        const im = await gwFetch(url); return { ...im, other, title: c.title, date: c.date, kind: c.kind, n: hits.length }; }
      if (o.age > 9000 && (o.none || !hits.length)) return { none: true, sure: o.st === 200, cards: o.cards.length, dbg: o.dbg }; }
    return { error: 'Zeitüberschreitung', cards: last ? last.cards.length : 0, dbg: last && last.dbg };
  } finally { gwTimer = setTimeout(() => { if (gwTab) chrome.tabs.remove(gwTab).catch(() => {}); gwTab = null; }, 90000); }
}
async function gwFetch(url) { let b = null, err = '';
  try { const r = await fetch(url, { credentials: 'include', redirect: 'follow' }); const x = await r.blob(); if (r.ok && /^image\//.test(x.type)) b = x; else err = 'kein Bild (' + r.status + ' ' + x.type + ')'; } catch (e) { err = String(e.message || e); }
  if (!b) { try { const [res] = await chrome.scripting.executeScript({ target: { tabId: gwTab }, func: async (u) => { const r = await fetch(u, { credentials: 'include' }); const x = await r.blob(); if (!r.ok || !/^image\//.test(x.type)) return { err: r.status + ' ' + x.type };
        const buf = new Uint8Array(await x.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768)); return { b64: btoa(s), type: x.type }; }, args: [url] });
      const o = res && res.result; if (o && o.b64) b = new Blob([Uint8Array.from(atob(o.b64), (c) => c.charCodeAt(0))], { type: o.type }); else err += ' / Seite: ' + (o && o.err || '?'); } catch (e) { err += ' / Seite: ' + String(e.message || e); } }
  if (!b) { let h = ''; try { h = new URL(url).host; } catch (e) {} return { error: 'Bild nicht ladbar von ' + h + ': ' + err }; }
  // große Bilder verkleinern (max. 1600 px, JPEG)
  if (b.size > 1.5e6 || !/^image\/(jpeg|png)$/.test(b.type)) { try { const bmp = await createImageBitmap(b); const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); const cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height); b = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.9 }); } catch (e) { if (b.size > 7e6) return { error: 'Bild zu groß' }; } }
  const buf = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768)); return { b64: btoa(s), type: b.type }; }

async function scrape(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    const t0 = Date.now(); let prev = -1, ready = false;
    while (Date.now() - t0 < 30000) {
      await wait(1000);
      try { const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: probe }); const p = res && res.result;
        if (p && (p.ready || (p.n > 800 && p.n === prev))) { ready = true; break; } prev = p ? p.n : -1; } catch (e) { /* Seite lädt noch */ }
    }
    await wait(700);
    // 1.13: Blackfire – Reiter „Specifications“ und „View volume discount“ öffnen, damit EAN und Staffelpreise im Text stehen
    let bfDesc = '';
    if (/blackfire\.eu/i.test(url)) { try { const [d0] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: bfDescRead }); bfDesc = (d0 && d0.result) || ''; await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: bfPrep }); await wait(1200); } catch (e) {} }
    let asm = null; if (/asmodee\.de|127\.0\.0\.1:8792\/asm\//i.test(url)) { try { const [a0] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: asmRead }); asm = a0 && a0.result || null; } catch (e) {} }
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extract });
    if (bfDesc && res && res.result) res.result.bfDesc = bfDesc;
    if (asm && res && res.result) res.result.asm = asm;
    // 1.53: Pegasus (b2b.pegasus.de, Shopware): Tabelle Artikelnummer/EAN/Sprache (Flagge), Preisblock, Reiter „Beschreibung“/„Produktsicherheit“, Galerie
    if (/pegasus\.de|127\.0\.0\.1:8792\/pg\//i.test(url) && res && res.result) { try { const [g0] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pgRead }); if (g0 && g0.result) res.result.pg = g0.result; } catch (e) {} }
    return { ...(res && res.result || {}), timeout: !ready };
  } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
}
// 1.53: Pegasus-Produktseite lesen (läuft in der Seite). Versteckte Reiter (Produktsicherheit) über textContent mit Zeilenumbrüchen.
function pgRead() { const T = (e) => (e && (e.innerText || e.textContent) || '').replace(/[ \t\u00a0]+/g, ' ').trim();
  const txt = (el) => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('script,style,button,svg,.offcanvas-header').forEach((x) => x.remove()); c.querySelectorAll('br').forEach((b) => b.replaceWith('\n')); c.querySelectorAll('p,div,li,tr,h1,h2,h3,h4,h5,ul,ol,b,strong').forEach((b) => { if (/^(B|STRONG)$/.test(b.tagName) && !/^\s*(hersteller|importeur|eu-?\s?importeur|verantwortliche person|inverkehrbringer|wichtige hinweise)\s*:?\s*$/i.test(b.textContent || '')) return; b.before('\n'); b.after('\n'); });
    return (c.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(); };
  const pane = (k) => document.querySelector('[id^="' + k + '-tab-"][id$="-pane"]'); const inner = (el) => el && (el.querySelector('.product-detail-description') || el);
  const rows = {}; for (const tr of document.querySelectorAll('tr')) { const c = tr.querySelectorAll('td,th'); if (c.length < 2) continue; const k = T(c[0]).replace(/:$/, '').toLowerCase(); if (!k || k.length > 40 || k in rows) continue;
    const fl = [...c[1].querySelectorAll('img')].map((i) => ((i.getAttribute('alt') || '').trim() || ((i.getAttribute('src') || '').match(/flags\/([a-z]{2})\./i) || [])[1] || '').toLowerCase()).filter(Boolean); rows[k] = fl.length ? fl.join('/') : T(c[1]).slice(0, 200); }
  const by = new Map(); for (const im of document.querySelectorAll('.gallery-slider-item img, .gallery-slider-image, .product-detail-media img')) {
    const ss = (im.getAttribute('srcset') || im.getAttribute('data-srcset') || '').split(',').map((x) => x.trim().split(/\s+/)).filter((x) => x[0]).map((x) => ({ u: x[0], w: parseInt(x[1], 10) || 0 }));
    const src = im.currentSrc || im.getAttribute('src') || ''; if (src) ss.push({ u: src, w: im.naturalWidth || 1 }); for (const x of ss) { let u; try { u = new URL(x.u, location.href).href; } catch (e) { continue; } if (!/^https:/.test(u) && !/^http:\/\/127\.0\.0\.1:8792\//.test(u)) continue;
      const key = u.split('?')[0].replace(/_\d{2,4}x\d{2,4}(?=\.[a-z]{3,4}$)/i, '').split('/').pop().toLowerCase(), cur = by.get(key); if (!cur || x.w > cur.w) by.set(key, { u, w: x.w, n: (key.match(/_(\d{1,2})(?:_web)?\.[a-z]{3,4}$/) || [])[1] }); } }
  // Hauptbild (<EAN>.png ohne _01/_02) zuerst, dann nach Nummer (der Slider beginnt teils mit einer Kopie des letzten Bildes)
  const galL = [...by.values()].sort((a, b) => (a.n == null ? -1 : +a.n) - (b.n == null ? -1 : +b.n));
  const buy = document.querySelector('.product-detail-buy') || document.querySelector('.product-detail-price-container');
  return { rows, gal: galL.map((x) => x.u).slice(0, 12), buy: buy ? txt(buy).slice(0, 2000) : '', desc: txt(inner(pane('description'))).slice(0, 6000), gpsr: txt(inner(pane('gprs') || pane('gpsr'))).slice(0, 2000) }; }
async function scrapeTabs(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    const t0 = Date.now(); let prev = -1;
    while (Date.now() - t0 < 30000) { await wait(1000); try { const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: probe }); const p = res && res.result; if (p && (p.ready || (p.n > 800 && p.n === prev))) break; prev = p ? p.n : -1; } catch (e) {} }
    await wait(1500);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: clickTabs });
    return res && res.result || { items: [] };
  } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} }
}
// läuft in der WPN-Seite: Karussell-Kacheln (Bild + kurzer Text) finden, jede anklicken, Text danach merken
async function clickTabs() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const T = (el) => (el && el.innerText || '').replace(/\s+/g, ' ').trim();
  const tiles = (max = 45) => { const seen = new Set(), out = [];
    const click = (el) => el.matches('button,[role=tab],[role=button],[role=option],a,li,[tabindex]') || getComputedStyle(el).cursor === 'pointer';
    for (const el of document.querySelectorAll('button,[role=tab],[role=button],[role=option],a,li,[tabindex],div,article,figure')) {
      if (el.closest('header,nav,footer')) continue; if (!el.querySelector('img,picture')) continue; const t = T(el); if (t.length < 2 || t.length > max) continue; if (!click(el)) continue;
      if ([...el.querySelectorAll('*')].some((c) => c !== el && c.querySelector('img,picture') && T(c) === t && click(c))) continue;
      if (seen.has(t)) continue; seen.add(t); out.push(el); }
    return out; };
  const snap = () => ({ heads: [...document.querySelectorAll('h1,h2,h3')].map(T).filter(Boolean).slice(0, 8), text: (document.body.innerText || '').slice(0, 30000) });
  let first = tiles(), items = [], done = new Set();
  if (!first.length) return await clickByText(sleep, T);
  for (const el of first) { const label = T(el); if (done.has(label)) continue; done.add(label);
    try { el.click(); } catch (e) { continue; } await sleep(1600); items.push({ label, ...snap() });
    // Unter-Reiter (z. B. 4 Commander-Decks)
    const ext = (x) => { const a = x.closest('a[href]') || x.querySelector('a[href]'); return a && !/^#|^javascript:/i.test(a.getAttribute('href') || '') && a.href.split('#')[0] !== location.href.split('#')[0]; };
    const sub = /^\d+\s/.test(label) ? tiles(110).filter((x) => !first.some((f) => T(f) === T(x) || f.contains(x) || x.contains(f)) && !/download|log ?in/i.test(T(x)) && !ext(x) && !done.has(label + ' / ' + T(x))).slice(0, +label.match(/^\d+/)[0]) : [];
    if (!sub.length && /^\d+\s/.test(label)) { const D = (await subDecks(sleep, T, first, items[items.length - 1])).slice(0, +label.match(/^\d+/)[0] + 1); for (const it of D) items.push({ ...it, label: label + ' / ' + it.sub }); continue; }
    for (const s2 of sub.slice(0, 12)) { const l2 = label + ' / ' + T(s2); done.add(l2); try { s2.click(); } catch (e) { continue; } await sleep(1600); items.push({ label: l2, sub: T(s2).split(/[–—]/).pop().trim(), ...snap() }); } }
  return { url: location.href, h1: T(document.querySelector('h1')), items, tiles: first.map(T) };
}
// 1.7: Unter-Reiter (z. B. 4 Commander-Decks): kleine Bild-Kacheln ohne Text oder kurze neue Textzeilen; jede anklicken, wenn sich die Überschrift ändert, merken
async function subDecks(sleep, T, first, cur) {
  const heads = () => [...document.querySelectorAll('h1,h2,h3')].map(T).filter(Boolean).slice(0, 8);
  const snap = () => ({ heads: heads(), text: (document.body.innerText || '').slice(0, 30000) });
  const firstEls = new Set(first); const inFirst = (el) => first.some((f) => f === el || f.contains(el) || el.contains(f));
  const clickable = (el) => el.matches('button,a,[role=tab],[role=button],[role=option],[tabindex],li') || getComputedStyle(el).cursor === 'pointer';
  const cands = [];
  for (const el of document.querySelectorAll('button,a,[role=tab],[role=button],[role=option],[tabindex],li,div,figure,img')) {
    if (el.closest('header,nav,footer') || inFirst(el)) continue; if (!clickable(el)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 30 || r.height < 30 || r.width > 600) continue;
    const t = T(el); if (t.length > 110 || /download|log ?in|more about|sign|support/i.test(t)) continue;
    const a = el.closest('a[href]'); if (a && !/^#|^javascript:/i.test(a.getAttribute('href') || '') && a.href.split('#')[0] !== location.href.split('#')[0]) continue; if (cands.some((c) => c.contains(el))) continue;
    for (let i = cands.length - 1; i >= 0; i--) if (el.contains(cands[i])) cands.splice(i, 1);
    cands.push(el); }
  const dbg = cands.slice(0, 20).map((el) => (el.tagName + ':' + (T(el) || (el.querySelector('img') || el).getAttribute('alt') || '')).slice(0, 50));
  if (cur) cur.dbg = dbg;
  const out = [], seenH = new Set([(cur && cur.heads || []).join('|')]);
  for (const el of cands.slice(0, 16)) { try { el.click(); } catch (e) { continue; } await sleep(1400); const S = snap(); const key = S.heads.join('|');
    if (seenH.has(key)) continue; seenH.add(key); const h = S.heads.find((x) => /[–—-]/.test(x)) || S.heads[2] || '';
    out.push({ sub: (h.split(/[–—]/).pop() || T(el) || 'Deck ' + (out.length + 1)).trim(), ...S }); }
  return out;
}
// 1.6: Reiter ohne Bild/Knopf: Reiter-Namen aus dem Seitentext (zwischen Set-Name und „Set + Produkt“-Überschrift), Element mit genau diesem Text anklicken
async function clickByText(sleep, T) {
  const lines = () => (document.body.innerText || '').split(/\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const block = (L) => { for (let i = 0; i < L.length; i++) { const a = L[i]; if (a.length < 6 || a.length > 80) continue;
      for (let j = i + 2; j < Math.min(L.length, i + 40); j++) if (L[j].startsWith(a + ' ') && L[j].length < a.length + 60) {
        const raw = L.slice(i + 1, j), labs = [];
        for (let k = 0; k < raw.length; k++) { if (/^\d{1,2}$/.test(raw[k]) && raw[k + 1]) { labs.push(raw[k] + ' ' + raw[k + 1]); k++; } else labs.push(raw[k]); }
        if (labs.length >= 2 && labs.every((x) => x.length <= 45)) return { set: a, labs, head: j }; } }
    return null; };
  const find = (label) => { const want = label.replace(/\s+/g, ' '); let best = null;
    for (const el of document.body.querySelectorAll('*')) { if (el.closest('header,nav,footer,script,style')) continue; if (T(el) !== want) continue; if (!best || best.contains(el)) best = el; }
    if (!best) return null; let c = best;
    for (let u = 0, x = best; x && u < 6; u++, x = x.parentElement) { if (x.matches('button,a,[role=tab],[role=button],[role=option],[tabindex],li') || getComputedStyle(x).cursor === 'pointer') { c = x; break; } }
    return c; };
  const press = (el) => { el.scrollIntoView({ block: 'center' }); for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); el.click(); };
  const snap = (B) => { const L = lines(), b = block(L); const heads = L.filter((x) => B && x.startsWith(B.set + ' ') && x.length < B.set.length + 60).slice(0, 4);
    return { heads, text: L.join('\n').slice(0, 30000), b }; };
  const B = block(lines()); const items = [], tried = [];
  if (!B) return { url: location.href, h1: '', items, tiles: [], err: 'keine Reiter im Text' };
  for (const label of B.labs) { const el = find(label); tried.push(label + (el ? '' : ' (nicht gefunden)')); if (!el) continue;
    try { press(el); } catch (e) { continue; } await sleep(1800); const S = snap(B); items.push({ label, heads: S.heads, text: S.text });
    // Unter-Reiter: neue kurze Zeilen direkt unter der Reiter-Liste (z. B. die 4 Commander-Decks)
    const L = lines(); const si = L.indexOf(B.set); const hi = L.findIndex((x, k) => k > si && x.startsWith(B.set + ' ')); const parts = new Set(B.labs.flatMap((x) => [x, x.replace(/^\d+ /, '')]));
    const subs = si >= 0 && hi > si ? L.slice(si + 1, hi).filter((x) => x.length >= 2 && x.length <= 45 && !parts.has(x) && !/^\d+$/.test(x)) : [];
    for (const s2 of subs.slice(0, 12)) { const e2 = find(s2); if (!e2) continue; try { press(e2); } catch (e) { continue; } await sleep(1800); const S2 = snap(B); items.push({ label: label + ' / ' + s2, sub: s2, heads: S2.heads, text: S2.text }); } }
  return { url: location.href, h1: B.set, items, tiles: tried, mode: 'text' };
}
// läuft in der Blackfire-Seite: Reiter/Knöpfe anklicken, die nur die Seite selbst umschalten (keine Links auf andere Seiten)
function bfPrep() { const T = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); const done = [];
  for (const el of document.querySelectorAll('a,button,li,span,div,h2,h3,h4,label')) { const t = T(el); if (!t || t.length > 40) continue;
    if (!/^[›»>\s]*(specifications|spezifikationen|technische daten|view volume discount|volume discount|staffelpreise?)\s*$/i.test(t)) continue;
    const a = el.closest('a'); const h = a ? (a.getAttribute('href') || '') : ''; if (a && h && !/^(#|javascript:)/i.test(h)) continue;
    if (done.some((d) => d.contains(el) || el.contains(d))) continue; try { el.click(); done.push(el); } catch (e) {} }
  return done.length; }
// 1.17: Blackfire-Langtext = Text unter den Reitern „Description | Specifications“ (vor dem Umschalten), bis zu einem Folgeabschnitt
// 1.29: zuerst „Read full description“ öffnen (Tommy, 30.11.: Langtext war nach ~300 Zeichen abgeschnitten); Text aus dem geöffneten Fenster bevorzugen
async function bfDescRead() { const T = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); let full = '';
  try { const btn = [...document.querySelectorAll('a,button,span,div,p')].find((el) => { const t = T(el); if (!t || t.length > 40 || !/^[›»>\s]*(read full description|read more|full description|ganze beschreibung( lesen)?|mehr lesen|weiterlesen)[\s›»>]*$/i.test(t)) return false; const a = el.closest('a'); const h = a ? (a.getAttribute('href') || '') : ''; return !(a && h && !/^(#|javascript:)/i.test(h)); });
    if (btn) { const sel = '[role=dialog],dialog,.modal,[class*="modal"],[class*="Modal"],[class*="drawer"],[class*="offcanvas"],[class*="popup"]'; const vis = (d) => { const cs = getComputedStyle(d); return cs.display !== 'none' && cs.visibility !== 'hidden' && (d.offsetWidth > 0 || cs.position === 'fixed'); }; const before = new Set([...document.querySelectorAll(sel)].filter(vis)); btn.click(); await new Promise((r) => setTimeout(r, 1000));
      const D = [...document.querySelectorAll(sel)].filter((d) => vis(d) && !before.has(d)).map((d) => (d.innerText || '').trim()).filter((t) => t.length > 80).sort((x, y) => x.length - y.length);
      if (D[0]) full = D[0].split('\n').filter((l) => !/^\s*(description|beschreibung|close|schließen|×|x)\s*$/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000); } } catch (e) {}
  const r = bfDescRead0(); return full.length > r.length ? full : r; }
function bfDescRead0() { const t = document.body ? document.body.innerText : ''; const m = t.match(/(?:^|\n)[ \t]*(?:description|beschreibung)[ \t]*(?:\n[ \t]*|\t+|[ \t]{2,})(?:specifications|spezifikationen|technische daten)[ \t]*\n/i);
  if (!m) return ''; let s = t.slice(m.index + m[0].length, m.index + m[0].length + 6000);
  const e = s.search(/\n\s*(related products|similar products|you may also like|customers (who )?(also )?bought|recently viewed|newsletter|ähnliche (produkte|artikel)|passende (produkte|artikel)|zuletzt angesehen|kunden kauften auch)\b/i); if (e > 0) s = s.slice(0, e);
  return s.replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000); }
// läuft in der heo-Seite
function probe() { const h = document.querySelector('h1'); const t = (h && h.innerText || '').trim(); const n = (document.body && document.body.innerText || '').length;
  return { ready: t.length > 2 && !/loading|please wait|bitte warten/i.test(t) && n > 400, n }; }
function extract() {
  const out = { url: location.href, title: document.title, h1: ((document.querySelector('h1') || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300) /* 1.16: textContent, nicht per CSS in Großbuchstaben (Blackfire) */, ld: [], meta: {}, pairs: [], img: '', text: '' };
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => { try { out.ld.push(JSON.parse(s.textContent)); } catch (e) {} });
  document.querySelectorAll('meta[property],meta[name],meta[itemprop]').forEach((m) => { const k = m.getAttribute('property') || m.getAttribute('name') || m.getAttribute('itemprop'); if (k && m.content) out.meta[k] = m.content.slice(0, 500); });
  const T = (el) => (el && el.innerText || '').replace(/\s+/g, ' ').trim();
  document.querySelectorAll('tr').forEach((tr) => { const c = [...tr.children].map(T); if (c.length === 2 && c[0] && c[1]) out.pairs.push([c[0].replace(/:$/, ''), c[1].slice(0, 300)]); });
  document.querySelectorAll('dt').forEach((dt) => { const dd = dt.nextElementSibling; if (dd && dd.tagName === 'DD') out.pairs.push([T(dt).replace(/:$/, ''), T(dd).slice(0, 300)]); });
  document.querySelectorAll('span,div,label,strong,b,th,td,p,li').forEach((el) => { if (el.children.length) return; const t = T(el); if (!t || t.length > 40) return;
    const m = t.match(/^(.{2,38}):\s*(.+)$/); if (m) { out.pairs.push([m[1], m[2].slice(0, 300)]); return; }
    if (/:$/.test(t)) { const n = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling); if (n && T(n)) out.pairs.push([t.replace(/:$/, ''), T(n).slice(0, 300)]); } });
  out.pairs = out.pairs.slice(0, 200);
  const im = [...document.images].filter((i) => i.naturalWidth >= 200 && /^https:/.test(i.currentSrc || i.src)).sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0];
  out.img = im ? (im.currentSrc || im.src) : '';
  // 1.2: alle Bildadressen (auch noch nicht geladene, lazy loading in Hintergrund-Tabs) für die App
  const abs = (u) => { try { return new URL(u, location.href).href; } catch (e) { return ''; } };
  out.imgs = [...document.querySelectorAll('img,source,[data-src],[data-zoom-image],a[href$=".jpg"],a[href$=".png"],a[href$=".webp"],a[href$=".avif"]')].flatMap((e) => [e.currentSrc, e.getAttribute('src'), e.getAttribute('data-src'), e.getAttribute('data-zoom-image'), e.getAttribute('data-lazy'), (e.getAttribute('srcset') || '').split(',').pop().trim().split(' ')[0], e.tagName === 'A' ? e.getAttribute('href') : '']
    .filter(Boolean).map((u) => ({ u: abs(u), alt: (e.getAttribute('alt') || '').slice(0, 120), w: e.naturalWidth || 0 }))).filter((x) => /^https:/.test(x.u) && !/\.svg(\?|$)|logo|icon|sprite|flag|payment/i.test(x.u)).slice(0, 40);
  // Langtext: längster Textblock in einem Beschreibungs-Bereich
  const ds = [...document.querySelectorAll('[class*="descr" i],[id*="descr" i],[class*="beschreib" i],[id*="beschreib" i],[class*="longtext" i],[class*="product-text" i]')].map((e) => (e.innerText || '').trim()).filter((t) => t.length > 60).sort((a, b) => b.length - a.length);
  out.desc = (ds[0] || '').slice(0, 4000);
  // 1.37: Bildergalerie (Tommy, 07.12.): Magento-Galerie (Asmodee), Hauptbild zuerst
  out.gal = (() => { const L = []; for (const sc of document.querySelectorAll('script[type="text/x-magento-init"]')) { const t = sc.textContent || ''; if (!/mage\/gallery\/gallery/.test(t)) continue;
    try { const walk = (o, d) => { if (!o || typeof o !== 'object' || d > 8) return; const g = o['mage/gallery/gallery']; if (g && Array.isArray(g.data)) for (const x of g.data.slice().sort((a, b) => (b.isMain ? 1 : 0) - (a.isMain ? 1 : 0))) { const u = x && (x.full || x.img); if (u && x.type !== 'video') L.push(abs(u)); } for (const k in o) if (k !== 'mage/gallery/gallery') walk(o[k], d + 1); }; walk(JSON.parse(t), 0); } catch (e) {} }
    return [...new Set(L)].filter((u) => /^https:/.test(u)).slice(0, 12); })();
  out.text = (document.body && document.body.innerText || '').slice(0, 30000);
  // 1.13: Inhalt von zugeklappten Reitern (z. B. Blackfire „Specifications“, Staffelpreise) – innerText sieht ihn nicht
  out.hidden = [...document.querySelectorAll('[class*="spec" i],[id*="spec" i],[class*="volume" i],[id*="volume" i],[class*="staffel" i],[class*="tier" i],[class*="tab-pane" i],[role="tabpanel"]')]
    .filter((e) => !e.offsetParent).map((e) => (e.innerText || e.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()).filter((t) => t.length > 5).filter((t, i, a) => a.indexOf(t) === i).join('\n').slice(0, 6000);
  // 1.5: Links der Seite (WPN: einzelne Produkte über ?product=…)
  out.links = [...document.querySelectorAll('a[href]')].map((a) => ({ u: a.href, t: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80) })).filter((x) => /^https:/.test(x.u) && /product/i.test(x.u)).slice(0, 150);
  return out;
}

// ===== 1.48: Marktpreise (Tommy, 10.12.): Asmodee nennt keine UVP → Verkaufspreise bei Siren Games und Fantasywelt nur lesend nachschauen =====
// Suche in einem Hintergrund-Tab (wie bei Asmodee), nacheinander, Treffer nur, wenn EAN oder Artikelnummer auf der Artikelseite stimmt.
// Zeigt ein Shop eine Bot-Prüfung, wird nur gewartet (wie bei einem normalen Besuch); bleibt sie stehen, gibt es nur den Link. Ergebnis 7 Tage gemerkt.
const MK_SHOPS = {
  siren: { name: 'Siren Games', search: (q) => 'https://www.sirengames.at/de/search?page=search&page_action=query&desc=on&sdesc=on&keywords=' + encodeURIComponent(q), host: /(^|\.)sirengames\.at$/, by: ['sku', 'ean'] },
  fw: { name: 'Fantasywelt', search: (q) => 'https://www.fantasywelt.de/search?sSearch=' + encodeURIComponent(q), host: /(^|\.)fantasywelt\.de$/, by: ['ean', 'sku'] }
};
const MK_DAYS = 7;
let mkQ = Promise.resolve();
// läuft in der Shop-Seite: Bot-Prüfung, Artikeldaten (JSON-LD/Microdata/Text) oder Trefferliste
function mkPage(ean, sku) {
  const T = (e) => (e && (e.innerText || e.textContent) || '').replace(/\s+/g, ' ').trim();
  const body = document.body ? document.body.innerText || '' : '';
  if (/just a moment|nur einen moment|attention required/i.test(document.title) || /sicherheitsüberprüfung wird durchgeführt|checking your browser|verify you are human/i.test(body.slice(0, 2000))) return { wall: true };
  const num = (v) => { if (v == null) return null; if (typeof v === 'number') return v; const s = String(v).replace(/[^\d,.]/g, ''); if (!s) return null; const n = +(/,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')); return isFinite(n) && n > 0 ? n : null; };
  let ld = null; const walk = (j) => { if (!j || ld) return; if (Array.isArray(j)) { j.forEach(walk); return; } if (typeof j !== 'object') return; const t = [].concat(j['@type'] || []); if (t.includes('Product')) { ld = j; return; } if (j['@graph']) walk(j['@graph']); };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent)); } catch (e) {} }
  const md = (p) => { const e = document.querySelector(`[itemprop="${p}"]`); return e ? (e.getAttribute('content') || T(e)) : ''; };
  const of = ld && [].concat(ld.offers || [])[0];
  let price = num(of && (of.price != null ? of.price : of.lowPrice)) || num(md('price'));
  const gtin = String((ld && (ld.gtin13 || ld.gtin || ld.ean || ld.gtin14 || ld.gtin12)) || md('gtin13') || md('gtin') || '').replace(/\D/g, '');
  const psku = String((ld && (ld.sku || ld.mpn)) || md('sku') || md('productID') || '').trim();
  const isProduct = !!(ld || document.querySelector('[itemprop="price"],.product--detail-upper,.product-detail,.product-detail-buy'));
  if (isProduct) {
    // reduzierter Preis: alter Preis (UVP/statt/durchgestrichen) im ersten Preisblock
    const box = document.querySelector('.product-price,.product--price,.product-detail-price-container,.price--container,.buybox--inner,.product-detail-buy') || document;
    let old = null; for (const e of box.querySelectorAll('.price-old,.price--line-through,.price--discount,.list-price,.product-detail-list-price,[class*="pseudo" i],[class*="old-price" i],[class*="strike" i],del,s')) { const v = num((T(e).match(/\d{1,5}(?:\.\d{3})*,\d{2}|\d{1,5}\.\d{2}/) || [])[0]); if (v) { old = v; break; } }
    if (!price) { const v = num((T(box).match(/\d{1,5}(?:\.\d{3})*,\d{2}/) || [])[0]); if (v) price = v; }
    const html = document.documentElement.innerHTML;
    const hasEan = !!ean && (gtin ? gtin.replace(/^0+/, '') === ean.replace(/^0+/, '') : new RegExp('(^|\\D)' + ean + '(\\D|$)').test(html));
    const hasSku = !!sku && (psku.toUpperCase() === sku.toUpperCase() || new RegExp('(Art\\.?\\s*-?\\s*Nr\\.?|Artikelnummer|SKU|Hersteller-?Nr\\.?|MPN)[^<\\n]{0,20}?\\b' + sku.replace(/[^A-Za-z0-9]/g, '') + '\\b', 'i').test(body));
    const avail = T(document.querySelector('.product-meta-info,.delivery--information,.product-delivery-information,[itemprop="availability"]')).slice(0, 60);
    return { product: true, url: location.href.split('#')[0], title: String((ld && ld.name) || T(document.querySelector('h1'))).slice(0, 200), price, old: old && price && old > price + 0.004 ? old : null, hasEan, hasSku, avail, done: document.readyState === 'complete' };
  }
  const seen = new Set(), hits = [];
  const add = (a) => { if (!a || !a.href || !/^https:/.test(a.href)) return; const u = a.href.split('#')[0]; if (seen.has(u) || /[?&](sSearch|keywords|page=search)|\/search\b|\/checkout|\/account|\/note|\/compare|\/widgets\//i.test(u)) return; seen.add(u); hits.push(u); };
  if (/sirengames/.test(location.host)) [...document.querySelectorAll('a')].filter((a) => /^\s*mehr/i.test(T(a))).forEach(add);
  else document.querySelectorAll('.product--box a.product--title,.product--box a.product--image,.product-box a.product-name,.product-box a.product-image-link,.product--info a[title]').forEach(add);
  const none = /keine (artikel|ergebnisse|produkte|treffer)|nichts gefunden|no results|leider (keine|nichts)/i.test(body);
  return { hits: hits.slice(0, 4), none, done: document.readyState === 'complete' };
}
async function mkWait(tabId, ean, sku, maxS) { let last = null;
  for (let i = 0; i < maxS; i++) { await wait(1000); let res; try { [res] = await chrome.scripting.executeScript({ target: { tabId }, func: mkPage, args: [ean || '', sku || ''] }); } catch (e) { continue; }
    const o = res && res.result; if (!o) continue; last = o; if (o.wall) continue; if (o.product && (o.done || o.price)) return o; if (!o.product && o.done && (o.hits.length || o.none || i >= 6)) return o; }
  return last || { err: 'Zeitüberschreitung' }; }
async function mkShop(key, ean, sku) { const S = MK_SHOPS[key]; const qs = S.by.map((b) => b === 'ean' ? ean : sku).filter((q) => q && String(q).length >= 4);
  if (!qs.length) return { none: true, search: '' }; const search = S.search(qs[0]);
  const tab = await chrome.tabs.create({ url: search, active: false });
  try { let wall = false;
    for (const q of qs) { if (q !== qs[0]) await chrome.tabs.update(tab.id, { url: S.search(q) }); const o = await mkWait(tab.id, ean, sku, 25);
      if (o.wall) { wall = true; break; } if (o.err) continue;
      const cands = o.product ? [o] : [];
      for (const u of (o.hits || []).slice(0, 3)) { await chrome.tabs.update(tab.id, { url: u }); const p = await mkWait(tab.id, ean, sku, 20); if (p.wall) { wall = true; break; } if (p.product) { cands.push(p); if (p.hasEan || p.hasSku) break; } }
      const hit = cands.find((p) => p.hasEan || p.hasSku);
      if (hit) return { url: hit.url, title: hit.title, price: hit.price, old: hit.old, avail: hit.avail, by: hit.hasEan ? 'EAN' : 'Art.-Nr.', search };
      if (wall) break; }
    return wall ? { wall: true, search } : { none: true, search };
  } finally { try { await chrome.tabs.remove(tab.id); } catch (e) {} } }
async function mkFind(ean, sku, force) { ean = String(ean || '').replace(/\D/g, '').slice(0, 14); sku = String(sku || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30); if (!ean && !sku) return { error: 'EAN oder Artikelnummer fehlt' };
  const k = ean + '|' + sku.toUpperCase(), o = (await chrome.storage.local.get('mk')).mk || {}; for (const x of Object.keys(o)) if (Date.now() - (o[x].t || 0) > MK_DAYS * 86400e3) delete o[x];
  if (!force && o[k] && Object.keys(MK_SHOPS).every((s) => o[k][s] && !o[k][s].err)) return { ...o[k], cached: true };
  const r = { t: Date.now() }; for (const s of Object.keys(MK_SHOPS)) { try { r[s] = await mkShop(s, ean, sku); } catch (e) { r[s] = { err: String(e && e.message || e).slice(0, 160), search: MK_SHOPS[s].search(ean || sku) }; } }
  const o2 = (await chrome.storage.local.get('mk')).mk || {}; o2[k] = r; const ks = Object.keys(o2); if (ks.length > 3000) for (const x of ks.sort((a, b) => o2[a].t - o2[b].t).slice(0, ks.length - 3000)) delete o2[x]; await chrome.storage.local.set({ mk: o2 }); return r; }
const mkRun = (ean, sku, force) => { const p = mkQ.then(() => mkFind(ean, sku, force)); mkQ = p.catch(() => {}); return p; };
// von der Asmodee-Seite (content.js): Shops direkt, heo-UVP und Burst-VK rechnet die App (Warteschlange, Modus „mkt“, Antwort über mkt_put)
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || sender.id !== chrome.runtime.id) return;
  if (msg.type === 'mkt_req') { mkRun(msg.ean, msg.sku, !!msg.force).then(reply, (e) => reply({ error: String(e && e.message || e) }));
    if (typeof msg.url === 'string' && PRODUCT_URL.test(msg.url)) (async () => { const q = (await chrome.storage.local.get('q')).q || []; if (!q.some((x) => x.url === msg.url && x.mode === 'mkt')) q.push({ url: msg.url, mode: 'mkt', ean: String(msg.ean || '').replace(/\D/g, '').slice(0, 14), sku: String(msg.sku || '').slice(0, 30), name: String(msg.name || '').slice(0, 200), t: Date.now() }); await chrome.storage.local.set({ q: q.slice(-200) });
      const tabs = await chrome.tabs.query({ url: APP_URL + '*' }); const t = tabs[0]; if (t) { try { await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: () => { if (window.vbExtKick) window.vbExtKick(); } }); } catch (e) {} } })().catch(() => {});
    return true; }
  if (msg.type === 'mkt_get' && typeof msg.url === 'string') { chrome.storage.local.get('ma').then((o) => reply(((o.ma || {})[msg.url]) || null), () => reply(null)); return true; }
});
// 1.57: Kosmos (kosmos.de, Shopify). Nur lesen: /products/<handle>.js (Name, Text, Bilder, EAN) und die Seite (Alter, Spieldauer, Personen, Level, Erscheinungstermin).
const KM_URL = /^https:\/\/(www\.)?kosmos\.de\/products\/([^\/?#\s]{2,200})\/?([?#].*)?$/i;
async function kmGet(url, ean) {
  let handle = url ? decodeURIComponent(url.match(KM_URL)[2]) : '';
  if (!handle) { const r = await fetch('https://www.kosmos.de/search/suggest.json?q=' + encodeURIComponent(ean) + '&resources[type]=product&resources[limit]=5', { credentials: 'omit' });
    if (!r.ok) throw new Error('kosmos.de-Suche: HTTP ' + r.status); const j = await r.json(); const ps = (((j || {}).resources || {}).results || {}).products || [];
    if (!ps.length) return { none: true }; handle = ps[0].handle; }
  const base = 'https://www.kosmos.de/products/' + encodeURIComponent(handle);
  const r1 = await fetch(base + '.js', { credentials: 'omit' }); if (!r1.ok) throw new Error('kosmos.de: HTTP ' + r1.status); const j = await r1.json();
  const v = (j.variants || [])[0] || {}; if (ean && String(v.barcode || '') !== ean) return { none: true, other: String(j.title || '').slice(0, 120) };
  let html = ''; try { const r2 = await fetch(base, { credentials: 'omit' }); if (r2.ok) html = await r2.text(); } catch (e) {}
  const t = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const g = (re) => { const m = t.match(re); return m ? m[1].trim().slice(0, 40) : ''; };
  return { url: base, handle: String(handle).slice(0, 200), title: String(j.title || '').slice(0, 200), desc: String(j.description || '').slice(0, 8000), ean: String(v.barcode || '').replace(/\D/g, ''), sku: String(v.sku || '').slice(0, 20),
    price: typeof j.price === 'number' ? j.price / 100 : null, imgs: (j.images || []).map((u) => (/^\/\//.test(u) ? 'https:' + u : String(u))).filter((u) => /^https:\/\/cdn\.shopify\.com\//.test(u)).slice(0, 12), type: String(j.type || '').slice(0, 60), vendor: String(j.vendor || '').slice(0, 60),
    spec: { age: g(/Alter\s*([\d\-– ]{1,9}?)\s*(?:Jahre)?\s*Spieldauer/), dur: g(/Spieldauer\s*(.{1,25}?)\s*Anzahl Personen/), ppl: g(/Anzahl Personen\s*([\d\-– ]{1,9})/), level: g(/Level:\s*([A-Za-zÄÖÜäöü]{3,20})/), rel: g(/Erscheint im ([A-Za-zÄÖÜäöü]{3,10} \d{4})/) } };
}
