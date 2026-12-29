// Cardmarket (Tommy, 11.12.): Hersteller-Link prüfen/vorschlagen und Preisabgleich gegen gewerbliche Händler aus AT/DE.
// - Die Sync-Software (anderer Programmierer, Haupt-Kassen-PC) sucht das Cardmarket-Produkt über den exakten Namen im
//   etron-Feld „Hersteller-Link“ (Sealed mit „;DE“/„;EN“). Die Cardmarket-API sucht ohne Spielangabe nur in Magic.
// - Cardmarket-API (Dedicated App „Horn of Greed“, geteilt mit der Sync-Software): NUR LESEN (Spiele, Produktsuche, Angebote).
//   Einzige Ausnahme (Tommy, 24.12.): falsche Listungen aus der festen Liste in js/cmdel.js und nicht verknüpftes Zubehör/Sealed (js/cmunl.js) löschen, nur auf Klick mit PIN, nie Einzelkarten. Sonst wird auf Cardmarket nie etwas angelegt oder geändert. Preise ändert nur etron (die Sync-Software überträgt sie).
// - Zugang liegt in der Dropbox (cardmarket-zugang.json), nie im Code. Anfragen laufen über die Chrome-Erweiterung (ab 1.49).
// - Es werden keine Kundendaten gelesen: nur Artikel, Bestände, Preise und ausgelieferte Mengen.

import { delHtml, bindDel } from "./cmdel.js";
import { unlHtml, bindUnl } from "./cmunl.js";

export const CM_FILE = "cardmarket-zugang.json";
// 11.12. abends: Cardmarket antwortet auf api.cardmarket.com mit HTTP 410 „Please switch to https://apiv2.cardmarket.com“
const API = "https://apiv2.cardmarket.com/ws/v2.0/output.json/";
const LANG = { EN: 1, FR: 2, DE: 3, ES: 4, IT: 5, JP: 7 };
const LANG_NAME = { 1: "Englisch", 2: "Französisch", 3: "Deutsch", 4: "Spanisch", 5: "Italienisch", 7: "Japanisch" };
const COUNTRIES = [[1, "AT"], [7, "DE"]];

// ---------- reine Helfer (ohne etron/Cardmarket testbar)
// „Aetherdrift Play Booster Box;EN“ → { name, lang: "EN", idLanguage: 1 }
export function parseCmName(v) {
  const s = String(v ?? "").trim(); const m = s.match(/^(.*?)\s*;\s*([A-Za-z]{2})\s*$/);
  if (m && LANG[m[2].toUpperCase()]) return { name: m[1].trim(), lang: m[2].toUpperCase(), idLanguage: LANG[m[2].toUpperCase()] };
  return { name: s, lang: "", idLanguage: 0 };
}
// Was steht im Feld? leer / Link / Name
export function linkKind(v) { const s = String(v ?? "").trim(); if (!s) return "leer"; if (/^(https?:\/\/|www\.)/i.test(s)) return "link"; return "name"; }
// VK auf ,50 bzw. ganze Euro abrunden (Tommy 09.12.: keine ,99-Preise)
export const floorHalf = p => p < 1 ? Math.round(p * 100) / 100 : Math.floor(p * 2 + 1e-9) / 2;
// Angebote → günstigster Preis je Händler, aufsteigend; eigene Angebote zählen nicht
export function competitors(articles, ownUser) {
  const best = new Map(); const own = String(ownUser || "").toLowerCase();
  for (const a of articles || []) {
    const u = a && a.seller || {}; const name = String(u.username || ""); const price = +a.price;
    if (!name || !(price > 0)) continue; if (own && name.toLowerCase() === own) continue;
    if (!(+u.isCommercial >= 1)) continue; // Private zählen nicht (Tommy)
    const prev = best.get(name); if (!prev || price < prev.price) best.set(name, { seller: name, price, country: String(u.address?.country || u.country || ""), power: +u.isCommercial === 2 });
  }
  return [...best.values()].sort((a, b) => a.price - b.price || a.seller.localeCompare(b.seller));
}
// Rang unseres VK unter den Händlern, Vorschlag für Top 3, Warnung unter EK
export function priceVerdict(vk, comp, ekGross) {
  const n = comp.length; const out = { n, top: comp.slice(0, 3), rank: null, status: "", proposal: null, underEk: false, diff: null };
  if (!(vk > 0)) { out.status = "kein VK"; return out; }
  out.rank = 1 + comp.filter(c => c.price < vk - 1e-9).length;
  if (!n) { out.status = "keine Konkurrenz"; return out; }
  const p1 = comp[0].price, p3 = comp[Math.min(2, n - 1)].price;
  if (out.rank > 3) { out.status = "zu teuer"; out.proposal = floorHalf(p3); out.diff = +(vk - p3).toFixed(2); }
  else if (vk < p1 * 0.9 && p1 - vk >= 1) { out.status = "zu günstig"; const up = floorHalf(p1 - 0.01); out.proposal = up > vk ? up : null; out.diff = +(vk - p1).toFixed(2); }
  else out.status = "passt";
  if (out.proposal != null && ekGross > 0 && out.proposal < ekGross - 1e-9) out.underEk = true;
  return out;
}
// Überbestand (Tommy 11.12.): Absatz der letzten 3 Monate unter dem Quartalsschnitt der letzten 12 Monate
// (bei jüngeren Artikeln seit dem ersten Verkauf). Lagernd ohne Verkauf in 12 Monaten = Überbestand.
export function overstock(qty, sales, now = Date.now(), created) {
  const D = 864e5, y = now - 365 * D, q = now - 91 * D; let s12 = 0, s3 = 0, first = null;
  for (const s of sales || []) { const t = +new Date(s.date); if (!(t >= y)) continue; s12 += s.qty; if (t >= q) s3 += s.qty; if (first == null || t < first) first = t; }
  if (!(qty > 0)) return { over: false, s3, s12, avgQ: 0 };
  const young = created && now - +new Date(created) < 91 * D;
  if (s12 <= 0) return young ? { over: false, s3, s12, avgQ: 0, young: true } : { over: true, s3, s12, avgQ: 0, none: true };
  const months = Math.min(12, Math.max(3, (now - first) / (30.4 * D))); const avgQ = s12 / (months / 3);
  return { over: s3 < avgQ - 1e-9, s3, s12, avgQ: +avgQ.toFixed(1) };
}

// ---------- OAuth 1.0 (HMAC-SHA1) für die Cardmarket-API
const pct = s => encodeURIComponent(String(s)).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
export async function oauthHeader(K, url, nonce, ts, method = "GET") {
  const u = new URL(url), base = u.origin + u.pathname;
  const oa = { oauth_consumer_key: K.appToken, oauth_token: K.accessToken, oauth_nonce: nonce || [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join(""),
    oauth_timestamp: String(ts || Math.floor(Date.now() / 1000)), oauth_signature_method: "HMAC-SHA1", oauth_version: "1.0" };
  const ps = [...Object.entries(oa), ...[...u.searchParams.entries()]].map(([k, v]) => [pct(k), pct(v)]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  const baseStr = method + "&" + pct(base) + "&" + pct(ps.map(([k, v]) => k + "=" + v).join("&"));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pct(K.appSecret) + "&" + pct(K.accessSecret || "")), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(baseStr)))));
  return { header: 'OAuth realm="' + base + '", ' + Object.entries({ ...oa, oauth_signature: sig }).map(([k, v]) => k + '="' + pct(v) + '"').join(", "), baseStr };
}

// ---------- Zustand der Seite (nur im Speicher; Produkt-IDs der Cardmarket-Suche im localStorage)
const C = { tab: "link", busy: "", err: "", key: null, keyErr: "", own: "", games: null, field: null, rows: null, neg: [], loadErr: "", q: "",
  only: "todo", pOnly: "all", sales: null, salesErr: "", sugg: {}, price: {}, stop: false, calls: 0, edit: {}, lang: {}, vkIn: {}, confirm: null, halt: false, keyBusy: false, trunc: false, ord: null, ordErr: "", ordView: "ship" };
