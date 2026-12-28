// Webshop-Kategorien: Hauptgruppen und leere Kategorien (Tommy, 28.12.2026)
// - Drei Hauptgruppen fassen frühere oberste Kategorien zusammen. Artikel stehen nie direkt in der Gruppe, darum rechnet die App
//   überall mit dem Pfad ohne Gruppe („Magic: The Gathering / Booster“ statt „Sammelkarten / Magic: The Gathering / Booster“).
//   So gelten alle Regeln für Vorschläge, Suchbegriffe und „vorbestellbar“ vor und nach dem Umbau gleich.
// - Die Spielsysteme von Games Workshop stehen im Shop direkt unter „Tabletop & Farben“ (Tommy, 28.12.). Die Kategorie „Games Workshop“
//   bleibt ausgeblendet bestehen, viele Artikel sind ihr zugeordnet. Die App rechnet weiter so, als lägen die Spielsysteme darin.
// - Leere Kategorien blendet die App im Shop aus (etron-Feld „Is Hidden“) und wieder ein, sobald ein Artikel darin steht.
//   Bei Brettspielen gibt es eine eigene Unterkategorie erst ab MIN_BRETT Artikeln. Die Artikel bleiben immer in der Oberkategorie sichtbar.

export const WEB_GROUPS = ["Gutscheine & Turniere", "Sammelkarten", "Tabletop & Farben"];
export const MIN_BRETT = 3;
const low = s => String(s || "").trim().toLowerCase();
const GL = WEB_GROUPS.map(low);
// auch künftige Systeme wie „Warhammer: …“ direkt in der Gruppe
const TT = low(WEB_GROUPS[2]), GW = "Games Workshop", isGwSys = name => /^(warhammer|age of sigmar|black library|diverse spielsysteme|gelände|malen und basteln)(?![a-zäöüß])/i.test(String(name || "").trim());
export const isWebGroup = name => GL.includes(low(name));
// „Sammelkarten / Pokémon“ → „Pokémon“; die Gruppe selbst und das ausgeblendete „Games Workshop“ → "" (nicht auswählbar, neue Artikel wären dort im Menü unauffindbar)
// „Rollenspiele“ heißt für die Regeln weiter „Pen & Paper Rollenspiele“, sonst ändern sich die Vorschläge bei der Artikelanlage
export function webCatPath(full) { const p = String(full || "").split(" / "); if (low(p[0]) === TT && p.length === 2 && low(p[1]) === low(GW)) return ""; if (isWebGroup(p[0])) return (low(p[0]) === TT && isGwSys(p[1]) ? [GW, ...p.slice(1)] : p.slice(1)).join(" / "); if (low(p[0]) === "rollenspiele") p[0] = "Pen & Paper Rollenspiele"; return p.join(" / "); }
// Kategorien so, als lägen die Spielsysteme noch in „Games Workshop“: cats [{id,name,parent}]
export function gwTree(cats) {
  const g = cats.find(c => !c.parent && low(c.name) === TT), w = g && cats.find(c => c.parent === g.id && low(c.name) === low(GW));
  return w ? cats.map(c => c.parent === g.id && isGwSys(c.name) ? { ...c, parent: w.id } : c) : cats;
}
// Spielsysteme liegen in der Gruppe, aber „Games Workshop“ fehlt daneben (umbenannt, Umbau halb fertig): dann nichts zurücknehmen
export const gwLost = cats => { const g = cats.find(c => !c.parent && low(c.name) === TT); return !!g && cats.some(c => c.parent === g.id && isGwSys(c.name)) && !cats.some(c => c.parent === g.id && low(c.name) === low(GW)); };
// Zu „Games Workshop“ die Spielsysteme daneben dazunehmen (etron sucht sonst nur in den echten Unterkategorien)
export function withGw(cats, ids) { const s = new Set(ids), was = new Map(cats.map(c => [c.id, c.parent])); for (const c of gwTree(cats)) if (c.parent !== was.get(c.id) && s.has(c.parent)) s.add(c.id); return [...s]; }
// Dieselbe Auswahl, aber die Spielsysteme von „Games Workshop“ immer ausdrücklich dabei: gilt vor und nach dem Umhängen
export function pinGw(cats, ids) { const s = new Set(ids), w = cats.filter(c => s.has(c.id) && low(c.name) === low(GW)).map(c => c.id); for (const c of gwTree(cats)) if (w.includes(c.parent)) s.add(c.id); return [...s]; }
// Oberste Kategorien, als gäbe es die Gruppen nicht: cats [{id,name,parent}]
export function webRoots(cats) { const g = new Set(cats.filter(c => !c.parent && isWebGroup(c.name)).map(c => c.id)); return cats.filter(c => !g.has(c.id) && (!c.parent || g.has(c.parent))); }

// Was aus- und eingeblendet wird. cats [{id,name,parent,hidden}], prods = Kategorie-IDs je veröffentlichtem Artikel,
// log = { hid: [von der App ausgeblendet], keep: [von Hand wieder eingeblendet] }
// Von Hand ausgeblendete Kategorien (nicht in hid) fasst die App nie an, von Hand eingeblendete (keep) bleiben immer sichtbar, Hauptgruppen auch.
export function planCatHide(cats, prods, log = {}) {
  const by = new Map(cats.map(c => [c.id, c])), n = new Map(), hid = new Set((log.hid || []).filter(id => by.has(id))), keep = new Set((log.keep || []).filter(id => by.has(id)));
  for (const ids of prods) { const up = new Set(); for (let id of ids) while (id && by.has(id) && !up.has(id)) { up.add(id); id = by.get(id).parent; } for (const id of up) n.set(id, (n.get(id) || 0) + 1); }
  for (const id of log.pend || []) if (!by.get(id)?.hidden) hid.delete(id); // abgebrochener Lauf: sichtbar = noch nicht (oder wieder) erledigt, keine Handarbeit
  const hide = [], show = [];
  for (const c of cats) {
    if (hid.has(c.id) && !c.hidden) { hid.delete(c.id); keep.add(c.id); } // jemand hat sie von Hand eingeblendet
    const p = by.get(c.parent), min = p && !p.parent && /^brettspiele$/i.test(String(p.name).trim()) && !/abverkauf/i.test(c.name) ? MIN_BRETT : 1, ok = (n.get(c.id) || 0) >= min;
    if (!ok && !c.hidden && !keep.has(c.id) && !(!p && isWebGroup(c.name))) { hide.push(c.id); hid.add(c.id); }
    else if (ok && c.hidden && hid.has(c.id)) { show.push(c.id); hid.delete(c.id); }
  }
  return { hide, show, log: { hid: [...hid], keep: [...keep], pend: [] } };
}
