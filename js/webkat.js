// Webshop-Kategorien: Hauptgruppen und leere Kategorien (Tommy, 28.12.2026)
// - Drei Hauptgruppen fassen frühere oberste Kategorien zusammen. Artikel stehen nie direkt in der Gruppe, darum rechnet die App
//   überall mit dem Pfad ohne Gruppe („Magic: The Gathering / Booster“ statt „Sammelkarten / Magic: The Gathering / Booster“).
//   So gelten alle Regeln für Vorschläge, Suchbegriffe und „vorbestellbar“ vor und nach dem Umbau gleich.
// - Leere Kategorien blendet die App im Shop aus (etron-Feld „Is Hidden“) und wieder ein, sobald ein Artikel darin steht.
//   Bei Brettspielen gibt es eine eigene Unterkategorie erst ab MIN_BRETT Artikeln. Die Artikel bleiben immer in der Oberkategorie sichtbar.

export const WEB_GROUPS = ["Gutscheine & Turniere", "Sammelkarten", "Tabletop & Farben"];
export const MIN_BRETT = 3;
const low = s => String(s || "").trim().toLowerCase();
const GL = WEB_GROUPS.map(low);
export const isWebGroup = name => GL.includes(low(name));
// „Sammelkarten / Pokémon“ → „Pokémon“; die Gruppe selbst → "" (nicht auswählbar)
// „Rollenspiele“ heißt für die Regeln weiter „Pen & Paper Rollenspiele“, sonst ändern sich die Vorschläge bei der Artikelanlage
export function webCatPath(full) { const p = String(full || "").split(" / "); if (isWebGroup(p[0])) return p.slice(1).join(" / "); if (low(p[0]) === "rollenspiele") p[0] = "Pen & Paper Rollenspiele"; return p.join(" / "); }
// Oberste Kategorien, als gäbe es die Gruppen nicht: cats [{id,name,parent}]
export function webRoots(cats) { const g = new Set(cats.filter(c => !c.parent && isWebGroup(c.name)).map(c => c.id)); return cats.filter(c => !g.has(c.id) && (!c.parent || g.has(c.parent))); }

// Was aus- und eingeblendet wird. cats [{id,name,parent,hidden}], prods = Kategorie-IDs je veröffentlichtem Artikel,
// log = { hid: [von der App ausgeblendet], keep: [von Hand wieder eingeblendet] }
// Von Hand ausgeblendete Kategorien (nicht in hid) fasst die App nie an, von Hand eingeblendete (keep) bleiben immer sichtbar, Hauptgruppen auch.
export function planCatHide(cats, prods, log = {}) {
  const by = new Map(cats.map(c => [c.id, c])), n = new Map(), hid = new Set((log.hid || []).filter(id => by.has(id))), keep = new Set((log.keep || []).filter(id => by.has(id)));
  for (const ids of prods) { const up = new Set(); for (let id of ids) while (id && by.has(id) && !up.has(id)) { up.add(id); id = by.get(id).parent; } for (const id of up) n.set(id, (n.get(id) || 0) + 1); }
  const hide = [], show = [];
  for (const c of cats) {
    if (hid.has(c.id) && !c.hidden) { hid.delete(c.id); keep.add(c.id); } // jemand hat sie von Hand eingeblendet
    const p = by.get(c.parent), min = p && !p.parent && /^brettspiele$/i.test(String(p.name).trim()) && !/abverkauf/i.test(c.name) ? MIN_BRETT : 1, ok = (n.get(c.id) || 0) >= min;
    if (!ok && !c.hidden && !keep.has(c.id) && !(!p && isWebGroup(c.name))) { hide.push(c.id); hid.add(c.id); }
    else if (ok && c.hidden && hid.has(c.id)) { show.push(c.id); hid.delete(c.id); }
  }
  return { hide, show, log: { hid: [...hid], keep: [...keep] } };
}