const PID_KEY = "vb.cm.pid";
const pidCache = () => { try { return JSON.parse(localStorage.getItem(PID_KEY) || "{}"); } catch (e) { return {}; } };
const pidSave = (k, v) => { try { const o = pidCache(); o[k] = v; localStorage.setItem(PID_KEY, JSON.stringify(o)); } catch (e) {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// „12,50“, „12.50“, „1.250,00“, „1,250.00“ → Zahl
export function parsePrice(t) { let s = String(t || "").replace(/[€\s]/g, ""); if (!s) return NaN;
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", "."); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; }
const EXT_NEED = "1.52";
// „1.9“ < „1.50“ < „1.51“ < „2.0“ (Teile als Zahlen vergleichen)
export function verLess(a, b) { const A = String(a).split(".").map(n => parseInt(n, 10) || 0), B = String(b).split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(A.length, B.length); i++) { if ((A[i] || 0) !== (B[i] || 0)) return (A[i] || 0) < (B[i] || 0); } return false; }
const eur = v => v == null || isNaN(v) ? "–" : (+v).toFixed(2).replace(".", ",") + " €";

async function cmKey(X, force) {
  if (C.key && !force) return C.key;
  const r = await X.readFile(CM_FILE); const d = r && r.data;
  if (!d || !d.appToken || !d.appSecret || !d.accessToken || d.accessSecret == null) { C.key = null; throw new Error(`Kein Cardmarket-Zugang: Datei „${CM_FILE}“ fehlt in der Dropbox oder ist unvollständig.`); }
  C.key = { appToken: String(d.appToken).trim(), appSecret: String(d.appSecret).trim(), accessToken: String(d.accessToken).trim(), accessSecret: String(d.accessSecret).trim() };
  return C.key;
}
// Alle Anfragen nacheinander (auch Einzelklicks), mit kleiner Pause: Cardmarket erlaubt nur eine Marktplatz-Anfrage gleichzeitig
let CMQ = Promise.resolve();
function cmGet(X, path, params, opt) { const p = CMQ.then(() => cmGetRaw(X, path, params, opt)); CMQ = p.then(() => sleep(300), () => sleep(300)); return p; }
// Für die Stock-Analyse (js/stockauto.js): gleiche Warteschlange; opt.method = „POST“ nur zum Anfordern der Bestandsliste, opt.raw liefert { data, hdr, status }
export const cmApi = (X, path, params, opt) => cmGet(X, path, params, { raw: true, ...opt });
async function cmGetRaw(X, path, params, opt = {}) {
  const method = opt.method || "GET", ret = (data, r) => opt.raw ? { data, hdr: r.hdr || {}, status: r.status, del: r.del } : data;
  const K = await cmKey(X);
  // Cardmarket: höchstens 100 Einträge pro Anfrage (Tommy, 11.12.)
  if (params && params.maxResults != null) params = { ...params, maxResults: Math.min(100, +params.maxResults || 100) };
  const qs = params ? Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => pct(k) + "=" + pct(v)).join("&") : "";
  const url = API + path + (qs ? "?" + qs : "");
  // Cardmarket erlaubt pro Konto nur EINE Marktplatz-Anfrage gleichzeitig (sonst 429) und 30.000 am Tag; den Zugang nutzt auch die
  // Sync-Software. Deshalb bei 429/503 länger warten (2, 4, 8, 16 s) und erst dann aufgeben.
  let last = 0, lastTxt = "";
  for (let a = 0; a < (method === "GET" ? 5 : 1); a++) {
    const { header } = await oauthHeader(K, url, undefined, undefined, method); C.calls++; countCall();
    let r; try { r = await X.extSend({ ...opt.ext, type: "fetch", url, method, headers: { Authorization: header } }); } catch (e) { throw new Error("Chrome-Erweiterung nicht gefunden."); }
    if (r.error) throw new Error(/nicht erlaubt/i.test(r.error) ? `Die Chrome-Erweiterung ist zu alt (bitte Version ${EXT_NEED} einspielen).` : r.error);
    // ab Erweiterung 1.51: echter Tageszähler von Cardmarket (gilt für das ganze Konto, also auch die Sync-Software)
    if (r.hdr) C.hdrSeen = true;
    if (r.hdr) { const n = parseInt(r.hdr["x-request-limit-count"], 10), m = parseInt(r.hdr["x-request-limit-max"], 10); if (n >= 0 || m > 0) C.limit = { n: n >= 0 ? n : null, m: m > 0 ? m : null, at: new Date().toLocaleTimeString("de-AT") }; C.retry = r.hdr["retry-after"] || ""; }
    if (r.status === 204) return ret(null, r);
    if (r.status === 429 || r.status >= 500) { last = r.status; lastTxt = String(r.text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300); X.dlog("WARN", `Cardmarket HTTP ${r.status} (${path}): ${lastTxt}`); if (a < 4 && method === "GET") { await sleep(2000 * 2 ** a); if (!opt.raw && (C.stop || !X.isPage())) break; } continue; }
    if (r.status === 401 && !opt.raw) C.halt = true;
    if (r.status === 401) throw new Error("Cardmarket lehnt den Zugang ab (HTTP 401). Bitte die vier Werte in " + CM_FILE + " prüfen.");
    if (r.status >= 300) throw Object.assign(new Error(`Cardmarket HTTP ${r.status}: ${String(r.text || "").slice(0, 160)}`), { status: r.status });
    try { return ret(JSON.parse(r.text), r); } catch (e) { throw new Error("Cardmarket: unerwartete Antwort"); }
  }
  if (!opt.raw) C.halt = true; /* Hintergrund-Laden bricht keine Liste auf der Cardmarket-Seite ab */ throw new Error(`Cardmarket antwortet gerade nicht (HTTP ${last}${last === 429 ? ": zu viele Anfragen, vermutlich fragt die Sync-Software gerade gleichzeitig oder das Tageslimit ist erreicht" : last === 503 ? ": Server ausgelastet" : ""}). ${C.limit ? `Zähler laut Cardmarket: ${C.limit.n ?? "?"} von ${C.limit.m ?? "?"}. ` : ""}${/^\d+$/.test(C.retry || "") ? `Erneut versuchen in ${C.retry} s. ` : ""}Bitte später nochmal.${lastTxt ? ` Cardmarket sagt: „${lastTxt}“` : ""}`);
}
// Listungen löschen (nur js/cmdel.js): Adresse, Methode und XML baut die Erweiterung selbst und nimmt nur vorher gelesene Listungen der festen Liste an.
// Nur bei 429 (Anfrage abgelehnt, nichts passiert) nochmal versuchen; bei allem anderen ist unklar, was gelöscht wurde → Fehler, danach neu lesen.
function cmDelete(X, items) { const p = CMQ.then(() => cmDeleteRaw(X, items)); CMQ = p.then(() => sleep(300), () => sleep(300)); return p; }
async function cmDeleteRaw(X, items) {
  const K = await cmKey(X), url = API + "stock";
  for (let a = 0; ; a++) {
    const { header } = await oauthHeader(K, url, null, null, "DELETE"); C.calls++; countCall();
    let r; try { r = await X.extSend({ type: "cmdel", auth: header, items }); } catch (e) { throw new Error("Chrome-Erweiterung nicht gefunden."); }
    if (r.error) throw new Error(r.error);
    if (r.status === 429 && a < 4) { X.dlog("WARN", "Cardmarket HTTP 429 (Löschen), warte"); await sleep(2000 * 2 ** a); continue; }
    if (r.status >= 200 && r.status < 300) { X.dlog("INFO", "Cardmarket Löschen, Antwort: " + String(r.text || "").replace(/\s+/g, " ").slice(0, 1500)); return r.text; }
    X.dlog("WARN", `Cardmarket HTTP ${r.status} (Löschen): ${String(r.text || "").slice(0, 300)}`);
    throw new Error(r.status === 429 ? "Cardmarket nimmt gerade keine Anfragen an (Too Many Requests)." : `Cardmarket HTTP ${r.status}: ${String(r.text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}`);
  }
}
const DEL_ENV = { reset: () => { C.stop = false; C.halt = false; }, cmGet, cmApi, cmDelete, linkField, linkKind, parseCmName, pct, eur, verLess };
// Tageszähler der App-Anfragen (Cardmarket-Limit 30.000 Marktplatz-Anfragen/Tag, geteilt mit der Sync-Software)
const CNT_KEY = "vb.cm.cnt"; const dayKey = () => new Date().toLocaleDateString("sv-SE");
function callsToday() { try { const o = JSON.parse(localStorage.getItem(CNT_KEY) || "{}"); return o.d === dayKey() ? +o.n || 0 : 0; } catch (e) { return 0; } }
function countCall() { try { localStorage.setItem(CNT_KEY, JSON.stringify({ d: dayKey(), n: callsToday() + 1 })); } catch (e) {} }
// Spiel aus dem etron-Artikelnamen erkennen, damit nicht in allen Spielen gesucht werden muss
// Kürzel nur in Großbuchstaben (sonst „Op Art“, „Fab Four“ …), ausgeschriebene Namen ohne Groß/klein
const AB = "(?=[-–:|\\s\\]\\d]|$)";
const GAME_HINTS = [[new RegExp("^\\s*\\[?PKM" + AB), /^\s*pok[eé]mon\b/i, /pok[eé]mon/i], [new RegExp("^\\s*\\[?MTG" + AB), /^\s*magic\b/i, /^magic/i], [new RegExp("^\\s*\\[?OP(CG)?" + AB), /^\s*one ?piece\b/i, /one ?piece/i],
  [new RegExp("^\\s*\\[?YGO" + AB), /^\s*yu-?gi-?oh/i, /yu-?gi-?oh/i], [new RegExp("^\\s*\\[?FAB" + AB), /^\s*flesh and blood\b/i, /flesh/i], [new RegExp("^\\s*\\[?LOR" + AB), /^\s*(disney )?lorcana\b/i, /lorcana/i],
  [new RegExp("^\\s*\\[?SWU" + AB), /^\s*star wars\b/i, /star ?wars/i], [new RegExp("^\\s*\\[?DBS" + AB), /^\s*dragon ?ball\b/i, /dragon ?ball/i], [new RegExp("^\\s*\\[?RB" + AB), /^\s*riftbound\b/i, /riftbound/i], [/^(?!)/, /^\s*digimon\b/i, /digimon/i]];
export function gameHint(n) { const t = String(n || ""); for (const [a, b, g] of GAME_HINTS) if (a.test(t) || b.test(t)) return g; return null; }
// Magic + erkanntes Spiel; alle Spiele nur auf ausdrücklichen Wunsch
async function gamesFor(X, hintName, all) { const G = await games(X); if (all) return G; const h = gameHint(hintName);
  return G.filter(g => g.id === 1 || (h && h.test(g.name))); }
const arr = (j, k) => { const v = j && j[k]; return Array.isArray(v) ? v : v ? [v] : []; };
async function games(X) { if (C.games) return C.games; if (!C.gamesP) C.gamesP = (async () => { const g = arr(await cmGet(X, "games"), "game").map(x => ({ id: +x.idGame, name: String(x.name || x.abbreviation || x.idGame) }));
  g.sort((a, b) => (a.id === 1 ? -1 : b.id === 1 ? 1 : a.id - b.id)); C.games = g; return g; })().finally(() => { C.gamesP = null; }); return C.gamesP; }
export async function ownUser(X) { if (C.own) return C.own; try { const j = await cmGet(X, "account"); C.own = String(j?.account?.username || ""); } catch (e) { X.dlog("WARN", "Cardmarket: eigenes Konto nicht lesbar: " + (e.message || e)); } return C.own; }
// exakter Name: in welchen Spielen gibt es ihn? (Magic zuerst; mit all=false Abbruch beim ersten Treffer)
async function findExact(X, name, all, hintName, allGames) {
  const out = [];
  for (const g of await gamesFor(X, hintName, allGames)) {
    const j = await cmGet(X, "products/find", { search: name, exact: "true", idGame: g.id, idLanguage: 1, start: 0, maxResults: 10 });
    for (const p of arr(j, "product")) out.push({ id: +p.idProduct, name: String(p.enName || ""), game: String(p.gameName || g.name), gid: g.id, cat: String(p.categoryName || ""), exp: String(p.expansionName || ""), web: String(p.website || "") });
    if (out.length && !all) break;
  }
  return out;
}
async function findLoose(X, q, hintName, allGames, lang) {
  const out = [];
  for (const g of await gamesFor(X, hintName, allGames)) {
    const j = await cmGet(X, "products/find", { search: q, exact: "false", idGame: g.id, idLanguage: lang || 1, start: 0, maxResults: 15 });
    for (const p of arr(j, "product")) out.push({ id: +p.idProduct, name: String(p.enName || ""), game: String(p.gameName || g.name), gid: g.id, cat: String(p.categoryName || ""), exp: String(p.expansionName || ""), web: String(p.website || "") });
    if (out.length >= 40) break;
  }
  return out;
}
// Treffer 30 Tage, „nicht gefunden“ 1 Tag merken (spart Anfragen). Mehrere Produkte mit gleichem Namen im selben Spiel = mehrdeutig.
async function productId(X, name, hintName) {
  const c = pidCache()[name], age = c ? Date.now() - (c.t || 0) : Infinity;
  if (c && c.id && age < 30 * 864e5) return c; if (c && c.none && age < 864e5) return null; if (c && c.amb && age < 864e5) return c;
  const hits = await findExact(X, name, false, gameHint(hintName) ? hintName : name); return pidFromHits(name, hits);
}
function pidFromHits(name, hits) {
  if (!hits.length) return null; // „nicht gefunden“ nicht merken: die Suche war evtl. auf Magic + ein Spiel beschränkt
  const pick = hits.filter(h => h.gid === (hits.find(h => h.gid === 1) || hits[0]).gid);
  const ids = [...new Set(pick.map(h => h.id))];
  const v = ids.length > 1 ? { amb: ids.length, game: pick[0].game, gid: pick[0].gid, t: Date.now() } : { id: pick[0].id, game: pick[0].game, gid: pick[0].gid, web: pick[0].web, t: Date.now() };
  pidSave(name, v); return v;
}

// ---------- etron
// Feld „Hersteller-Link“ am Artikel (Name je nach etron-Modul) per fields_get finden
export async function linkField(X, c) {
  if (C.field) return C.field;
  const fg = await X.ewCall(c, "POST", "/call/product.template/fields_get", null, { args: [], kwargs: { attributes: ["string", "type"] } }); const F = (fg?.result ?? fg) || {};
  const ok = k => F[k] && /^(char|text)$/.test(F[k].type);
  const exact = Object.keys(F).filter(k => ok(k) && /^\s*hersteller-?\s?link\s*$/i.test(String(F[k].string || "")));
  const loose = Object.keys(F).filter(k => ok(k) && /hersteller.?(link|url)|herstellerlink|manufacturer.*(link|url)/i.test(String(F[k].string || "")));
  let k = exact.length === 1 ? exact[0] : null;
  if (!k && exact.length > 1) throw new Error("Mehrere etron-Felder heißen „Hersteller-Link“: " + exact.join(", "));
  if (!k && ok("manufacturer_purl")) k = "manufacturer_purl";
  if (!k && loose.length === 1) k = loose[0];
  if (!k && loose.length > 1) throw new Error("Feld „Hersteller-Link“ nicht eindeutig: " + loose.join(", "));
  if (!k) throw new Error("Das etron-Feld „Hersteller-Link“ wurde nicht gefunden.");
  C.field = { name: k, label: String(F[k].string || k) }; return C.field;
}
// Produktkategorien (Tommy 12.12.): nur TCG + Zubehör abgleichen. Auswahl gilt für alle PCs (config.cardmarket.cats), Unterkategorien inklusive.
const CAT_DEFAULT = /sammelkart|\btcg\b|trading ?card|magic|pok[eé]mon|one ?piece|lorcana|yu-?gi|riftbound|flesh|star wars unl|digimon|dragon ?ball|zubeh|sleeve|h[üu]llen|deck ?box|binder|ordner|playmat|spielmatt|toploader/i;
const leaf = n => String(n).split(" / ").pop().trim();
function catIds(X) { const v = X.config()?.cardmarket?.cats; return Array.isArray(v) ? v.map(Number).filter(n => n > 0) : []; }
async function loadCats(X) {
  const c = await X.ewCfg(); const L = X.ewList(await X.ewCall(c, "GET", "/search_read/product.category", { domain: [], fields: ["id", "complete_name", "parent_id"], limit: 3000 }));
  C.cats = L.map(x => ({ id: +x.id, name: String(x.complete_name || ""), parent: Array.isArray(x.parent_id) ? +x.parent_id[0] : 0 })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const known = new Set(C.cats.map(x => x.id)), saved = catIds(X).filter(id => known.has(id)); // in etron gelöschte Kategorien weglassen
  if (saved.length) C.catSel = new Set(saved);
  else { const byId = new Map(C.cats.map(x => [x.id, x])), hit = new Set(C.cats.filter(x => CAT_DEFAULT.test(leaf(x.name))).map(x => x.id));
    // nur die oberste passende Kategorie haken (Unterkategorien kommen automatisch mit)
    C.catSel = new Set([...hit].filter(id => { for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) if (hit.has(p)) return false; return true; })); C.catDefault = true; }
}
function catsHtml(X) {
  const esc = X.esc, saved = catIds(X);
  if (!C.cats) return `<details class="cm-cats"><summary>Kategorien: ${saved.length ? `${saved.length} gewählt` : "alle"} </summary><p class="muted">${C.catErr ? `<span class="bad">${esc(C.catErr)}</span> <button class="sm" id="cm-catretry">Erneut laden</button>` : "lädt …"}</p></details>`;
  const byId = new Map(C.cats.map(x => [x.id, x])), inSel = id => { for (let p = id; p; p = byId.get(p)?.parent) if (C.catSel.has(p)) return true; return false; };
  const dirty = [...C.catSel].sort().join() !== [...saved].sort().join();
  return `<details class="cm-cats" ${C.catOpen ? "open" : ""}><summary>Kategorien: ${saved.length ? `${saved.length} gewählt (mit Unterkategorien)` : "alle"}${dirty ? ` <span class="bad">· Auswahl nicht gespeichert</span>` : ""}</summary>
    <p class="muted" style="font-size:.85em">Nur Artikel aus den gehakten Kategorien werden geladen (Unterkategorien automatisch mit). Gilt für alle PCs.${C.catDefault ? " Vorauswahl nach Namen (TCG, Zubehör …), bitte prüfen und speichern." : ""}</p>
    <div class="row" style="gap:6px;margin:4px 0"><button class="sm pri" id="cm-catsave" ${dirty ? "" : "disabled"}>Auswahl speichern</button><button class="sm" id="cm-catnone">Alle abwählen</button></div>
    <div id="cm-catbox" style="max-height:320px;overflow:auto;border:1px solid #ddd;border-radius:6px;padding:6px">${C.cats.map(x => { let d = 0; for (let p = x.parent; p && d < 12; p = byId.get(p)?.parent) d++; const on = C.catSel.has(x.id), inh = !on && inSel(x.parent);
      return `<label class="row" style="gap:4px;margin-left:${d * 16}px;${inh ? "opacity:.6" : ""}"><input type="checkbox" data-cmcat="${x.id}" ${on || inh ? "checked" : ""} ${inh ? "disabled" : ""}> ${esc(leaf(x.name))}</label>`; }).join("")}</div></details>`;
}
// etron-Zeilen → einheitliche Artikel (auch für js/tcgpreise.js); Felder: ROW_F + Hersteller-Link
const ROW_F = ["id", "product_tmpl_id", "name", "default_code", "qty_available", "list_price", "standard_price", "taxes_id", "create_date"];
export async function etRows(X, domain, extra = [], limit = 8000) {
  const c = await X.ewCfg(), f = await linkField(X, c);
  const rows = X.ewList(await X.ewCall(c, "GET", "/search_read/product.product", { domain, fields: [...ROW_F, f.name, ...extra], limit }));
  const taxIds = [...new Set(rows.flatMap(r => r.taxes_id || []))]; const tax = new Map();
  if (taxIds.length) for (const t of X.ewList(await X.ewCall(c, "GET", "/search_read/account.tax", { domain: [["id", "in", taxIds]], fields: ["id", "amount", "price_include"], limit: 200 }))) tax.set(+t.id, t);
  const L = rows.map(r => { const v = r[f.name] === false ? "" : String(r[f.name] ?? "").trim(); const t = (r.taxes_id || []).map(i => tax.get(+i)).find(Boolean);
    // VK in etron ist brutto (Steuer „im Preis inbegriffen“). Bei Steuer exkl. ist list_price netto → Vergleich mit Brutto, VK setzen gesperrt.
    const vat = t ? (+t.amount || 0) / 100 : 0.2, net = !!t && t.price_include === false, lp = +r.list_price || 0;
    return { id: +r.id, tmpl: Array.isArray(r.product_tmpl_id) ? +r.product_tmpl_id[0] : +r.product_tmpl_id, name: String(r.name || ""), code: r.default_code || "", qty: +r.qty_available || 0,
      vk: net ? Math.round(lp * (1 + vat) * 100) / 100 : lp, net, noTax: !t, ek: +r.standard_price || 0, vat, created: r.create_date ? String(r.create_date).replace(" ", "T") + "Z" : "", link: v, kind: linkKind(v), raw: r }; });
  return L;
}
export async function stockRows(X) { if (!C.cats) await loadCats(X); const d = catDomain(X); return etRows(X, [["qty_available", ">", 0], ["type", "=", "product"], ...d]); }
function catDomain(X) { const known = C.cats ? new Set(C.cats.map(x => x.id)) : null, cat = catIds(X).filter(id => !known || known.has(id)); return cat.length ? [["categ_id", "child_of", cat]] : []; }
async function loadRows(X) {
  const c = await X.ewCfg(); const f = await linkField(X, c);
  const cd = catDomain(X);
  const rows = await etRows(X, [["qty_available", ">", 0], ["type", "=", "product"], ...cd]);
  const neg = X.ewList(await X.ewCall(c, "GET", "/search_read/product.product", { domain: [["qty_available", "<", 0], ["type", "=", "product"], ...cd], fields: ["id", "name", "qty_available", f.name], limit: 500 }));
  C.rows = rows;
  C.trunc = rows.length >= 8000;
  try { localStorage.removeItem(PID_KEY); } catch (e) {}
  C.neg = neg.map(r => ({ id: +r.id, name: String(r.name || ""), qty: +r.qty_available || 0, link: r[f.name] === false ? "" : String(r[f.name] ?? "") }));
}
// ausgelieferte Mengen der letzten 12 Monate (Kasse, Webshop, Cardmarket, Aufträge – alles, was an Kunden ging, minus Retouren)
export async function loadSales(X, ids, say = t => { C.busy = t; X.rerender(); }) {
  const c = await X.ewCfg(); const since = new Date(Date.now() - 366 * 864e5).toISOString().slice(0, 10) + " 00:00:00"; const by = new Map(ids.map(i => [i, []]));
  for (let i = 0; i < ids.length; i += 200) { const part = ids.slice(i, i + 200);
    for (const [dir, d] of [[1, ["location_dest_id.usage", "=", "customer"]], [-1, ["location_id.usage", "=", "customer"]]]) {
      const mv = X.ewList(await X.ewCall(c, "GET", "/search_read/stock.move", { domain: ["&", "&", "&", ["product_id", "in", part], ["state", "=", "done"], ["date", ">=", since], d], fields: ["product_id", "quantity_done", "product_qty", "date"], limit: 50000 }));
      for (const m of mv) { const pid = Array.isArray(m.product_id) ? +m.product_id[0] : +m.product_id; const L = by.get(pid); const qd = m.quantity_done != null && m.quantity_done !== false ? +m.quantity_done : +m.product_qty; if (L) L.push({ date: String(m.date).replace(" ", "T") + "Z", qty: dir * (qd || 0) }); }
    }
    say(`Verkäufe lesen … ${Math.min(i + 200, ids.length)}/${ids.length}`);
  }
  return by;
}

// ---------- Offene Aufträge (Tommy 12.12.): Cardmarket-Bestellung schon versendet/angekommen/storniert, aber im etron-Auftrag
// fehlt Rechnung, Zahlung oder validierte Lieferung (am Hermes-Abschluss vorbeigelaufen = Altlasten). Nur lesen, nichts ändern.
// Die Sync-Software schreibt die Cardmarket-Bestellnummer in die Kundenreferenz (client_order_ref, z. B. 1319832775).
// Die Erweiterung (1.52) gibt von einer Bestellung nur Nummer + Status weiter, keine Käuferdaten.
export const CM_REF = /^\s*(\d{6,12})\s*$/;
export const SHIPPED = new Set(["sent", "received", "evaluated", "lost"]);
const FINAL = new Set(["received", "evaluated", "lost", "cancelled"]); // „versendet“ kann noch angekommen/verloren werden → nicht merken
const OST_KEY = "vb.cm.ost";
const ostCache = () => { try { return JSON.parse(localStorage.getItem(OST_KEY) || "{}"); } catch (e) { return {}; } };
const ostSave = o => { try { localStorage.setItem(OST_KEY, JSON.stringify(o)); } catch (e) {} };
const ostGet = (ca, ref) => { const v = ca[ref]; if (!v || !v.s) return null; if (v.s === "?" && Date.now() - (v.t || 0) > 7 * 864e5) return null; return v; };
export const CM_STATE_DE = { bought: "gekauft (nicht bezahlt)", paid: "bezahlt (nicht versendet)", sent: "versendet", received: "angekommen", evaluated: "angekommen", lost: "verloren gemeldet", cancelled: "storniert", "?": "nicht gefunden" };
const PAID = new Set(["paid", "in_payment", "reversed"]);
// Was fehlt in etron? mv = Map id → {type, state, pay} (Rechnungen/Gutschriften des Auftrags), pk = Lieferungen des Auftrags [{state, code}]
export function ordFlags(o, mv, pk) {
  const posted = (o.inv || []).map(i => mv.get(i)).filter(m => m && m.type === "out_invoice" && m.state === "posted"); // Gutschriften/Entwürfe/stornierte zählen nicht
  const out = (pk || []).filter(p => p.state !== "cancel" && (!p.code || p.code === "outgoing")); // Retouren zählen nicht
  const rech = posted.length > 0, bez = rech && posted.every(m => PAID.has(m.pay)), lief = out.length > 0 && out.every(p => p.state === "done");
  return { rech, bez, lief, noPick: !out.length, ok: rech && bez && lief };
}
async function readChunked(X, c, model, field, ids, fields, label) {
  const R = [];
  for (let i = 0; i < ids.length; i += 200) { R.push(...X.ewList(await X.ewCall(c, "GET", "/search_read/" + model, { domain: [[field, "in", ids.slice(i, i + 200)]], fields, limit: 5000 })));
    C.busy = `${label} … ${Math.min(i + 200, ids.length)}/${ids.length}`; X.rerender(); }
  return R;
}
async function loadOrders(X) {
  C.busy = "etron-Aufträge lesen …"; X.rerender();
  const c = await X.ewCfg(); if (!c) throw new Error("etron-Zugang fehlt (Einstellungen → etron-Schnittstelle).");
  { let u = String(c.url || "").trim().replace(/\/+$/, ""); const i = u.indexOf("/api/"); if (i > 0) u = u.slice(0, i); C.base = u; }
  const so = X.ewList(await X.ewCall(c, "GET", "/search_read/sale.order", { domain: [["client_order_ref", "!=", false], ["state", "in", ["sale", "done"]]], fields: ["id", "name", "client_order_ref", "date_order", "amount_total", "invoice_ids"], limit: 50000 }));
  const cm = so.map(o => ({ id: +o.id, name: String(o.name || ""), ref: (String(o.client_order_ref || "").match(CM_REF) || [])[1], date: String(o.date_order || "").slice(0, 10), amount: +o.amount_total || 0, inv: (o.invoice_ids || []).map(Number) })).filter(o => o.ref);
  // Rechnungen und Lieferungen nur zu diesen Aufträgen lesen (in Blöcken), damit nichts abgeschnitten wird
  const mv = new Map((await readChunked(X, c, "account.move", "id", [...new Set(cm.flatMap(o => o.inv))], ["id", "move_type", "state", "payment_state"], "Rechnungen lesen")).map(m => [+m.id, { type: m.move_type, state: m.state, pay: m.payment_state }]));
  const pk = new Map(); for (const p of await readChunked(X, c, "stock.picking", "sale_id", cm.map(o => o.id), ["sale_id", "state", "picking_type_code"], "Lieferungen lesen")) { const sid = Array.isArray(p.sale_id) ? +p.sale_id[0] : +p.sale_id; if (!pk.has(sid)) pk.set(sid, []); pk.get(sid).push({ state: p.state, code: p.picking_type_code }); }
  const todo = cm.map(o => ({ ...o, ...ordFlags(o, mv, pk.get(o.id)) })).filter(o => !o.ok).sort((a, b) => a.date.localeCompare(b.date));
  const ca = ostCache(); for (const o of todo) { const v = ostGet(ca, o.ref); if (v) { o.cm = v.s; o.merged = v.m || null; } }
  C.ord = todo; C.ordAll = cm.length; C.ordTrunc = so.length >= 50000;
}
async function checkOrders(X, list) {
  const ca = ostCache(), seen = new Map(); C.err = "";
  await runAll(X, list, async o => {
    if (seen.has(o.ref)) { Object.assign(o, seen.get(o.ref)); return; }
    try { const j = await cmGet(X, "order/" + o.ref); const s = String(j?.order?.state?.state || "").toLowerCase() || "?"; o.cm = s; o.merged = j?.order?.merged || null;
      // endgültige Zustände merken (spart Anfragen), „nicht gefunden“ 7 Tage; versendet/gekauft/bezahlt jedes Mal neu fragen
      if (FINAL.has(s) || s === "?") { ca[o.ref] = { s, t: Date.now(), ...(o.merged ? { m: o.merged } : {}) }; ostSave(ca); } }
    catch (e) { if ([400, 403, 404].includes(e.status)) { o.cm = "?"; ca[o.ref] = { s: "?", t: Date.now() }; ostSave(ca); }
      else { C.err = e.message || String(e); if (!e.status) C.halt = true; } } // Erweiterung/Zugang fehlt: nicht weiter durch die Liste laufen
    seen.set(o.ref, { cm: o.cm, merged: o.merged });
  }, "Cardmarket-Status");
}
// vb-v362 (Tommy, 17.12.): Cardmarket-Status für eine Liste von Bestellnummern (Abholungen → „Stornierte CM-Aufträge“).
// Nutzt dieselbe Warteschlange, Pausen und denselben Merk-Speicher wie „Offene Aufträge“. Endgültige Zustände (angekommen,
// storniert …) und „nicht gefunden“ (7 Tage) kommen aus dem Speicher, alles andere wird neu gefragt. Liest nur.
// Ergebnis: { states: Map Nummer → Status, err }. stop(): true bricht ab (Seite verlassen).
export async function cmOrderStates(X, refs, prog, stop) {
  const ca = ostCache(), states = new Map(); let err = "", asked = 0;
  if (!refs.length || (stop && stop())) return { states, err, asked };
  C.stop = false; C.halt = false;
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    if (stop && stop()) break;
    if (C.halt) { err = err || "Abgebrochen: Cardmarket lehnt weitere Anfragen ab (Zugang oder Limit). Bitte später nochmal."; break; }
    const v = ostGet(ca, ref);
    if (v && (FINAL.has(v.s) || v.s === "?")) { states.set(ref, v.s); continue; }
    if (asked) await sleep(2000);
    asked++; if (prog) prog(`Cardmarket-Status ${i + 1}/${refs.length} …`);
    try { const j = await cmGet(X, "order/" + ref); const st = String(j?.order?.state?.state || "").toLowerCase() || "?"; states.set(ref, st);
      if (FINAL.has(st) || st === "?") { ca[ref] = { s: st, t: Date.now(), ...(j?.order?.merged ? { m: j.order.merged } : {}) }; ostSave(ca); } }
    catch (e) { if ([400, 403, 404].includes(e.status)) { states.set(ref, "?"); ca[ref] = { s: "?", t: Date.now() }; ostSave(ca); }
      else { err = e.message || String(e); if (!e.status) C.halt = true; } }
  }
  return { states, err, asked };
}
function ordShown() { const L = C.ord || []; return C.ordView === "cancel" ? L.filter(o => o.cm === "cancelled") : C.ordView === "rest" ? L.filter(o => !o.cm || o.cm === "?" || !(SHIPPED.has(o.cm) || o.cm === "cancelled")) : L.filter(o => SHIPPED.has(o.cm)); }
function ordHtml(X) {
  const esc = X.esc, L = C.ord, ext = X.extVer(), extLow = ext && ext !== "true" && verLess(ext, "1.52");
  const intro = `<div class="note">Hier stehen etron-Aufträge mit Cardmarket-Bestellnummer in der Kundenreferenz, bei denen <b>Rechnung, Zahlung oder validierte Lieferung fehlen</b>, obwohl Cardmarket die Bestellung schon als versendet, angekommen oder storniert führt. Ab „versendet“ braucht jeder Auftrag Rechnung und validierte Lieferung. Bitte den Auftrag über den Link öffnen und mit Hermes abschließen. Die App ändert hier nichts. Auf Cardmarket noch offene Bestellungen (gekauft/bezahlt) werden ausgelassen.</div>`;
  if (!L) return intro + `<div class="row" style="gap:6px;margin:6px 0"><button class="sm pri" id="cm-ordload" ${C.busy ? "disabled" : ""}>Offene Aufträge aus etron laden</button></div>${C.ordErr ? `<div class="note bad">${esc(C.ordErr)}</div>` : ""}`;
  const n = s => L.filter(s).length, unk = L.filter(o => !o.cm);
  const tick = v => v ? `<span style="color:var(--ok)">✓</span>` : `<span class="bad">✗ fehlt</span>`;
  const S = ordShown();
  return intro + `<div class="row" style="gap:8px;margin:6px 0;flex-wrap:wrap"><button class="sm" id="cm-ordload" ${C.busy ? "disabled" : ""}>↻ Neu aus etron laden</button>
    <button class="sm pri" id="cm-ordchk" ${C.busy || !unk.length || extLow ? "disabled" : ""} ${extLow ? `title="Braucht Chrome-Erweiterung 1.52"` : ""}>Cardmarket-Status abfragen (${unk.length})</button>
    <label class="row" style="gap:4px"><input type="radio" name="cm-ov" value="ship" ${C.ordView === "ship" ? "checked" : ""}> versendet/angekommen (${n(o => SHIPPED.has(o.cm))})</label>
    <label class="row" style="gap:4px"><input type="radio" name="cm-ov" value="cancel" ${C.ordView === "cancel" ? "checked" : ""}> auf Cardmarket storniert (${n(o => o.cm === "cancelled")})</label>
    <label class="row" style="gap:4px"><input type="radio" name="cm-ov" value="rest" ${C.ordView === "rest" ? "checked" : ""}> noch offen / ungeprüft / nicht gefunden (${n(o => !o.cm || o.cm === "?" || !(SHIPPED.has(o.cm) || o.cm === "cancelled"))})</label></div>
    ${C.ordErr ? `<div class="note bad">${esc(C.ordErr)}</div>` : ""}${C.ordTrunc ? `<div class="note bad">Sehr viele Einträge: die Liste kann unvollständig sein.</div>` : ""}
    <p class="muted" style="font-size:.85em">${C.ordAll} etron-Aufträge mit Cardmarket-Nummer, davon ${L.length} unvollständig. Eine Cardmarket-Anfrage pro Auftrag (nacheinander, ca. 2 s Abstand); angekommene, stornierte und nicht gefundene merkt sich die App.${extLow ? ` <span class="bad">Für den Cardmarket-Status braucht es die Chrome-Erweiterung 1.52 (siehe Hinweis oben).</span>` : ""}</p>
    <div class="tablebox"><table><thead><tr><th>etron-Auftrag</th><th>Cardmarket-Nr.</th><th>Datum</th><th>Betrag</th><th>Cardmarket</th><th>Rechnung</th><th>Bezahlt</th><th>Lieferung validiert</th></tr></thead><tbody>${S.slice(0, 500).map(o => `<tr>
      <td>${C.base ? `<a href="${esc(C.base)}/web#id=${o.id}&model=sale.order&view_type=form" target="_blank" rel="noopener">${esc(o.name)}</a>` : esc(o.name)}</td><td class="mono">${esc(o.ref)}</td><td>${esc(o.date.split("-").reverse().join("."))}</td><td>${eur(o.amount)}</td>
      <td>${o.cm ? esc(CM_STATE_DE[o.cm] || o.cm) + (o.merged ? ` (zusammengelegt mit ${esc(o.merged)})` : "") : `<span class="muted">ungeprüft</span>`}</td><td>${tick(o.rech)}</td><td>${o.rech ? tick(o.bez) : "–"}</td><td>${o.noPick ? `<span class="bad">✗ keine Lieferung</span>` : tick(o.lief)}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">${unk.length && C.ordView === "ship" ? "Bitte zuerst den Cardmarket-Status abfragen." : "Keine."}</td></tr>`}</tbody></table></div>${S.length > 500 ? `<p class="muted">${S.length - 500} weitere.</p>` : ""}`;
}

