// Event-Planer: freie Tickets aus Etron lesen (Tommy, 30.12.2026). Nur lesen, nur diese eine Abfrage, keine Kundendaten.
// Geht wie in der App über unsere Chrome-Erweiterung, mit dem Zugang aus etron-zugang.json. Ohne Erweiterung (Handy) gibt es keine Zahl.
const EXT = 'fcfmfmnppjflcimfmfeajncklmodkdel', DATEI = 'etron-zugang.json';
const ohne = t => Object.assign(new Error(t), { ohne: true });
export function extSenden(msg) {
  return new Promise((ok, no) => {
    const rt = globalThis.chrome?.runtime, weg = () => no(ohne('In diesem Browser fehlt unsere Etron-Erweiterung.')); if (!rt?.sendMessage) return weg();
    try { rt.sendMessage(EXT, msg, r => { if (rt.lastError || !r) return weg(); ok(r); }); } catch { weg(); }
  });
}
const warte = ms => new Promise(r => setTimeout(r, ms));
let tok = '', bis = 0;
export const vergissToken = () => { tok = ''; bis = 0; };
// Etron antwortet gelegentlich kurz mit einem 5xx-Fehler, dann noch einmal versuchen (wie in der App)
async function hole(senden, url, opt, pause) { for (let i = 0; ; i++) { const r = await senden({ type: 'fetch', url, ...opt }); if (r.error) throw new Error('Etron ist nicht erreichbar.'); if (r.status < 500 || i > 1) return r; await warte(pause * (i + 1)); } }
// nummern: Artikelnummern aus den Shop-Links. Ergebnis { nummer: freie Stück }; was sich nicht sicher sagen lässt, fehlt darin
export async function freieTickets(prov, nummern, { senden = extSenden, pause = 700 } = {}) {
  const ids = [...new Set(nummern)].filter(n => Number.isInteger(n) && n > 0).slice(0, 100); if (!ids.length) return {};
  await senden({ type: 'hello' }); const c = (await prov.read(DATEI))?.data; if (!c?.key || !c.secret || !c.url) throw ohne('Der Etron-Zugang ist in den Vorbestellungen nicht eingerichtet.');
  const basis = String(c.url).trim().replace(/\/api\/.*$/, '').replace(/\/+$/, '') + '/api/v2';
  const params = { domain: [['product_tmpl_id', 'in', ids]], fields: ['id', 'product_tmpl_id', 'detailed_type', 'free_qty', 'allow_out_of_stock_order'], limit: 500 };
  const q = Object.keys(params).sort().map(k => k + '=' + encodeURIComponent(JSON.stringify(params[k]))).join('&');
  for (let a = 0; a < 2; a++) {
    if (a || !tok || Date.now() > bis) {
      const r = await hole(senden, basis + '/authentication/oauth2/token', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(c.key + ':' + c.secret), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' }, pause);
      const j = r.status === 200 ? JSON.parse(r.text) : null; if (!j?.access_token) throw new Error(`Etron hat die Anmeldung abgelehnt (${r.status}).`); tok = j.access_token; bis = Date.now() + Math.max(60, (j.expires_in || 3600) - 60) * 1000;
    }
    const r = await hole(senden, basis + '/search_read/product.product?' + q, { method: 'GET', headers: { Authorization: 'Bearer ' + tok } }, pause); if (r.status === 401 && !a) continue;
    if (r.status !== 200) throw new Error(`Etron hat die Abfrage abgelehnt (${r.status}).`);
    const j = JSON.parse(r.text), l = Array.isArray(j) ? j : j.data || j.result || j.records; if (!Array.isArray(l)) throw new Error('Etron hat unerwartet geantwortet.'); return zaehle(l);
  }
}
// Nur Lagerartikel haben eine echte Zahl. Darf ohne Bestand weiterverkauft werden, wäre „ausverkauft“ falsch
export function zaehle(l) {
  const m = {}, unklar = new Set(), weiter = new Set();
  for (const p of l) {
    const t = Array.isArray(p.product_tmpl_id) ? p.product_tmpl_id[0] : p.product_tmpl_id; if (!t) continue;
    if (p.detailed_type !== 'product' || typeof p.free_qty !== 'number' || typeof p.allow_out_of_stock_order !== 'boolean') { unklar.add(t); continue; }
    if (p.allow_out_of_stock_order) weiter.add(t); m[t] = (m[t] || 0) + Math.max(0, Math.floor(p.free_qty));
  }
  for (const t of Object.keys(m)) if (unklar.has(+t) || (!m[t] && weiter.has(+t))) delete m[t]; return m;
}
