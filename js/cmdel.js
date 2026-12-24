// Falsche Cardmarket-Listungen löschen (Tommy, 24.12.: „ja bau das ein“).
// Die Sync-Software findet Zubehör, das auf Cardmarket einer Edition zugeordnet ist, nicht wieder und stellt den Bestand bei jedem Lauf noch einmal ein.
// Einzige Stelle, an der die App auf Cardmarket etwas löscht. NUR diese fest hinterlegten Produkte: [Cardmarket-Produkt, etron-Vorlage, Spiel, Name].
// Dieselben Produktnummern stehen in erweiterung/background.js (CM_DEL); die Erweiterung lehnt alles andere ab.
export const DEL_LIST = [
  [866428, 47034, 1, "Lorwyn Eclipsed: \"Eirdu, Carrier of Dawn // Isilu, Carrier of Twilight\" Casual 9-Pocket Binder"],
  [866425, 47036, 1, "Lorwyn Eclipsed: \"Sygg, Wanderwine Wisdom // Sygg, Wanderbrine Shield\" Casual 9-Pocket Binder"],
  [866466, 47014, 1, "Lorwyn Eclipsed: \"High Perfect Morcant\" Prime Playmat"],
  [866469, 47017, 1, "Lorwyn Eclipsed: \"Eclipsed Merrow\" Shiny Playmat"],
  [866472, 47021, 1, "Lorwyn Eclipsed: \"Hallowed Fountain\" Shiny Playmat"],
  [866435, 47044, 1, "Lorwyn Eclipsed: Gamegenic \"Moonshadow\" Soft Crate 80+ Deck Box"],
  [850116, 5211, 1, "Magic: The Gathering | Marvel's Spider-Man: Gamegenic \"Sinister Six\" Prime Playmat"],
  [850111, 5217, 1, "Magic: The Gathering | Marvel's Spider-Man: Gamegenic \"Mountain\" Shiny Playmat"],
  [850109, 5218, 1, "Magic: The Gathering | Marvel's Spider-Man: Gamegenic \"Forest\" Shiny Playmat"],
  [850112, 5216, 1, "Magic: The Gathering | Marvel's Spider-Man: Gamegenic \"Plains\" Shiny Playmat"],
  [894004, 47263, 1, "Marvel Super Heroes: \"Captain America, Super-Soldier / Black Panther, Hope Enduring\" Zip-Up 9-Pocket Binder"],
  [913285, 48993, 1, "Reality Fracture: \"Ajani Resolute // Ajani Unrelenting\" 9-Pocket Casual Album"],
  [913286, 48992, 1, "Reality Fracture: \"Chandra, Chill of Compliance // Chandra, Torch of Defiance\" 9-Pocket Casual Album"],
  [913287, 49000, 1, "Reality Fracture: \"Face Yourself\" 9-Pocket Casual Album"],
  [913288, 49004, 1, "Reality Fracture: \"Garruk, Veiled Butcher // Garruk, Curse Breaker\" 9-Pocket Casual Album"],
  [913289, 48994, 1, "Reality Fracture: \"Liliana the Repentant // Liliana the Faultless\" 9-Pocket Casual Album"],
  [913290, 49008, 1, "Reality Fracture: \"Jace, Reality Sculptor // Tam, the Possibility\" 9-Pocket Casual Album"],
  [913381, 48991, 1, "Reality Fracture: \"Overwrite the Multiverse\" Double Life Counter"],
  [913325, 49007, 1, "Reality Fracture: \"Edgar, Ancient Bloodlord // Edgar, Moonlit Sovereign\" Double-Sided Playmat"],
  [913324, 49001, 1, "Reality Fracture: \"Kiora of Salt and Sand // Kiora of Fire and Ashes\" Double-Sided Playmat"],
  [913345, 48971, 1, "Reality Fracture: \"Ajani Unrelenting\" Premium Art Sleeves"],
  [913347, 48969, 1, "Reality Fracture: \"Chandra, Chill of Compliance\" Premium Art Sleeves"],
  [913358, 48964, 1, "Reality Fracture: \"Return to the Light Realms\" Premium Art Sleeves"],
  [913322, 48995, 1, "Reality Fracture: \"Entrust the Spark\" Prime Playmat"],
  [913323, 48990, 1, "Reality Fracture: \"Jace, Fracturer of Reality\" Prime Playmat"],
  [913328, 48998, 1, "Reality Fracture: \"Ajani Resolute // Ajani Unrelenting\" Shiny Playmat"],
  [913331, 48997, 1, "Reality Fracture: \"Chandra, Chill of Compliance // Chandra, Torch of Defiance\" Shiny Playmat"],
  [913332, 49005, 1, "Reality Fracture: \"Garruk, Veiled Butcher // Garruk, Curse Breaker\" Shiny Playmat"],
  [913333, 48999, 1, "Reality Fracture: \"Liliana the Repentant // Liliana the Faultless\" Shiny Playmat"],
  [913334, 48996, 1, "Reality Fracture: \"Overwrite the Multiverse\" Shiny Playmat"],
  [913335, 49003, 1, "Reality Fracture: \"Jace, Reality Sculptor // Tam, the Possibility\" Shiny Playmat"],
  [913299, 48986, 1, "Reality Fracture: \"Vigorbloom\" Sidekick Pro 100+ XL Convertible"],
  [913304, 48983, 1, "Reality Fracture: \"Jace, Reality Sculptor // Tam, the Possibility\" Soft Crate 100+ XL Sideloading"],
  [913291, 49006, 1, "Reality Fracture: \"Overwrite the Multiverse\" 9-Pocket Zip-Up Album"],
  [883776, 46927, 1, "Secrets of Strixhaven: \"Bogwater Lumaret / Dina, Essence Brewer\" Soft Crate 100+ XL Deck Box"],
  [883822, 46947, 1, "Secrets of Strixhaven: \"Harmonized Trio // Brainstorm\" Prime Playmat"],
  [883820, 46939, 1, "Secrets of Strixhaven: \"Tam, Observant Sequencer // Deep Sight\" Prime Playmat"],
  [883774, 46926, 1, "Secrets of Strixhaven: \"Stirring Hopesinger / Inkling Token\" Soft Crate 100+ XL Deck Box"],
  [901502, 47421, 1, "The Hobbit: \"Smaug, the Golden\" Bastion 80+ XL Deck Box"],
  [901503, 47416, 1, "The Hobbit: \"The Shire\" Bastion 80+ XL Deck Box"],
  [901566, 47401, 1, "The Hobbit: \"On an Adventure\" Premium Art Sleeves"],
  [901551, 47430, 1, "The Hobbit: \"Battle of Five Armies\" Prime Playmat"],
  [901553, 47419, 1, "The Hobbit: \"Radagast of Rhosgobel\" Prime Playmat"],
  [901554, 47418, 1, "The Hobbit: \"The Shire\" Prime Playmat"],
  [901555, 47415, 1, "The Hobbit: \"Thorin, Mountain-king\" Prime Playmat"],
  [901558, 47425, 1, "The Hobbit: \"Head of the Hunt\" Shiny Playmat"],
  [901491, 47444, 1, "The Hobbit: \"Bard, King of Dale / Smaug, Wicked Worm\" Sidekick Pro 100+ XL Convertable"],
  [901500, 47414, 1, "The Hobbit: \"Leaving Hobbiton / Troop of Ponies\" Soft Crate 80+ Deck Box"],
  [901497, 47439, 1, "The Hobbit: \"Gandalf, Goblins' Bane / The Lord of the Eagles\" Squire 80+ XL Convertable"],
  [901496, 47440, 1, "The Hobbit: \"Gleaming Splendor / Bard, King of Dale\" Squire 80+ XL Convertable"],
  [901495, 47420, 1, "The Hobbit: \"Gollum, Riddle Master / The Lonely Mountain\" Squire 80+ XL Convertable"],
  [901494, 47443, 1, "The Hobbit: \"The Arkenstone / Smaug, Wicked Worm\" Squire 80+ XL Convertable"],
  [901493, 47442, 1, "The Hobbit: \"Thranduil, the Elvenking / Thorin, Mountain-king\" Squire 80+ XL Convertable"],
  [901506, 47428, 1, "The Hobbit: \"The Treasure of Smaug\" Treasure Trove Dungeon S 550+ Convertable"],
  [866429, 47048, 1, "Lorwyn Eclipsed: \"Lorwyn Eclipsed\" Casual 12-Pocket Binder"],
  [866436, 47032, 1, "Lorwyn Eclipsed: Gamegenic \"Ashling, Rekindled // Ashling, Rimebound\" Soft Dynacrate 100+ XL Deck Box"],
  [913306, 48974, 1, "Reality Fracture: \"Charge the Sanctum\" Bastion 100+ XL"],
  [913353, 48963, 1, "Reality Fracture: \"Entrust the Spark\" Premium Art Sleeves"],
  [913355, 48965, 1, "Reality Fracture: \"Garruk, Veiled Butcher\" Premium Art Sleeves"],
  [913357, 48972, 1, "Reality Fracture: \"Nissa, Leyline Tamer\" Premium Art Sleeves"],
  [913344, 48967, 1, "Reality Fracture: \"Overwrite the Multiverse\" Premium Art Sleeves"],
  [913303, 48988, 1, "Reality Fracture: \"Fatehold\" Sidekick Pro 100+ XL Convertible"],
  [913302, 48989, 1, "Reality Fracture: \"Konstrari\" Sidekick Pro 100+ XL Convertible"],
  [913301, 48985, 1, "Reality Fracture: \"Stingerquill\" Sidekick Pro 100+ XL Convertible"],
  [913300, 48987, 1, "Reality Fracture: \"Theorix\" Sidekick Pro 100+ XL Convertible"],
  [913305, 48975, 1, "Reality Fracture: \"Face Yourself\" Soft Dynacrate 100+ XL Deck Box"],
  [913298, 48984, 1, "Reality Fracture: \"Overwrite the Multiverse\" Squire Plus 100+ XL Convertible"],
  [883754, 46954, 1, "Secrets of Strixhaven: Casual 9-Pocket Binder (Lorehold)"],
  [885217, 46951, 1, "Secrets of Strixhaven: \"Quandrix, the Proof\" Shiny Playmat"],
  [901504, 47422, 1, "The Hobbit: \"The Great Goblin\" Bastion 100+ XL Deck Box"],
  [901562, 47407, 1, "The Hobbit: \"Goblin Army Token\" Premium Art Sleeves"],
  [901564, 47413, 1, "The Hobbit: \"Head of the Hunt\" Premium Art Sleeves"],
  [901570, 47411, 1, "The Hobbit: \"Thranduil, Sindarin Liege\" Premium Art Sleeves"],
  [901557, 47423, 1, "The Hobbit: \"Gandalf, Shadow's Foe\" Shiny Playmat"],
  [901559, 47424, 1, "The Hobbit: \"Mirkwood\" Shiny Playmat"],
  [901560, 47431, 1, "The Hobbit: \"My Precious\" Shiny Playmat"],
  [901501, 47445, 1, "The Hobbit: \"Riddles in the Dark\" Soft Dynacrate 100+ XL Deck Box"],
  [297435, 234, 3, "60 Small Dragon Shield Sleeves - Matte Black"],
  [297436, 230, 3, "60 Small Dragon Shield Sleeves - Matte White"],
  [297438, 236, 3, "60 Small Dragon Shield Sleeves - Matte Apple Green"],
  [297437, 233, 3, "60 Small Dragon Shield Sleeves - Matte Pink"],
  [357093, 232, 3, "60 Small Dragon Shield Sleeves - Matte Crimson"],
  [357094, 238, 3, "60 Small Dragon Shield Sleeves - Matte Yellow"],
  [357091, 240, 3, "60 Small Dragon Shield Sleeves - Matte Clear"],
  [314475, 241, 3, "60 Small Dragon Shield Sleeves - Matte Purple"],
  [314474, 237, 3, "60 Small Dragon Shield Sleeves - Matte Orange"],
  [357089, 239, 3, "60 Small Dragon Shield Sleeves - Matte Gold"],
  [357088, 243, 3, "60 Small Dragon Shield Sleeves - Matte Silver"],
  [357090, 245, 3, "60 Small Dragon Shield Sleeves - Matte Copper"],
  [357087, 381, 3, "60 Small Dragon Shield Sleeves - Matte Magenta"],
  [357085, 384, 3, "60 Small Dragon Shield Sleeves - Matte Petrol"],
  [368788, 471, 3, "60 Small Dragon Shield Sleeves - Classic Black"],
  [669217, 1418, 3, "60 Small Dragon Shield Sleeves - Matte Blood Red"],
  [721842, 1750, 3, "60 Small Dragon Shield Sleeves - Matte Sapphire"],
  [577959, 2076, 3, "60 Small Dragon Shield Outer Sleeves - Matte Clear"],
  [577974, 1499, 3, "100 Small Dragon Shield Perfect Fit Sleeves - Clear"],
  [775945, 3477, 19, "Shimmering Skies: \"Tiana - Celebrating Princess\" Deck Box"],
  [775944, 3476, 19, "Shimmering Skies: \"Aladdin - Heroic Outlaw\" Deck Box"],
  [919352, 49150, 1, "Ultimate Guard Sidewinder 80+ Xenoskin: Mox Collection Deck Box (Pearl)"],
  [919354, 49151, 1, "Ultimate Guard Sidewinder 80+ Xenoskin: Mox Collection Deck Box (Sapphire)"],
  [919351, 49152, 1, "Ultimate Guard Sidewinder 80+ Xenoskin: Mox Collection Deck Box (Jet)"],
  [919350, 49153, 1, "Ultimate Guard Sidewinder 80+ Xenoskin: Mox Collection Deck Box (Ruby)"],
  [919349, 49154, 1, "Ultimate Guard Sidewinder 80+ Xenoskin: Mox Collection Deck Box (Emerald)"],
  [919358, 49335, 1, "100 Ultimate Guard Mox Collection Sleeves (Pearl)"],
  [919359, 49336, 1, "100 Ultimate Guard Mox Collection Sleeves (Sapphire)"],
  [919357, 49337, 1, "100 Ultimate Guard Mox Collection Sleeves (Jet)"],
  [919356, 49338, 1, "100 Ultimate Guard Mox Collection Sleeves (Ruby)"],
  [919355, 49339, 1, "100 Ultimate Guard Mox Collection Sleeves (Emerald)"]
];
// Sammelsuche in den eigenen Listungen (Spiel, Suchwort): wenige Anfragen, der Zugang ist mit der Sync-Software geteilt
export const DEL_TERMS = [[1, "Reality Fracture"], [1, "The Hobbit"], [1, "Lorwyn Eclipsed"], [1, "Secrets of Strixhaven"], [1, "Marvel Super Heroes"], [1, "Gamegenic"], [1, "Mox Collection"], [3, "Small Dragon Shield"], [19, "Shimmering Skies"]];
export const DEL_EXT = "1.62", DEL_ZIP = "1.64"; // ab 1.62 möglich, zum Herunterladen gibt es die neuere Version (enthält auch die Stock-Analyse)
const MAX_AGE = 10 * 60e3, CHUNK = 50;
const byPid = new Map(DEL_LIST.map(([pid, tmpl, gid, name]) => [pid, { pid, tmpl, gid, name }]));
const arr = (j, k) => { const v = j && j[k]; return Array.isArray(v) ? v : v ? [v] : []; };
// Suchwort für die Einzelsuche: Text in Anführungszeichen bis zum ersten „/“ (Schrägstriche in der Adresse machen Ärger), sonst der Name ohne Klammern
export function singleTerm(n) { const q = String(n).match(/"([^"/]+)/); if (q && /^(Forest|Mountain|Plains)$/.test(q[1].trim())) return "Gamegenic"; /* Standardländer: sonst tausende Einzelkarten */ return (q ? q[1] : String(n).replace(/\([^)]*\)/g, " ")).replace(/[/?#%]/g, " ").replace(/\s+/g, " ").trim(); }
// Antwort der Bestandssuche → nur Listungen der festen Liste
export function pickRows(list) {
  const out = [];
  for (const a of list || []) { const p = byPid.get(+a.idProduct); if (!p || !(+a.idArticle > 0) || !(+a.count > 0)) continue;
    out.push({ id: String(a.idArticle), pid: p.pid, tmpl: p.tmpl, gid: p.gid, name: p.name, count: +a.count, price: +a.price || 0, lang: String(a.language?.languageName || ""), idLanguage: +a.language?.idLanguage || 0, comments: String(a.comments || ""), cart: a.inShoppingCart === true }); }
  return out;
}

const D = { rows: null, at: 0, busy: "", err: "", note: "", missing: [], extra: [], capped: [], off: new Set(), tested: false, confirm: null };
const stale = () => !D.rows || Date.now() - D.at > MAX_AGE;
const picked = () => (D.rows || []).filter(r => !D.off.has(r.id) && !r.linked);

async function search(X, E, gid, term) {
  try { return arr(await E.cmGet(X, `stock/articles/${E.pct(term)}/${gid}`), "article"); }
  catch (e) { if (e.status === 404) return []; throw e; }
}
async function load(X, E) {
  const terms = [...DEL_TERMS, ...D.extra], found = new Map(), capped = [], useful = [];
  for (let i = 0; i < terms.length; i++) { const [gid, t] = terms[i]; D.busy = `Listungen suchen … ${i + 1}/${terms.length} (${t})`; X.rerender();
    const L = await search(X, E, gid, t); if (L.length >= 100) capped.push(t); const R = pickRows(L), neu = R.some(r => !found.has(r.id)); for (const r of R) found.set(r.id, r); if (i >= DEL_TERMS.length && neu) useful.push(terms[i]); }
  D.extra = useful; // Einzelsuchen ohne neuen Treffer nicht bei jedem Laden wiederholen
  D.busy = "Mengen aus etron lesen …"; X.rerender();
  const c = await X.ewCfg(), f = await E.linkField(X, c), tm = DEL_LIST.map(x => x[1]);
  const V = X.ewList(await X.ewCall(c, "GET", "/search_read/product.product", { domain: [["product_tmpl_id", "in", tm], ["active", "in", [true, false]]], fields: ["id", "product_tmpl_id", "free_qty", f.name], limit: 500 }));
  const et = new Map(); for (const v of V) { const t = Array.isArray(v.product_tmpl_id) ? +v.product_tmpl_id[0] : +v.product_tmpl_id, o = et.get(t) || { free: 0, linked: false }; o.free += +v.free_qty || 0; if (v[f.name]) o.linked = true; et.set(t, o); }
  const rows = [...found.values()].map(r => ({ ...r, free: et.get(r.tmpl)?.free ?? null, linked: !et.has(r.tmpl) || et.get(r.tmpl).linked }));
  rows.sort((a, b) => a.gid - b.gid || /Playmat/.test(b.name) - /Playmat/.test(a.name) || a.name.localeCompare(b.name));
  D.rows = rows; D.at = Date.now(); D.capped = capped;
  const have = new Set(rows.map(r => r.pid)); D.missing = DEL_LIST.filter(x => !have.has(x[0])).map(x => ({ ...byPid.get(x[0]), free: et.get(x[1])?.free ?? null }));
}
async function run(X, E, fn) {
  if (D.busy) return; D.busy = "…"; D.err = ""; E.reset(); X.rerender();
  try { await fn(); } catch (e) { D.err = e.message || String(e); X.dlog("WARN", "Cardmarket löschen: " + D.err); }
  D.busy = ""; X.rerender();
}
const isGone = async (X, E, id) => { try { return !arr(await E.cmGet(X, "stock/article/" + id), "article").some(a => String(a.idArticle) === id); } catch (e) { if ([400, 404, 410].includes(e.status)) return true; throw e; } };

async function remove(X, E, ids, test) {
  D.confirm = null; D.note = "";
  if (!X.isBoss()) throw new Error("Nur Tommy (mit PIN angemeldet) kann Listungen löschen.");
  if (stale()) throw new Error("Die Liste ist älter als 10 Minuten. Bitte neu laden.");
  const L = D.rows.filter(r => ids.includes(r.id) && !r.linked); if (!L.length) throw new Error("Nichts ausgewählt.");
  if (test ? L.length !== 1 : !D.tested) throw new Error("Zuerst eine einzelne Listung zum Test löschen.");
  // Sicherung zuerst: ohne gespeicherte Datei wird nichts gelöscht
  D.busy = "Sicherung in der Dropbox speichern …"; X.rerender();
  const file = `cardmarket-geloescht-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
  await X.writeFile(file, { stand: new Date().toISOString(), hinweis: "Listungen auf Cardmarket vor dem Löschen", listungen: L.map(r => ({ idArticle: r.id, idProduct: r.pid, name: r.name, menge: r.count, preis: r.price, sprache: r.lang, idLanguage: r.idLanguage, kommentar: r.comments, etronVorlage: r.tmpl, etronVerfuegbar: r.free })) }, null);
  let sent = 0, fail = "";
  for (let i = 0; i < L.length; i += CHUNK) { const part = L.slice(i, i + CHUNK); D.busy = `Löschen … ${Math.min(i + CHUNK, L.length)}/${L.length}`; X.rerender();
    try { await E.cmDelete(X, part.map(r => ({ id: r.id, count: r.count }))); sent += part.length; } catch (e) { fail = e.message || String(e); break; } }
  X.dlog("INFO", `Cardmarket: ${sent} von ${L.length} Listungen zum Löschen geschickt, Sicherung ${file}`);
  // Kontrolle: immer neu lesen, auch nach einem Fehler (dann ist unklar, was schon gelöscht wurde)
  D.rows = null; let gone = null;
  try { if (test && !fail) { D.busy = "Prüfen, ob die Listung weg ist …"; X.rerender(); gone = await isGone(X, E, L[0].id); }
    await load(X, E); }
  catch (e) { D.rows = null; throw new Error(`${fail ? "Löschen fehlgeschlagen: " + fail + " " : ""}Die Kontrolle hat nicht geklappt (${e.message || e}). Bitte „Listungen laden“ drücken und nachsehen, was noch da ist.`); }
  let still = L.filter(r => D.rows.some(x => x.id === r.id));
  // Suche evtl. unvollständig (100 Treffer): „nicht gefunden“ beweist dann nichts → jede Listung einzeln prüfen
  if (D.capped.length && !still.length && !test) { const bad = []; for (let i = 0; i < L.length; i++) { D.busy = `Einzeln prüfen … ${i + 1}/${L.length}`; X.rerender(); try { if (!(await isGone(X, E, L[i].id))) bad.push(L[i]); } catch (e) { throw new Error("Gelöscht, aber die Kontrolle ist unvollständig: " + (e.message || e)); } } still = bad; }
  if (fail) throw new Error(`Löschen abgebrochen: ${fail} Weg sind ${L.length - still.length} von ${L.length}. Der Rest steht unten.`);
  if (test) { if (gone && !still.length) { D.tested = true; D.note = `✓ Test erfolgreich: „${L[0].name}“ ist weg. Jetzt kannst du den Rest löschen.`; } else throw new Error(`Test nicht bestätigt: „${L[0].name}“ ist auf Cardmarket noch zu sehen. Bitte in einer Minute neu laden.`); }
  else if (still.length) throw new Error(`${L.length - still.length} von ${L.length} gelöscht, ${still.length} sind noch zu sehen. Bitte in einer Minute neu laden.`);
  else D.note = `✓ Alle ${L.length} ausgewählten Listungen sind gelöscht. Sicherung: ${file}`;
}

export function delHtml(X, E) {
  const s = X.esc, eur = E.eur, dis = D.busy ? "disabled" : "";
  if (!X.isBoss()) return `<p class="muted">Nur für Tommy (mit PIN angemeldet).</p>`;
  const ext = X.extVer(), low = !ext || ext === "true" || E.verLess(ext, DEL_EXT);
  const sum = L => L.reduce((n, r) => n + r.count, 0);
  let h = `<div class="note">Diese ${DEL_LIST.length} Artikel (Magic-Zubehör, Mox Collection, kleine Dragon-Shield-Hüllen, Lorcana-Deckboxen) stellt die Sync-Software mehrfach ein. Hier löschst du ihre Listungen auf Cardmarket. Andere Artikel kann die App nicht löschen, etron bleibt unverändert.</div>
    ${low ? `<div class="note bad">Dafür braucht es die Chrome-Erweiterung ab Version ${DEL_EXT} (jetzt: ${s(ext && ext !== "true" ? ext : "unbekannt")}). <a href="download/erweiterung-${DEL_ZIP}.zip">ZIP ${DEL_ZIP} herunterladen</a>, den Inhalt in den Dropbox-Ordner <span class="mono">erweiterung</span> kopieren (alte Dateien ersetzen), dann in <span class="mono">chrome://extensions</span> bei der Erweiterung auf ↻ klicken und die App neu laden.</div>` : ""}
    <div class="row" style="gap:8px;margin:6px 0;flex-wrap:wrap"><button class="sm ${D.rows ? "" : "pri"}" id="cd-load" ${dis || (low ? "disabled" : "")}>${D.rows ? "↻ Neu laden" : "Listungen laden"}</button>${D.busy ? `<span class="muted">${s(D.busy)}</span>` : ""}</div>
    ${D.err ? `<div class="note bad">${s(D.err)}</div>` : ""}${D.note ? `<div class="note"><b>${s(D.note)}</b></div>` : ""}`;
  if (!D.rows) return h;
  const P = picked(), linked = D.rows.filter(r => r.linked), cf = D.confirm, cfL = cf ? D.rows.filter(r => cf.ids.includes(r.id)) : [];
  if (D.capped.length) h += `<div class="note bad">Sehr viele Treffer bei: ${s(D.capped.join(", "))}. Die Liste kann unvollständig sein, bitte „Einzeln suchen“ benutzen.</div>`;
  if (linked.length) h += `<div class="note bad">${linked.length} Listungen sind gesperrt: In etron ist der Hersteller-Link noch gefüllt (oder der Artikel nicht lesbar), die Sync-Software würde sie wieder einstellen.</div>`;
  if (D.rows.length) h += `<p><b>${D.rows.length} Listungen mit ${sum(D.rows)} Stück</b> auf Cardmarket gefunden, ausgewählt: ${P.length} mit ${sum(P)} Stück.</p>
    <p>${D.tested ? "" : "<b>Schritt 1:</b> Bei einer Zeile „Test: nur diese löschen“ drücken. <b>Schritt 2:</b> Danach wird der Knopf für alle frei. "}<button class="sm danger" id="cd-all" ${dis || (!D.tested || !P.length ? "disabled" : "")}>Ausgewählte löschen (${P.length})</button></p>`;
  if (cf) h += `<div class="note bad"><b>${cfL.length === 1 ? `„${s(cfL[0].name)}“ (${cfL[0].count} Stück)` : `${cfL.length} Listungen mit ${sum(cfL)} Stück`} auf Cardmarket endgültig löschen?</b> Preis, Menge und Sprache werden vorher in der Dropbox gesichert.
    <div class="row" style="gap:6px;margin-top:6px"><input id="cd-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="PIN" style="width:90px"><button class="sm danger" id="cd-ok" ${dis}>Ja, löschen</button><button class="sm" id="cd-no">Abbrechen</button></div></div>`;
  if (D.rows.length) h += `<div class="tablebox"><table><thead><tr><th></th><th>Cardmarket-Listung</th><th>Preis</th><th>Menge auf Cardmarket</th><th>Verfügbar in etron</th><th></th></tr></thead><tbody>${D.rows.map(r => `<tr>
      <td><input type="checkbox" data-cdsel="${r.id}" ${r.linked ? "disabled" : D.off.has(r.id) ? "" : "checked"} ${dis}></td><td>${s(r.name)} <span class="muted" style="font-size:.85em">${s(r.lang)}${r.cart ? " · liegt gerade in einem Warenkorb" : ""}</span>${r.linked ? ` <span class="bad">gesperrt: Hersteller-Link prüfen</span>` : ""}</td><td>${eur(r.price)}</td>
      <td>${r.free != null && r.count > r.free ? `<b class="bad">${r.count}</b>` : r.count}</td><td>${r.free ?? "?"}</td><td>${D.tested || r.linked ? "" : `<button class="sm" data-cdtest="${r.id}" ${dis}>Test: nur diese löschen</button>`}</td></tr>`).join("")}</tbody></table></div>`;
  else h += `<p class="ok">Keine Listungen dieser Artikel gefunden.</p>`;
  if (D.missing.length) { const st = D.missing.filter(m => m.free > 0);
    h += `<details style="margin-top:8px"><summary>${D.missing.length} Artikel ohne gefundene Listung (${st.length} davon lagernd)</summary><p class="muted">Entweder nicht (mehr) gelistet oder von der Sammelsuche nicht gefunden. „Einzeln suchen“ fragt die lagernden der Reihe nach ab (eine Anfrage pro Artikel).</p><button class="sm" id="cd-single" ${dis || (!st.length ? "disabled" : "")}>Einzeln suchen (${st.length})</button><ul>${D.missing.map(m => `<li>${s(m.name)} <span class="muted">(etron: ${m.free ?? "?"})</span></li>`).join("")}</ul></details>`; }
  return h;
}

export function bindDel(app, X, E) {
  const q = x => app.querySelector(x), all = x => app.querySelectorAll(x);
  const ld = q("#cd-load"); if (ld) ld.onclick = () => run(X, E, async () => { D.note = ""; D.confirm = null; D.rows = null; await load(X, E); });
  const sg = q("#cd-single"); if (sg) sg.onclick = () => run(X, E, async () => { D.note = ""; D.confirm = null; const seen = new Set([...DEL_TERMS, ...D.extra].map(x => x.join("|")));
    for (const m of D.missing) if (m.free > 0) { const t = [m.gid, singleTerm(m.name)]; if (!seen.has(t.join("|"))) { seen.add(t.join("|")); D.extra.push(t); } } D.rows = null; await load(X, E); });
  all("[data-cdsel]").forEach(b => b.onchange = () => { if (b.checked) D.off.delete(b.dataset.cdsel); else D.off.add(b.dataset.cdsel); D.confirm = null; X.rerender(); });
  const ask = (ids, test) => { D.confirm = { ids, test }; X.rerender(); setTimeout(() => document.getElementById("cd-pin")?.focus(), 0); };
  all("[data-cdtest]").forEach(b => b.onclick = () => ask([b.dataset.cdtest], true));
  const al = q("#cd-all"); if (al) al.onclick = () => ask(picked().map(r => r.id), false);
  const no = q("#cd-no"); if (no) no.onclick = () => { D.confirm = null; X.rerender(); };
  const ok = q("#cd-ok"); if (ok) ok.onclick = async () => { const cf = D.confirm; if (!cf || D.busy) return; ok.disabled = true;
    if (!(await X.checkPin(String(q("#cd-pin")?.value || "").trim()))) { X.toast("PIN falsch."); ok.disabled = false; const el = q("#cd-pin"); if (el) { el.value = ""; el.focus(); } return; }
    if (D.confirm !== cf) return; run(X, E, () => remove(X, E, cf.ids, cf.test)); };
}