// ---------- Seite
export function renderCardmarket(app, X) {
  const { esc } = X;
  if (!X.etronOn()) { app.innerHTML = `<div class="panel"><h1>Cardmarket</h1><p class="bad">Die Chrome-Erweiterung für etron wurde nicht gefunden.</p><p class="muted">Einstellungen → etron-Schnittstelle zeigt, was fehlt.</p></div>`; X.extCheck().then(v => v && X.rerender()); return; }
  // Hinweis mit Download, sobald die installierte Erweiterung älter ist als die aktuelle (EXT_NEED); unter 1.50 geht die Seite gar nicht
  const ext = X.extVer(), extOld = ext && ext !== "true" && verLess(ext, EXT_NEED), extDead = extOld && verLess(ext, "1.50");
  if (C.key === null && !C.keyErr && !C.keyBusy) { C.keyBusy = true; cmKey(X).then(() => { C.keyBusy = false; }, e => { C.keyBusy = false; C.keyErr = e.message || String(e); X.rerender(); }); }
  if (!C.cats && !C.catBusy && !C.catErr) { C.catBusy = true; loadCats(X).catch(e => { C.catErr = "Kategorien nicht ladbar: " + (e.message || e); }).finally(() => { C.catBusy = false; X.rerender(); }); }
  const boss = X.isBoss();
  const rows = C.rows || []; const q = C.q.trim().toLowerCase();
  const match = r => !q || r.name.toLowerCase().includes(q) || r.link.toLowerCase().includes(q) || String(r.code).toLowerCase().includes(q);
  const st = r => C.sugg[r.id]?.check;
  const todo = r => r.kind !== "name" || (st(r) && st(r).state !== "magic");
  const L = rows.filter(r => (C.only === "all" || todo(r)) && match(r)).sort((a, b) => (a.kind === "name") - (b.kind === "name") || b.qty - a.qty);
  const P = rows.filter(r => r.kind === "name" && match(r)).filter(r => C.pOnly === "all" || (C.pOnly === "over" && C.sales && C.sales.get(r.id)?.over) || (C.pOnly === "bad" && /zu teuer|zu günstig/.test(C.price[r.id]?.v?.status || "")))
    .sort((a, b) => b.qty * b.vk - a.qty * a.vk);
  const nTodo = rows.filter(todo).length;
  const head = `<h1>Cardmarket</h1><p class="sub">Hersteller-Link für die Cardmarket-Synchronisation prüfen und Preise mit gewerblichen Händlern aus Österreich und Deutschland vergleichen. Die App liest bei Cardmarket nur (Ausnahme: „Falsche Listungen löschen“ und „Nicht verknüpft“), Preise ändert nur etron.</p>
    ${extOld ? `<div class="note${extDead ? " bad" : ""}">${extDead ? "Für diese Seite braucht die Chrome-Erweiterung mindestens Version 1.50" : `Neue Chrome-Erweiterung ${EXT_NEED} verfügbar (Anfragezähler, Status der Cardmarket-Bestellungen)`} (jetzt: ${esc(ext)}). <a href="download/erweiterung-${EXT_NEED}.zip">ZIP herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>` : ""}
    ${C.keyErr ? `<div class="note bad">${esc(C.keyErr)} <details><summary>So legst du die Datei an</summary><p>Im Dropbox-Ordner der App eine Datei <span class="mono">${CM_FILE}</span> mit diesem Inhalt anlegen (Werte aus Cardmarket → Konto → API-Einstellungen, App „Horn of Greed“):</p><pre class="mono">{
  "appToken": "…",
  "appSecret": "…",
  "accessToken": "…",
  "accessSecret": "…"
}</pre><p class="muted">Die Werte nie in einen Chat oder ins Repository kopieren.</p><button class="sm" id="cm-key">Erneut prüfen</button></details></div>` : ""}
    ${catsHtml(X)}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0"><button class="sm ${C.tab === "link" ? "pri" : ""}" data-cmtab="link">Hersteller-Link${C.rows ? ` (${nTodo})` : ""}</button><button class="sm ${C.tab === "price" ? "pri" : ""}" data-cmtab="price">Preisabgleich</button><button class="sm ${C.tab === "neg" ? "pri" : ""}" data-cmtab="neg">Negativer Bestand${C.rows ? ` (${C.neg.length})` : ""}</button><button class="sm ${C.tab === "ord" ? "pri" : ""}" data-cmtab="ord">Offene Aufträge${C.ord ? ` (${ordShown().length})` : ""}</button>${boss ? `<button class="sm ${C.tab === "del" ? "pri" : ""}" data-cmtab="del">Falsche Listungen löschen</button><button class="sm ${C.tab === "unl" ? "pri" : ""}" data-cmtab="unl">Nicht verknüpft</button>` : ""}
      <button class="sm" id="cm-load" ${C.busy ? "disabled" : ""}>${C.rows ? "↻ Neu aus etron laden" : "Artikel aus etron laden"}</button>
      <input id="cm-q" placeholder="Suchen (Name, Hersteller-Link, Art.-Nr.)" value="${esc(C.q)}" style="min-width:260px">
      ${C.busy ? `<span class="muted">${esc(C.busy)}</span> <button class="sm" id="cm-stop">Stopp</button>` : ""}</div>
    ${C.err ? `<div class="note bad">${esc(C.err)}</div>` : ""}${C.loadErr ? `<div class="note bad">${esc(C.loadErr)}</div>` : ""}
    ${C.trunc ? `<div class="note bad">Mehr als 8000 lagernde Artikel: die Liste ist unvollständig.</div>` : ""}${C.field ? `<p class="muted" style="font-size:.85em">etron-Feld: „${esc(C.field.label)}“ (<span class="mono">${esc(C.field.name)}</span>) · ${rows.length} lagernde Artikel · Cardmarket-Anfragen in dieser Sitzung: ${C.calls}, heute von der App: ${callsToday()}${C.limit ? ` · <b>laut Cardmarket heute ${C.limit.n ?? "?"} von ${C.limit.m ?? "?"}</b> (ganzes Konto inkl. Sync-Software, Stand ${esc(C.limit.at)})` : " (Limit 30.000/Tag, geteilt mit der Sync-Software)"} <button class="sm" id="cm-limit" ${C.busy || C.limitBusy ? "disabled" : ""} title="Eine Konto-Anfrage (keine Marktplatz-Anfrage); braucht Erweiterung 1.51">Zähler abfragen</button>${C.limitErr ? ` <span class="bad">${esc(C.limitErr)}</span>` : ""}</p>` : ""}`;
  let body = "";
  if (C.tab === "ord") body = ordHtml(X);
  else if (C.tab === "del") body = delHtml(X, DEL_ENV);
  else if (C.tab === "unl") body = unlHtml(X, DEL_ENV);
  else if (!C.rows) body = `<p class="muted">Lädt alle lagernden Artikel (Bestand &gt; 0) mit Hersteller-Link, VK und EK aus etron.</p>`;
  else if (C.tab === "link") body = `<div class="note">Die Sync-Software findet ein Produkt nur, wenn der Name exakt dem Cardmarket-Namen entspricht. Die Cardmarket-Suche ohne Spielangabe sucht nur im Magic-Katalog: Produkte, die es nur bei Yu-Gi-Oh, Pokémon, FaB usw. gibt (z. B. „60 Small Dragon Shield …“), findet sie vermutlich nicht. Mit „Prüfen“ siehst du, ob Cardmarket den Namen in Magic (bzw. im Spiel aus dem Artikelnamen) kennt; „in allen Spielen prüfen“ sucht überall.<br>Auf jeder Cardmarket-Produktseite gibt es außerdem unten rechts den Knopf „📋 Name kopieren“ (Erweiterung 1.49).</div>
    <div class="row" style="gap:8px;margin:6px 0"><label class="row" style="gap:4px"><input type="radio" name="cm-only" value="todo" ${C.only === "todo" ? "checked" : ""}> nur zu erledigen (leer, Link, nicht gefunden)</label><label class="row" style="gap:4px"><input type="radio" name="cm-only" value="all" ${C.only === "all" ? "checked" : ""}> alle lagernden</label>
      <button class="sm" id="cm-chkall" ${C.busy ? "disabled" : ""}>Alle eingetragenen Namen prüfen (${rows.filter(r => r.kind === "name" && !st(r) && match(r)).length})</button></div>
    <div class="tablebox"><table><thead><tr><th>Artikel</th><th>Bestand</th><th>Hersteller-Link</th><th>Cardmarket</th></tr></thead><tbody>${L.slice(0, 300).map(r => linkRow(r, X)).join("") || `<tr><td colspan="4" class="muted">Nichts zu erledigen.</td></tr>`}</tbody></table></div>${L.length > 300 ? `<p class="muted">${L.length - 300} weitere, bitte Suche nutzen.</p>` : ""}`;
  else if (C.tab === "neg") body = `<p>Diese Artikel haben in etron einen negativen Bestand. Die Sync-Software stellt sie nicht ein; bitte den Bestand in etron korrigieren.</p><div class="tablebox"><table><thead><tr><th>Artikel</th><th>Bestand</th><th>Hersteller-Link</th></tr></thead><tbody>${C.neg.filter(r => !q || r.name.toLowerCase().includes(q)).map(r => `<tr><td>${esc(r.name)}</td><td class="bad">${r.qty}</td><td class="muted">${esc(r.link || "–")}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">Keine.</td></tr>`}</tbody></table></div>`;
  else body = `<div class="note">Verglichen wird mit <b>gewerblichen Händlern aus Österreich und Deutschland</b> (Private zählen nicht), bei „;DE“/„;EN“ nur Angebote in dieser Sprache, ohne Versandkosten. Ziel: unter den Top 3. Der Vorschlag ist auf ,50 bzw. ganze Euro abgerundet. EK wird mit MwSt. verglichen.${boss ? "" : " Preise in etron ändern kann nur Tommy (angemeldet mit PIN)."}</div>
    <div class="row" style="gap:8px;margin:6px 0;flex-wrap:wrap"><label class="row" style="gap:4px"><input type="radio" name="cm-pon" value="all" ${C.pOnly === "all" ? "checked" : ""}> alle mit Namen (${rows.filter(r => r.kind === "name").length})</label>
      <label class="row" style="gap:4px"><input type="radio" name="cm-pon" value="over" ${C.pOnly === "over" ? "checked" : ""} ${C.sales ? "" : "disabled"}> nur Überbestand${C.sales ? ` (${rows.filter(r => r.kind === "name" && C.sales.get(r.id)?.over).length})` : ""}</label>
      <label class="row" style="gap:4px"><input type="radio" name="cm-pon" value="bad" ${C.pOnly === "bad" ? "checked" : ""}> nur zu teuer / zu günstig</label>
      <button class="sm" id="cm-sales" ${C.busy ? "disabled" : ""}>${C.sales ? "↻ Verkäufe neu lesen" : "Verkäufe lesen (für Überbestand)"}</button>
      <button class="sm pri" id="cm-pall" ${C.busy ? "disabled" : ""}>Preise der Liste prüfen (${P.filter(r => !C.price[r.id]).length})</button></div>
    ${C.salesErr ? `<div class="note bad">${esc(C.salesErr)}</div>` : ""}
    <p class="muted" style="font-size:.85em">Überbestand = in den letzten 3 Monaten weniger verkauft als im Schnitt pro Quartal der letzten 12 Monate (bei jüngeren Artikeln seit dem ersten Verkauf), oder lagernd ohne Verkauf in 12 Monaten.</p>
    <div class="tablebox"><table><thead><tr><th>Artikel</th><th>Bestand</th><th>Verkauft 3 / 12 Mon.</th><th>EK</th><th>Unser VK</th><th>Top 3 (AT/DE)</th><th>Rang</th><th>Vorschlag</th></tr></thead><tbody>${P.slice(0, 300).map(r => priceRow(r, X, boss)).join("") || `<tr><td colspan="8" class="muted">Keine Artikel.</td></tr>`}</tbody></table></div>${P.length > 300 ? `<p class="muted">${P.length - 300} weitere, bitte Suche oder Filter nutzen.</p>` : ""}`;
  app.innerHTML = `<div class="panel">${head}${body}</div>`;
  bind(app, X);
}

function chkHtml(r, X) {
  const s = X.esc, c = C.sugg[r.id]?.check; if (!c) return "";
  if (c.state === "err") return `<span class="bad">${s(c.msg)}</span>`;
  if (c.state === "magic") return `<span class="ok">✓ Magic</span>${c.games.length > 1 ? ` <span class="muted">(auch ${s(c.games.filter(g => g !== "Magic").join(", "))})</span>` : ""}`;
  if (c.state === "amb") return `<span class="bad">mehrdeutig: ${c.n} Produkte mit diesem Namen</span>`;
  if (c.state === "other") return `<span class="bad">nicht in Magic, aber bei ${s(c.games.join(", "))}</span> <span class="muted">– die Sync-Software sucht vermutlich nur in Magic</span>`;
  return c.all ? `<span class="bad">in keinem Spiel gefunden</span>` : `<span class="bad">nicht in Magic${gameHint(r.name) || gameHint(r.link) ? " und im Spiel aus dem Namen" : ""} gefunden</span> <button class="sm" data-cmchkall="${r.id}" ${C.busy ? "disabled" : ""} title="bis zu ca. 20 Anfragen">in allen Spielen prüfen</button> <span class="muted">– die Sync-Software sucht vermutlich nur in Magic</span>`;
}
function linkRow(r, X) {
  const s = X.esc, g = C.sugg[r.id] || {}, cur = C.edit[r.id] ?? (r.kind === "name" ? r.link : ""), p = parseCmName(cur), lang = C.lang[r.id] ?? p.lang;
  const sug = (g.hits || []).slice(0, 12).map((h, i) => `<button type="button" class="sm" data-cmpick="${r.id}:${i}" title="${s(h.cat + (h.exp ? " · " + h.exp : ""))}">${s(h.name)} <span class="muted">${s(h.game)}${h.cat ? " · " + s(h.cat) : ""}</span></button>`).join(" ");
  return `<tr><td>${s(r.name)}${r.code ? ` <span class="muted mono">${s(r.code)}</span>` : ""}</td><td>${r.qty}</td>
    <td>${r.kind === "leer" ? `<span class="bad">leer</span>` : r.kind === "link" ? `<span class="bad">Link statt Name:</span> <span class="muted" style="word-break:break-all">${s(r.link.slice(0, 90))}</span>` : s(r.link)} ${chkHtml(r, X)}</td>
    <td style="min-width:340px"><div class="row" style="gap:4px;flex-wrap:wrap"><input id="cm-in-${r.id}" data-cmin="${r.id}" value="${s(p.name)}" placeholder="Cardmarket-Name" style="min-width:240px">
      <select data-cmlang="${r.id}"><option value="">ohne Sprache</option>${["DE", "EN", "FR", "IT", "ES", "JP"].map(l => `<option ${lang === l ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="sm" data-cmsug="${r.id}" ${C.busy ? "disabled" : ""}>Vorschläge</button><button class="sm" data-cmsugall="${r.id}" ${C.busy ? "disabled" : ""} title="Sucht in allen Spielen: bis zu ca. 20 Anfragen">… in allen Spielen</button>${r.kind === "name" ? ` <button class="sm" data-cmchk="${r.id}" ${C.busy ? "disabled" : ""}>Prüfen</button>` : ""}
      <a class="sm" target="_blank" rel="noopener" href="https://www.cardmarket.com/en/Magic/Products/Search?searchString=${encodeURIComponent(p.name || r.name)}">🔎 Cardmarket</a>
      <button class="sm pri" data-cmsave="${r.id}">In etron speichern</button></div>
      ${g.busy ? `<div class="muted">${s(g.busy)}</div>` : ""}${g.err ? `<div class="bad">${s(g.err)}</div>` : ""}${g.saved ? `<div class="ok">✓ gespeichert</div>` : ""}${g.hits && !g.hits.length ? `<div class="muted">Keine Vorschläge gefunden.</div>` : ""}${sug ? `<div style="margin-top:4px">${sug}</div>` : ""}</td></tr>`;
}
function priceRow(r, X, boss) {
  const s = X.esc, x = C.price[r.id] || {}, v = x.v, sa = C.sales && C.sales.get(r.id), ekG = r.ek * (1 + r.vat), p = parseCmName(r.link);
  const cls = v ? (v.status === "zu teuer" ? "bad" : v.status === "zu günstig" ? "" : "ok") : "";
  const conf = C.confirm && C.confirm.id === r.id;
  return `<tr><td>${s(r.name)}<div class="muted" style="font-size:.85em">${s(p.name)}${p.lang ? " · " + s(LANG_NAME[p.idLanguage] || p.lang) : " · alle Sprachen"}${r.net ? ` · <span class="bad">VK in etron netto, hier brutto gerechnet</span>` : ""}${x.web ? ` · <a target="_blank" rel="noopener" href="https://www.cardmarket.com${s(x.web)}">Cardmarket ↗</a>` : ""}${x.game && x.game !== "Magic" ? ` · ${s(x.game)}` : ""}</div></td>
    <td>${r.qty}</td><td>${sa ? `${sa.s3} / ${sa.s12}${sa.over ? ` <span class="pill s-Warteliste" title="Schnitt pro Quartal: ${sa.avgQ}">Überbestand</span>` : ""}` : `<span class="muted">–</span>`}</td>
    <td>${r.ek > 0 ? eur(r.ek) + ` <span class="muted" style="font-size:.8em">(${eur(ekG)} brutto)</span>` : "–"}</td><td><b>${eur(r.vk)}</b></td>
    <td>${x.busy ? `<span class="muted">${s(x.busy)}</span>` : x.err ? `<span class="bad">${s(x.err)}</span>` : v ? (v.top.length ? v.top.map(c => `${eur(c.price)} <span class="muted" style="font-size:.8em">${s(c.seller)}${c.country ? " " + s(c.country) : ""}</span>`).join("<br>") : `<span class="muted">keine Händler</span>`) : `<button class="sm" data-cmp="${r.id}" ${C.busy ? "disabled" : ""}>Prüfen</button>`}</td>
    <td>${v && v.rank ? `<span class="${cls}">${v.rank}. von ${v.n + 1}</span><br><span class="${cls}" style="font-size:.85em">${s(v.status)}${v.diff ? ` (${v.diff > 0 ? "+" : ""}${eur(v.diff)})` : ""}</span>` : v ? `<span class="muted">${s(v.status)}</span>` : ""}</td>
    <td>${v && v.proposal != null ? `<b>${eur(v.proposal)}</b>${v.underEk ? `<div class="bad" style="font-size:.85em">⚠ ${eur(ekG - v.proposal)} unter EK (brutto)</div>` : ""}
      ${boss && (r.net || r.noTax) ? `<div class="muted" style="font-size:.85em">VK setzen hier gesperrt: ${r.net ? "Steuer im Artikel ist „exkl.“ (VK netto)" : "keine Steuer im Artikel"}. Bitte in etron prüfen.</div>`
        : boss && Math.abs(v.proposal - r.vk) > 0.004 ? (conf ? `<div class="row" style="gap:4px;margin-top:4px;flex-wrap:wrap"><span class="${C.confirm.price < ekG - 1e-9 ? "bad" : ""}" style="font-size:.85em">VK ${eur(r.vk)} → ${eur(C.confirm.price)}${C.confirm.price < ekG - 1e-9 ? ` (${eur(ekG - C.confirm.price)} unter EK!)` : ""}?</span><input id="cm-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="PIN" style="width:70px"><button class="sm pri" data-cmvkok="${r.id}">Ja, setzen</button><button class="sm" data-cmvkno="1">Abbrechen</button></div>`
        : `<div class="row" style="gap:4px;margin-top:4px"><input id="cm-vk-${r.id}" data-cmvkin="${r.id}" value="${s(C.vkIn[r.id] ?? v.proposal.toFixed(2).replace(".", ","))}" style="width:70px"><button class="sm" data-cmvk="${r.id}">etron-VK setzen</button></div>`) : ""}` : x.set ? `<span class="ok">✓ VK ${eur(x.set)} gesetzt</span>` : ""}</td></tr>`;
}

async function checkName(X, r) {
  const g = C.sugg[r.id] = { ...(C.sugg[r.id] || {}), busy: "prüfe …", err: "" }; X.rerender();
  // Magic zuerst, beim ersten Spiel mit Treffer aufhören (spart Anfragen; der Zugang ist mit der Sync-Software geteilt)
  try { const { name } = parseCmName(r.link); const allG = !!r.chkAll; r.chkAll = false; const hits = await findExact(X, name, false, gameHint(r.name) ? r.name : name, allG); const gs = [...new Set(hits.map(h => h.game))];
    g.check = !hits.length ? { state: "none", all: allG } : hits.some(h => h.gid === 1) ? { state: "magic", games: gs } : { state: "other", games: gs };
    const v = pidFromHits(name, hits); if (v && v.amb) g.check = { state: "amb", n: v.amb, games: gs };
  } catch (e) { g.check = { state: "err", msg: e.message || String(e) }; }
  g.busy = ""; X.rerender();
}
export const searchTerm = n => String(n || "").replace(/^\s*\[[^\]]*\]\s*/, "").replace(/^\s*(PKM|MTG|OPCG|OP|YGO|FAB|LOR|SWU|DBS|RB)(?=[-–:|\s\d]|$)\s*[-–:|]?\s*([A-Z]{0,4}-?\d{1,3}(\.\d)?[a-z]?\b\s*[-–:|]?\s*)?/, "").replace(/\s*[-–(]\s*(EN|DE|ENG|GER|DEU|JP|FR|IT|ES)\s*\)?\s*$/i, "").replace(/\b(MTG|Magic:? the Gathering|Pokémon TCG|Pokemon TCG)\b\s*[-–:|]?/gi, "").replace(/\s+/g, " ").trim();
async function suggest(X, r) {
  const g = C.sugg[r.id] = { ...(C.sugg[r.id] || {}), busy: "suche bei Cardmarket …", err: "", hits: null, saved: false }; X.rerender();
  // nur Magic + das am Namen erkannte Spiel (spart Anfragen); „in allen Spielen“ auf Knopfdruck. Deutscher etron-Name → auch deutsch suchen.
  const allG = !!r.allG; r.allG = false;
  try { const typed = parseCmName(C.edit[r.id] ?? "").name; let q = typed || searchTerm(r.name); const de = !typed && /[-–(]\s*(DE|GER|DEU)\s*\)?\s*$/i.test(r.name);
    let hits = await findLoose(X, q, r.name, allG);
    if (!hits.length && de) hits = await findLoose(X, q, r.name, allG, 3);
    if (!hits.length) { const short = q.split(" ").slice(0, 3).join(" "); if (short !== q) { hits = await findLoose(X, short, r.name, allG, 1); if (!hits.length && de) hits = await findLoose(X, short, r.name, allG, 3); } }
    hits.sort((a, b) => (a.gid === 1 ? 0 : 1) - (b.gid === 1 ? 0 : 1)); g.hits = hits;
  } catch (e) { g.err = e.message || String(e); }
  g.busy = ""; X.rerender();
}
async function saveLink(X, r, app) {
  const g = C.sugg[r.id] = { ...(C.sugg[r.id] || {}), err: "", saved: false };
  const name = String(app.querySelector(`[data-cmin="${r.id}"]`)?.value || "").replace(/\s+/g, " ").trim(), lang = app.querySelector(`[data-cmlang="${r.id}"]`)?.value || "";
  if (!name) { g.err = "Bitte einen Cardmarket-Namen eintragen."; X.rerender(); return; }
  if (/^(https?:\/\/|www\.)/i.test(name)) { g.err = "Bitte den Namen eintragen, keinen Link."; X.rerender(); return; }
  const val = name + (lang ? ";" + lang : "");
  try { const c = await X.ewCfg(); const f = await linkField(X, c);
    await X.ewCall(c, "POST", "/call/product.template/write", null, { ids: [r.tmpl], args: [{ [f.name]: val }], kwargs: {} });
    X.dlog("INFO", `Cardmarket: Hersteller-Link gesetzt, Vorlage ${r.tmpl}: ${val}`);
    r.link = val; r.kind = linkKind(val); delete C.edit[r.id]; delete C.lang[r.id]; delete C.price[r.id]; g.saved = true; g.check = null; g.hits = null; X.toast("Hersteller-Link gespeichert");
  } catch (e) { g.err = e.message || String(e); }
  X.rerender();
}
async function checkPrice(X, r) {
  const x = C.price[r.id] = { busy: "lese Angebote …" }; X.rerender();
  try { const p = parseCmName(r.link); const pid = await productId(X, p.name, r.name);
    if (!pid) { x.err = "Produkt auf Cardmarket nicht gefunden (Name prüfen)"; return; }
    if (pid.amb) { x.err = `Mehrdeutig: ${pid.amb} Produkte mit diesem Namen bei ${pid.game}. Kein Vergleich.`; return; }
    x.web = /^\/[A-Za-z]/.test(pid.web || "") ? pid.web : ""; x.game = pid.game; const own = await ownUser(X); const all = [];
    for (const [cid] of COUNTRIES) { let start = 0;
      for (let page = 0; page < 3; page++) { const j = await cmGet(X, "articles/" + pid.id, { userType: "commercial", sellerCountry: cid, idLanguage: p.idLanguage || undefined, start, maxResults: 100 });
        const a = arr(j, "article"); all.push(...a); if (a.length < 100) break; start += 100; } }
    x.v = priceVerdict(r.vk, competitors(all, own), r.ek * (1 + r.vat));
  } catch (e) { x.err = e.message || String(e); }
  finally { x.busy = ""; X.rerender(); }
}
// VK in etron schreiben: vorher frisch lesen (geänderter Preis → Abbruch), danach interne Notiz. Wirft bei Fehlern.
export async function writeVk(X, r, price, why) {
  if (!X.isBoss()) throw new Error("Nur Tommy (mit PIN angemeldet) kann Preise ändern.");
  if (r.net || r.noTax) throw new Error("VK setzen gesperrt: Steuer im Artikel prüfen.");
  if (!(price > 0)) throw new Error("Preis fehlt oder ist ungültig.");
  const c = await X.ewCfg(), t = X.ewList(await X.ewCall(c, "GET", "/search_read/product.template", { domain: [["id", "=", r.tmpl]], fields: ["id", "list_price"], limit: 1 }))[0];
  if (!t) throw new Error("Artikel in etron nicht gefunden");
  const old = +t.list_price || 0; if (Math.abs(old - r.vk) > 0.004) { r.vk = old; throw new Error(`Der VK wurde inzwischen in etron geändert (jetzt ${eur(old)}). Bitte neu prüfen.`); }
  await X.ewCall(c, "POST", "/call/product.template/write", null, { ids: [r.tmpl], args: [{ list_price: price }], kwargs: {} });
  const who = X.staffName();
  try { await X.ewCall(c, "POST", "/call/product.template/message_post", null, { ids: [r.tmpl], args: [], kwargs: { body: `VK geändert von ${eur(old)} auf ${eur(price)} (${why})${who ? " – " + who : ""}`, message_type: "comment", subtype_xmlid: "mail.mt_note" } }); }
  catch (e) { X.dlog("WARN", "Cardmarket: Notiz zum VK nicht gespeichert: " + (e.message || e)); }
  X.dlog("INFO", `Cardmarket: VK Vorlage ${r.tmpl} ${old} → ${price}`); r.vk = price;
}
async function setVk(X, r, price) {
  const x = C.price[r.id] || (C.price[r.id] = {}); C.confirm = null;
  if (!X.isBoss()) { X.toast("Nur Tommy (mit PIN angemeldet) kann Preise ändern."); X.rerender(); return; }
  if (r.net || r.noTax) { X.toast("VK setzen gesperrt: Steuer im Artikel prüfen."); X.rerender(); return; }
  try { const ek = r.ek * (1 + r.vat), top = (x.v?.top || []).map(c => eur(c.price)).join(" / ");
    await writeVk(X, r, price, `Cardmarket-Preisabgleich${top ? ", Top 3 AT/DE: " + top : ""}${price < ek ? ", unter EK" : ""}`);
    x.set = price; x.v = null; X.toast("VK in etron gesetzt. Die Sync-Software überträgt ihn zu Cardmarket.");
  } catch (e) { x.err = e.message || String(e); }
  X.rerender();
}
async function runAll(X, list, fn, label) {
  C.stop = false; C.halt = false; C.err = "";
  for (let i = 0; i < list.length; i++) { if (C.stop || !X.isPage()) break; if (C.halt) { C.err = "Abgebrochen: Cardmarket lehnt weitere Anfragen ab (Zugang oder Limit). Der Zugang ist mit der Sync-Software geteilt, bitte später nochmal."; break; } C.busy = `${label} ${i + 1}/${list.length}`; X.rerender(); await fn(list[i]); if (i < list.length - 1) await sleep(2000); }
  C.busy = ""; X.rerender();
}

function bind(app, X) {
  const q = s => app.querySelector(s), all = s => app.querySelectorAll(s), row = id => (C.rows || []).find(r => r.id === +id);
  if (C.tab === "del") bindDel(app, X, DEL_ENV);
  if (C.tab === "unl") bindUnl(app, X, DEL_ENV);
  app.querySelectorAll("[data-cmtab]").forEach(b => b.onclick = () => { C.tab = b.dataset.cmtab; X.rerender(); });
  const qi = q("#cm-q"); if (qi) qi.oninput = () => { C.q = qi.value; clearTimeout(C.qt); C.qt = setTimeout(() => { X.rerender(); const el = document.getElementById("cm-q"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250); };
  const ld = q("#cm-load"); if (ld) ld.onclick = async () => { C.busy = "Artikel aus etron laden …"; C.loadErr = ""; X.rerender();
    try { await loadRows(X); C.sales = null; C.price = {}; } catch (e) { C.loadErr = e.message || String(e); } C.busy = ""; X.rerender(); };
  const lb = q("#cm-limit"); if (lb) lb.onclick = async () => { if (C.limitBusy) return; C.limitErr = ""; C.limitBusy = true; X.rerender();
    try { const j = await cmGet(X, "account"); if (j?.account?.username) C.own = String(j.account.username); if (!C.limit) C.limitErr = !C.hdrSeen ? "Für den Zähler bitte Erweiterung 1.51 einspielen." : "Cardmarket hat keinen Zähler mitgeschickt."; }
    catch (e) { C.limitErr = e.message || String(e); } finally { C.limitBusy = false; } X.rerender(); };
  const cd = app.querySelector("details.cm-cats"); if (cd) cd.ontoggle = () => { C.catOpen = cd.open; };
  const box = q("#cm-catbox"); if (box && C.catScroll) box.scrollTop = C.catScroll;
  all("[data-cmcat]").forEach(i => i.onchange = () => { const id = +i.dataset.cmcat; if (i.checked) C.catSel.add(id); else C.catSel.delete(id); C.catOpen = true; C.catScroll = q("#cm-catbox")?.scrollTop || 0; X.rerender(); });
  const cr = q("#cm-catretry"); if (cr) cr.onclick = () => { C.catErr = ""; X.rerender(); };
  const cn = q("#cm-catnone"); if (cn) cn.onclick = () => { C.catSel = new Set(); C.catOpen = true; X.rerender(); };
  const cs = q("#cm-catsave"); if (cs) cs.onclick = async () => { cs.disabled = true; const ids = [...C.catSel].sort((a, b) => a - b);
    const ok = await X.writeConfig("cardmarket", { ...(X.config()?.cardmarket || {}), cats: ids }); if (ok) { C.catDefault = false; X.toast("Kategorien gespeichert. Bitte „Neu aus etron laden“."); } X.rerender(); };
  const sp = q("#cm-stop"); if (sp) sp.onclick = () => { C.stop = true; };
  const ol = q("#cm-ordload"); if (ol) ol.onclick = async () => { if (C.busy) return; C.ordErr = ""; try { await loadOrders(X); } catch (e) { C.ordErr = "etron-Aufträge nicht lesbar: " + (e.message || e); } C.busy = ""; X.rerender(); };
  const oc = q("#cm-ordchk"); if (oc) oc.onclick = () => checkOrders(X, (C.ord || []).filter(o => !o.cm));
  all('input[name="cm-ov"]').forEach(i => i.onchange = () => { C.ordView = i.value; X.rerender(); });
  const kb = q("#cm-key"); if (kb) kb.onclick = () => { C.keyErr = ""; C.key = null; cmKey(X, true).then(() => X.rerender(), e => { C.keyErr = e.message || String(e); X.rerender(); }); };
  all('input[name="cm-only"]').forEach(i => i.onchange = () => { C.only = i.value; X.rerender(); });
  all('input[name="cm-pon"]').forEach(i => i.onchange = () => { C.pOnly = i.value; X.rerender(); });
  all("[data-cmin]").forEach(i => i.oninput = () => { C.edit[i.dataset.cmin] = i.value; });
  all("[data-cmlang]").forEach(i => i.onchange = () => { C.lang[i.dataset.cmlang] = i.value; });
  all("[data-cmvkin]").forEach(i => i.oninput = () => { C.vkIn[i.dataset.cmvkin] = i.value; });
  all("[data-cmsug]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmsug); if (r) suggest(X, r); });
  all("[data-cmchkall]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmchkall); if (r) { r.chkAll = true; checkName(X, r); } });
  all("[data-cmsugall]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmsugall); if (r) { r.allG = true; suggest(X, r); } });
  all("[data-cmchk]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmchk); if (r) checkName(X, r); });
  all("[data-cmsave]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmsave); if (r) saveLink(X, r, app); });
  all("[data-cmpick]").forEach(b => b.onclick = () => { const [id, i] = b.dataset.cmpick.split(":"); const h = C.sugg[id]?.hits?.[+i]; if (!h) return; C.edit[id] = h.name; const el = q(`[data-cmin="${id}"]`); if (el) el.value = h.name;
    if (h.gid !== 1) X.toast(`Achtung: „${h.game}“-Produkt. Die Sync-Software findet vermutlich nur Magic-Produkte.`); });
  const ca = q("#cm-chkall"); if (ca) ca.onclick = () => { const list = (C.rows || []).filter(r => r.kind === "name" && !C.sugg[r.id]?.check && (!C.q || r.name.toLowerCase().includes(C.q.toLowerCase()) || r.link.toLowerCase().includes(C.q.toLowerCase())));
    runAll(X, list, r => checkName(X, r), "Namen prüfen"); };
  all("[data-cmp]").forEach(b => b.onclick = () => { const r = row(b.dataset.cmp); if (r) checkPrice(X, r); });
  const pa = q("#cm-pall"); if (pa) pa.onclick = () => { const vis = [...all("[data-cmp]")].map(b => row(b.dataset.cmp)).filter(Boolean); runAll(X, vis, r => checkPrice(X, r), "Preise prüfen"); };
  const sl = q("#cm-sales"); if (sl) sl.onclick = async () => { C.busy = "Verkäufe lesen …"; C.salesErr = ""; X.rerender();
    try { const rs = (C.rows || []).filter(r => r.kind === "name"); const by = await loadSales(X, rs.map(r => r.id)); const m = new Map(); for (const r of rs) m.set(r.id, overstock(r.qty, by.get(r.id), Date.now(), r.created)); C.sales = m; }
    catch (e) { C.salesErr = "Verkäufe nicht lesbar: " + (e.message || e); } C.busy = ""; X.rerender(); };
  all("[data-cmvk]").forEach(b => b.onclick = () => { const id = +b.dataset.cmvk, r = row(id); const raw = String(q(`[data-cmvkin="${id}"]`)?.value || "").trim(); const p = parsePrice(raw);
    if (!r || !(p > 0)) { X.toast("Bitte einen gültigen Preis eintragen."); return; }
    if (p > Math.max(r.vk * 3, r.vk + 50) || p < r.vk / 3) { X.toast(`${eur(p)} weicht sehr stark vom jetzigen VK ab, bitte prüfen.`); return; } C.confirm = { id, price: p }; X.rerender(); });
  all("[data-cmvkno]").forEach(b => b.onclick = () => { C.confirm = null; X.rerender(); });
  // PIN bei jeder Preisänderung erneut abfragen (PC kann dauerhaft angemeldet sein)
  all("[data-cmvkok]").forEach(b => b.onclick = async () => { const r = row(b.dataset.cmvkok); if (!r || !C.confirm) return;
    if (!(await X.checkPin(String(q("#cm-pin")?.value || "").trim()))) { X.toast("PIN falsch."); const el = q("#cm-pin"); if (el) { el.value = ""; el.focus(); } return; }
    setVk(X, r, C.confirm.price); });
}
