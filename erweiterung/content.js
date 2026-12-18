// 1.12: Knöpfe „In etron anlegen“ und „Zur Liste“ auf Produktseiten von heo und Cubegolem (Tommy, 29.11.), ab 1.13 auch Blackfire.
// Übergeben wird nur der Link der Seite und der angezeigte Produktname, an die eigene Erweiterung; nichts geht an Dritte.
(() => {
  const PRODUCT = /^https:\/\/((www\.)?cubegolem\.de\/product\/[A-Za-z0-9%_.-]+\/?|(www\.)?heo\.com\/[a-z]{2}\/[a-z]{2}\/product\/[A-Za-z0-9-]+|(www\.)?cubegolem\.si\/(([a-z]{2})\/)?product\/[A-Za-z0-9%_.-]+\/?|(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/(?:[A-Za-z0-9-]+\/){0,4}(?:[A-Za-z0-9-]+-)?\d{3,8}|retail\.asmodee\.de\/[A-Za-z0-9-]+\.html|(www\.)?amigo-webshop\.de\/[a-z]{2}-[a-z]{2}\/products\/\d+|(www\.)?burstspiele\.de\/shop2\/index\.php\?(?=[^#]*\baction=details\b)[^#]*\barticleid=\d+[^#]*|b2b\.pegasus\.de\/[A-Za-z0-9%_.-]+\/(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{2,19}\/?)([?#].*)?$/i;
  let box = null;
  // 1.41: Burst (Tommy, 08.12.): Produktseite index.php?page=article&action=details&articleid=… mit Tabelle Name/Artikelnummer/EAN/…/HP/Rabatt/Ihr Preis (angemeldet)
  const isBs = /(^|\.)burstspiele\.de$/.test(location.host);
  const bsPairs = () => { const P = {}; for (const tr of document.querySelectorAll('tr')) { const c = tr.querySelectorAll('td,th'); if (c.length < 2) continue; const k = (c[0].innerText || c[0].textContent || '').replace(/\s+/g, ' ').trim().replace(/:$/, '').toLowerCase(); if (k && !(k in P)) P[k] = { v: (c[1].innerText || c[1].textContent || '').trim(), el: c[1], tr }; } return P; };
  const bsName = () => { const p = bsPairs().name; return p ? p.v.replace(/\s+/g, ' ').trim() : ''; };
  const name = () => (isBs && bsName()) || ((document.querySelector('h1') || document.querySelector('[itemprop="name"]') || {}).textContent || document.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  // 1.37: cubegolem.de (Tommy, 07.12.): Reiter „CSV Export“ → Link „Deutsch“ im Hintergrund laden (mit der Anmeldung im Shop) und der App mitgeben
  const isCgDe = /(^|\.)cubegolem\.de$/.test(location.host); let cgCache = null;
  const cgCsv = async () => { if (cgCache && cgCache.url === location.href) return cgCache.csv;
    // 1.38 (Tommy, 07.12.): Langtext in der Sprache des Artikels → „- EN“ im Namen (oder „Sprache: Englisch“ auf der Seite) = Link „English“, sonst „Deutsch“
    const en = /[-–]\s*EN\s*$/i.test(name()) || (!/[-–]\s*DE\s*$/i.test(name()) && /sprache\s*:?\s*\n?\s*(englisch|english)\b/i.test(document.body.innerText || ''));
    const want = en ? /^\s*english\s*$/i : /^\s*deutsch\s*$/i, lab = en ? 'English' : 'Deutsch';
    const links = [...document.querySelectorAll('a')].filter((a) => want.test(a.textContent || '') && /downloads?\s*:/i.test((a.parentElement && a.parentElement.textContent) || (a.closest('p,div,li') || {}).textContent || ''));
    // 1.40 (08.12.): nur über den sichtbaren Linktext wählen – „cubegolem.de“ in der Adresse zählte sonst als „de“ und holte die englische/zweisprachige Datei
    const a = links[0] || [...document.querySelectorAll('a')].find((x) => want.test(x.textContent || '')) || [...document.querySelectorAll('a[href*="csv" i],a[href*="export" i]')].find((x) => (en ? /^\s*(english|englisch|en)\s*$/i : /^\s*(deutsch|german|de)\s*$/i).test(x.textContent || ''));
    if (!a || !a.href || /^javascript:/i.test(a.href)) throw new Error(`Link „${lab}“ im Reiter „CSV Export“ nicht gefunden. Bist du bei cubegolem.de angemeldet?`);
    const r = await fetch(a.href, { credentials: 'include' }); if (!r.ok) throw new Error('CSV-Export nicht ladbar (HTTP ' + r.status + ')');
    const buf = await r.arrayBuffer(); let t = new TextDecoder('utf-8').decode(buf); if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
    if (!/^\uFEFF?"?SKU"?;/.test(t)) throw new Error('Die Datei sieht nicht wie der Cubegolem-CSV-Export aus.');
    cgCache = { url: location.href, csv: t }; return t; };
  // Daten der Seite im Format der Burst-Artikelliste (Artikelliste.csv), damit die App beides gleich verarbeitet
  const bsCsv = () => { const P = bsPairs(), v = (re) => { const k = Object.keys(P).find((x) => re.test(x)); return k ? P[k].v : ''; };
    if (!v(/^artikelnummer$/)) throw new Error('Auf dieser Burst-Seite wurden keine Artikeldaten gefunden.');
    if (!v(/^(hp|ihr preis)$/)) throw new Error('Keine Preise auf der Seite: Bitte bei Burst anmelden und die Seite neu laden.');
    const tbl = P.artikelnummer.tr.closest('table'), hk = Object.keys(P).find((x) => /^hersteller$/.test(x));
    const maker = hk ? (P[hk].v.split('\n')[0] || '').trim() : '';
    // Langtext: längster Textblock nach der Tabelle (ohne Fußzeile/Anmeldehinweis)
    const noDesc = [...document.querySelectorAll('div,p,td,span,em,i')].some((e) => !e.children.length && /^\(\s*keine beschreibung\s*\)$/i.test((e.textContent || '').trim())); /* 1.55: Burst zeigt „(keine Beschreibung)“ → kein Langtext */
    let desc = ''; if (!noDesc) for (const el of document.querySelectorAll('div,section,article,p,td')) { if (!tbl || el.contains(tbl) || !(tbl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || el.closest('nav,header,footer,.modal,table')) continue;
      /* 1.55 (Tommy, 12.12.: P0044914 bekam „EK … · Marge … / Zur Liste / In etron anlegen“ als Langtext): unsere Leiste/Prüffeld nie lesen */ if (el.closest('[data-vbbox],[data-vbcheck],[data-vbnote]') || el.querySelector('[data-vbbox],[data-vbcheck],[data-vbnote]') || (box && (box.contains(el) || el.contains(box)))) continue;
      const t = (el.innerText || '').replace(/^\s*(Preise nur für Händler sichtbar\.?|Bitte anmelden|Merkliste|Bestellen)\s*$/gim, '').trim(); if (t.length > desc.length && t.length > 40 && !/Impressum|Datenschutz/.test(t)) desc = t; }
    if (/^\(?\s*keine beschreibung\s*\)?$/i.test(desc.trim())) desc = '';
    // 1.44 (Tommy, 10.12.: Bilder anderer Artikel wie „Bordeaux“ landeten in der Galerie): nur Bilder im Bereich der Artikeltabelle
    // (erster Vorfahr der Tabelle mit Burst-Bildern) und nie Bilder, die auf eine andere Artikelseite verlinken
    const curId = new URLSearchParams(location.search).get('articleid') || '', isUp = (im) => { const a = im.closest('a'); return /\/uploadimg\//.test((a && a.href) || '') || /\/uploadimg\//.test(im.currentSrc || im.src || ''); };
    const foreign = (im) => { for (let a = im.closest('a'); a; a = a.parentElement && a.parentElement.closest('a')) { const m = /[?&]articleid=(\d+)/.exec(a.href || ''); if (m && m[1] !== curId) return true; } const c = im.closest('[data-articleid]'); return !!(c && c.getAttribute('data-articleid') !== curId); };
    let area = null; for (let el = tbl && tbl.parentElement; el && el !== document.body; el = el.parentElement) if ([...el.querySelectorAll('img')].some((im) => isUp(im) && !foreign(im))) { area = el; break; }
    const imgs = []; for (const im of (area || document).querySelectorAll('img')) { if (foreign(im)) continue; const a = im.closest('a'), href = a && /\.(jpe?g|png|webp)(\?|$)/i.test(a.href || '') ? a.href : '', u = /\/uploadimg\//.test(href) ? href : (im.currentSrc || im.src || ''); if (/\/uploadimg\//.test(u) && !imgs.includes(u)) imgs.push(u); }
    const q = (x) => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
    const H = ['Artikelnummer', 'Name', 'Beschreibung', 'Sprache', 'EAN/ISBN', 'Mehrwertsteuersatz', 'Empfohlener Verkaufspreis', 'Erscheinungstermin', 'Erstverkaufstag', 'Aktueller Preis', 'Rabatt', 'Ihr Preis', 'Hersteller Name1', 'Bilder', 'Shop URL', 'Hersteller Adresse'];
    const D = [v(/^artikelnummer$/), v(/^name$/).replace(/\s+/g, ' '), desc.slice(0, 8000), v(/^sprache$/), v(/^ean/), v(/^mehrwertsteuer/), v(/(gebundener|empf\w*\.?|unverbindl\w*)\s*(vk|verkaufspreis)|^uvp$/), v(/^erscheinungstermin$/), v(/^erstverkaufstag$/), v(/^hp$/), v(/^rabatt$/), v(/^ihr preis$/), maker, imgs.slice(0, 12).join('\n'), location.href.split('#')[0], hk ? P[hk].v.trim().slice(0, 600) : '' /* 1.47: ganzer Herstellerblock (Adresse, Link) für die Verantwortliche Person */];
    return H.join(',') + '\n' + D.map(q).join(',') + '\n'; };
  const send = (mode, btn, extra) => {
    if (isBs && !(extra && extra.bcsv)) { let bcsv; try { bcsv = bsCsv(); } catch (e) { alert(e.message || String(e)); return; } send(mode, btn, { ...(extra || {}), bcsv }); return; }
    if (isCgDe && !(extra && extra.csv)) { const o = btn.textContent; btn.disabled = true; btn.textContent = '… lese CSV-Export';
      cgCsv().then((csv) => { btn.disabled = false; btn.textContent = o; send(mode, btn, { ...(extra || {}), csv }); }, (e) => { btn.disabled = false; btn.textContent = o; alert(e.message || String(e)); }); return; }
    const old = btn.textContent; btn.disabled = true;
    const vk = pr(box && box.querySelector('input') && box.querySelector('input').value);
    chrome.runtime.sendMessage({ type: 'queue_add', mode, url: location.href.split('#')[0], name: name(), ...(vk ? { vk } : {}), ...(extra || {}) }, (r) => {
      btn.disabled = false;
      if (chrome.runtime.lastError || !r || r.error) { btn.textContent = 'Fehler'; setTimeout(() => { btn.textContent = old; }, 2500); return; }
      if (r.auto) { btn.textContent = '… wird in etron angelegt'; btn.disabled = true; waitResult(btn, old); return; }
      if (mode === 'list') { btn.textContent = `✓ in der Liste (${r.n})`; setTimeout(() => { btn.textContent = old; }, 2500); }
      else { btn.textContent = '✓ App geöffnet'; setTimeout(() => { btn.textContent = old; }, 2500); }
    });
  };
  // 1.14: VK direkt eintragen + Marge (Tommy, 29.11.). EK wird grob von der Seite gelesen (nur Anzeige, die App liest genau).
  const pr = (t) => { const x = String(t || '').trim().replace(/[€\s]/g, ''); if (!x) return null; const v = +(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : x); return isNaN(v) || v <= 0 ? null : v; };
  const ekGuess = () => { const T = (document.body.innerText || '').replace(/[ \t\u00a0]+/g, ' '); const P = /(?:€\s*(\d{1,5}(?:\.\d{3})*,\d{2})|(\d{1,5}(?:\.\d{3})*,\d{2})\s*€)/g; const all = (seg) => [...seg.matchAll(P)].map((m) => pr(m[1] || m[2])).filter(Boolean);
    if (/blackfire\.eu/.test(location.host)) { const i = T.search(/\n\s*Price\s*\n/i); if (i < 0) return null; let seg = T.slice(i, i + 400); const j = seg.search(/price per|excl\.?\s*tax/i); if (j > 0) seg = seg.slice(0, j); seg = seg.replace(/(\d),\s*\n?\s*(\d{2})\b/g, '$1,$2'); const p = all(seg); return p.length >= 2 && p[0] > p[1] ? p[1] : p[0] || null; }
    // Asmodee: Netto-Preis vor „Exkl. … MwSt.“, Rabatt aus „Der Rabatt von 11% …“
    if (/asmodee\.de/.test(location.host)) { const m = T.match(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€\s*\n?\s*Exkl/i); if (!m) return null; const d = T.match(/Rabatt von (\d{1,2}(?:,\d+)?)\s*%/i); const p = pr(m[1]); return d ? Math.round(p * (100 - pr(d[1])) ) / 100 : p; }
    // 1.41: Burst „Ihr Preis 8,51 €“ (HP − Rabatt)
    if (isBs) { const P = bsPairs(); return pr(((P['ihr preis'] || P.hp || {}).v || '').replace(/[^\d,.]/g, '')); }
    // 1.53: Pegasus „Dein Preis: 14,29 € (-12 %)“ (angemeldet, exkl. MwSt.)
    if (/pegasus\.de$/.test(location.host)) { const m = T.match(/Dein\s*Preis\s*:?\s*(\d{1,5}(?:\.\d{3})*,\d{2})/i); return m ? pr(m[1]) : null; }
    // 1.31: Amigo „Nettoeinzelpreis 13,49 €“
    if (/amigo-webshop\.de/.test(location.host)) { const m = T.match(/Nettoeinzelpreis\s*:?\s*(\d{1,5}(?:\.\d{3})*,\d{2})/i); return m ? pr(m[1]) : null; }
    // 1.30: Cubegolem „9,82 € Base Price: 13,09 €“ → EK = erster Preis vor „Base Price“ (Tommy, 30.11.)
    if (/cubegolem\.(si|de)/.test(location.host)) { const i = T.search(/base price|basis-?preis/i); if (i >= 0) { const p = all(T.slice(Math.max(0, i - 120), i)); return p.length ? p[p.length - 1] : null; }
      // 1.39: Vorbestellartikel ohne Basis-Preis (Tommy, 08.12.): angezeigter Preis vor „Vorbestellung“/„In den Warenkorb“ = Netto-EK
      const B = /\n\s*(vorbestellung|vorbestellen|in den warenkorb|pre-?order|add to cart)\s*\n/gi; let b; while ((b = B.exec(T))) { const p = all(T.slice(Math.max(0, b.index - 160), b.index)); if (p.length) return p[p.length - 1]; } return null; }
    if (/heo\.com/.test(location.host)) { const L = T.split('\n').filter((l) => /\d,\d{2}\s*€/.test(l)); const bi = L.findIndex((l) => /basispreis/i.test(l)); const l = bi > 0 ? L[bi - 1] : L[0]; return l ? all(l)[0] || null : null; }
    return null; };
  const unitN = () => { const m = name().match(/\((\d{1,3})\s*(decks?|tins?|bundles?|blister)\)/i); return m && +m[1] > 1 ? { n: +m[1], u: /deck/i.test(m[2]) ? 'Deck' : /tin/i.test(m[2]) ? 'Tin' : /bundle/i.test(m[2]) ? 'Bundle' : 'Blister' } : null; };
  const fmt = (x) => x.toFixed(2).replace('.', ',');
  const marge = (inp, out) => { const vk = pr(inp.value); let ek = ekGuess(); const un = unitN(); if (ek && un) ek = ek / un.n;
    if (!ek) { out.textContent = vk ? 'EK nicht erkannt' : ''; return; }
    if (!vk) { out.textContent = `EK${un ? ' je ' + un.u : ''} ${fmt(ek)} €`; return; }
    const net = vk / (isBs && /^7/.test(((bsPairs().mehrwertsteuersatz) || {}).v || '') ? 1.1 : 1.2), m = net - ek; /* 1.41: Burst-Bücher 10 % USt */ out.textContent = `EK ${fmt(ek)} € · Marge ${fmt(m)} € (${Math.round(m / net * 100)} %)`; out.style.color = m < 0 ? '#b00' : '#1a7f37'; };
  // 1.25: Prüfung vor dem Anlegen (Tommy, 30.11.): Kategorie und Webshop-Kategorie zeigen, ändern, dann „Jetzt anlegen“
  const check = (pv, btn) => { const old = box && box.querySelector('[data-vbcheck]'); if (old) old.remove(); const n = document.querySelector('[data-vbnote]'); if (n) n.remove();
    const d = document.createElement('div'); d.setAttribute('data-vbcheck', '1'); d.style.cssText = 'position:absolute;right:0;bottom:calc(100% + 8px);width:400px;background:#fff;color:#222;border-radius:8px;padding:10px 12px;box-shadow:0 2px 10px rgba(0,0,0,.35);font:13px/1.35 system-ui,sans-serif;border-left:4px solid #d4a106';
    box.style.position = 'fixed'; const t = (tag, txt, css) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (css) e.style.cssText = css; return e; };
    const ex = pv.exists && pv.exists.id ? pv.exists : null; d.style.cssText += ';max-height:80vh;overflow:auto'; /* 1.56: auch beim Neuanlegen (mit Booster-Karte wurde es zu hoch) */
    d.appendChild(t('div', ex ? 'Gibt es schon in etron:' : 'Bitte prüfen:', 'font-weight:600;margin-bottom:4px'));
    // 1.42 (Tommy, 08.12.): vorhandenen Artikel direkt hier ergänzen – Abweichungen anhaken, Kategorie/Webshop/GPSR ändern, „Übernehmen“
    const optC = []; if (ex) { const a = t('a', `${ex.name} (ID ${ex.id}${ex.why ? ', ' + ex.why : ''})`, 'display:block;font-weight:600;color:#1a7f37;margin-bottom:6px'); if (ex.link) { a.href = ex.link; a.target = '_blank'; a.rel = 'noopener'; } d.appendChild(a);
      if (!(pv.opts || []).length) d.appendChild(t('div', 'Alles gleich, nichts zu ergänzen (außer du änderst unten etwas).', 'color:#1a7f37;margin-bottom:4px'));
      for (const o of pv.opts || []) { const l = t('label', '', 'display:flex;gap:6px;align-items:flex-start;margin:3px 0;font-size:12.5px;color:#222;cursor:pointer'); const c = t('input'); c.type = 'checkbox'; c.checked = !!o.def; c.style.margin = '2px 0 0'; c.dataset.k = o.k; l.appendChild(c);
        const sp = t('span'); sp.appendChild(t('b', o.lab, /abweichend|ersetzen/.test(o.lab) ? 'color:#b00' : '')); if (o.cur || o.neu) sp.appendChild(t('span', `: ${o.cur ? o.cur + ' → ' : ''}${o.neu}`, 'color:#444')); l.appendChild(sp); d.appendChild(l); optC.push(c); }
      if ((pv.skip || []).length) d.appendChild(t('div', 'Nicht möglich: ' + pv.skip.join(' · '), 'font-size:11px;color:#777;margin:2px 0')); } /* 1.32: Name änderbar (Tommy, 30.11.) */ const nmIn = t('input', '', 'width:100%;box-sizing:border-box;border:1px solid #bbb;border-radius:4px;padding:5px;font:600 13px system-ui,sans-serif;color:#222;background:#fff;margin-bottom:6px'); nmIn.value = pv.name || ''; for (const ev of ['keydown', 'keyup', 'keypress']) nmIn.addEventListener(ev, (e) => e.stopPropagation()); if (!ex) d.appendChild(nmIn);
    const vat = pv.vat > 1 && pv.vat < 1.3 ? pv.vat : 1.2; let vkIn = null, lowC = null, lowL = null, onChg = () => {}; const mOut = t('div', '', 'font-size:12px;margin:2px 0 6px');
    if (ex || !pv.vkEdit) { /* ohne vkEdit: App noch vor vb-v358, die den VK aus dem Prüffeld nicht übernimmt */ if (pv.vk || pv.ek) d.appendChild(t('div', `VK ${pv.vk ? fmt(pv.vk) + ' €' : '–'} · EK ${pv.ek ? fmt(pv.ek) + ' €' : '–'}${pv.vk && pv.ek ? ` · Marge ${Math.round((pv.vk / vat - pv.ek) / (pv.vk / vat) * 100)} %` : ''}`, 'margin-bottom:6px;color:#444')); }
    else { /* 1.56 (Tommy, 12.12.: alles über die Lieferantenseite, Mitarbeiter sollen sehen, was wir verdienen): VK hier eintragen/ändern, EK und Marge live */
      const r = t('div', '', 'display:flex;gap:8px;align-items:center'); r.appendChild(t('span', pv.disp ? 'VK Display' : 'VK brutto', 'font-size:12px;color:#555')); vkIn = t('input', '', 'width:90px;border:1px solid #bbb;border-radius:4px;padding:4px 6px;font:600 13px system-ui,sans-serif;color:#222;background:#fff'); vkIn.type = 'text'; vkIn.inputMode = 'decimal'; vkIn.placeholder = '€'; vkIn.value = pv.vk ? fmt(pv.vk) : '';
      for (const ev of ['keydown', 'keyup', 'keypress']) vkIn.addEventListener(ev, (e) => e.stopPropagation()); r.appendChild(vkIn); r.appendChild(t('span', '€', 'color:#555')); d.appendChild(r); d.appendChild(mOut);
      lowL = t('label', '', 'display:none;gap:6px;align-items:flex-start;margin:0 0 6px;font-size:12.5px;color:#b00;cursor:pointer'); lowC = t('input'); lowC.type = 'checkbox'; lowC.style.margin = '2px 0 0'; lowL.appendChild(lowC); lowL.appendChild(t('span', 'VK liegt unter dem EK: trotzdem so anlegen')); d.appendChild(lowL); lowC.addEventListener('change', () => onChg()); }
    /* 1.56 (Tommy, 18.12.): Booster-Display komplett hier – klar zeigen, dass 2 Artikel entstehen, Booster mit eigenem VK/EK/Marge */
    let bNm = null, bVkIn = null; const bOut = t('div', '', 'font-size:12px;margin-top:2px');
    if (vkIn && pv.disp) { const c = t('div', '', 'margin:2px 0 8px;padding:6px 8px;border:1px solid #e3c15a;border-radius:6px;background:#fffbea');
      c.appendChild(t('div', `Display erkannt: es werden 2 Artikel angelegt`, 'font-weight:600;margin-bottom:2px')); c.appendChild(t('div', `1. Booster (einzeln verkauft) · 2. Display = Set aus ${pv.disp.n} Boostern (Name/VK oben). Kategorie, Webshop und Beschreibung gelten für beide, das Bild nur das Display.`, 'font-size:12px;color:#555;margin-bottom:4px'));
      bNm = t('input', '', 'width:100%;box-sizing:border-box;border:1px solid #bbb;border-radius:4px;padding:4px 6px;font:13px system-ui,sans-serif;color:#222;background:#fff;margin-bottom:4px'); bNm.value = pv.disp.bName || ''; c.appendChild(t('div', 'Name Booster', 'font-size:12px;color:#555')); c.appendChild(bNm);
      const r2 = t('div', '', 'display:flex;gap:8px;align-items:center'); r2.appendChild(t('span', 'VK Booster', 'font-size:12px;color:#555')); bVkIn = t('input', '', 'width:80px;border:1px solid #bbb;border-radius:4px;padding:4px 6px;font:600 13px system-ui,sans-serif;color:#222;background:#fff'); bVkIn.inputMode = 'decimal'; bVkIn.value = pv.disp.bvk ? fmt(pv.disp.bvk) : ''; r2.appendChild(bVkIn); r2.appendChild(t('span', '€', 'color:#555')); c.appendChild(r2); c.appendChild(bOut);
      for (const el of [bNm, bVkIn]) for (const ev of ['keydown', 'keyup', 'keypress']) el.addEventListener(ev, (e) => e.stopPropagation()); d.appendChild(c); }
    const bVal = () => { const v = bVkIn ? pr(bVkIn.value) : null; return v ? half(v) : null; };
    const bUpd = () => { if (!bVkIn) return; const v = pr(bVkIn.value), vr = bVal(), ek = pv.disp.bek; bVkIn.style.borderColor = v ? '#bbb' : '#b00';
      if (!v) { bOut.textContent = 'Bitte VK Booster eintragen' + (ek ? ` (EK ${fmt(ek)} € netto)` : ''); bOut.style.color = '#b00'; return; }
      const net = vr / vat, m = ek ? net - ek : null; bOut.textContent = (m == null ? 'EK nicht bekannt' : `EK ${fmt(ek)} € netto · Marge ${fmt(m)} € (${Math.round(m / net * 100)} %)`) + (Math.abs(vr - v) > 0.001 ? ` · wird auf ${fmt(vr)} € aufgerundet` : ''); bOut.style.color = m == null ? '#555' : m < 0 ? '#b00' : '#1a7f37'; bLow = m != null && m < 0; };
    let bLow = false;
    if (bVkIn) { bUpd(); bVkIn.addEventListener('input', () => { if (lowC) lowC.checked = false; bUpd(); vkUpd(); onChg(); }); }
    const vkVal = () => { const v = vkIn ? pr(vkIn.value) : null; return v ? half(v) : null; };
    const vkUpd = () => { if (!vkIn) return; const v = pr(vkIn.value), vr = vkVal(); vkIn.style.borderColor = v ? '#bbb' : '#b00';
      if (!v) { mOut.textContent = 'Bitte Verkaufspreis eintragen' + (pv.ek ? ` (EK ${fmt(pv.ek)} € netto)` : ''); mOut.style.color = '#b00'; lowL.style.display = 'none'; return; }
      const net = vr / vat, m = pv.ek ? net - pv.ek : null, rd = Math.abs(vr - v) > 0.001 ? ` · wird auf ${fmt(vr)} € aufgerundet` : '';
      mOut.textContent = m == null ? 'EK nicht bekannt, keine Marge' + rd : `EK ${fmt(pv.ek)} € netto · Marge ${fmt(m)} € (${Math.round(m / net * 100)} %)` + rd; mOut.style.color = m == null ? '#555' : m < 0 ? '#b00' : '#1a7f37';
      const low = (m != null && m < 0) || bLow; lowL.style.display = low ? 'flex' : 'none'; if (!low) lowC.checked = false; };
    if (vkIn) { vkUpd(); vkIn.addEventListener('input', () => { lowC.checked = false; vkUpd(); onChg(); }); }
    const vkBad = () => !vkIn ? '' : !vkVal() ? 'Verkaufspreis' : bVkIn && !bVal() ? 'VK Booster' : lowL.style.display !== 'none' && !lowC.checked ? 'Haken „VK unter EK“' : '';
    const mkChk = (label, on) => { const l = t('label', '', 'display:flex;gap:6px;align-items:center;margin:4px 0;font-size:13px;color:#222;cursor:pointer'); const c = t('input'); c.type = 'checkbox'; c.checked = !!on; c.style.margin = '0'; l.appendChild(c); l.appendChild(t('span', label)); d.appendChild(l); return c; };
    // 1.33: Bild prüfen, eigenes Bild wählen / einfügen / hineinziehen (Tommy, 30.11.: bei Cubegolem kommt oft das falsche Bild)
    let ownImg = ''; const ib = t('div', '', 'display:flex;gap:8px;align-items:center;margin:4px 0 6px'); const th = t('img', '', 'width:64px;height:64px;object-fit:contain;border:1px solid #ddd;border-radius:4px;background:#fafafa'); th.alt = ''; if (pv.imgUrl) th.src = pv.imgUrl; else th.style.visibility = 'hidden';
    const ic = t('div', '', 'flex:1;font-size:12px;color:#444'); const useL = t('label', '', 'display:flex;gap:6px;align-items:center;cursor:pointer;color:#222'); const cImg = t('input'); cImg.type = 'checkbox'; cImg.checked = !!(pv.imgUrl || pv.img); cImg.style.margin = '0'; useL.appendChild(cImg); useL.appendChild(t('span', pv.imgUrl || pv.img ? 'Bild übernehmen' : 'kein Bild gefunden')); ic.appendChild(useL);
    const zone = t('div', 'Eigenes Bild: hier klicken und Strg+V, hineinziehen oder', 'margin-top:4px;border:1px dashed #999;border-radius:4px;padding:4px 6px;cursor:text;outline:none'); zone.tabIndex = 0; const fi = t('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.style.cssText = 'font-size:11px;max-width:100%;margin-top:3px';
    const takeImg = (file) => { if (!file || !/^image\//.test(file.type)) return; createImageBitmap(file).then((bmp) => { const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height); ownImg = cv.toDataURL('image/jpeg', 0.9); th.src = ownImg; th.style.visibility = 'visible'; cImg.checked = true; useL.lastChild.textContent = 'eigenes Bild übernehmen'; }).catch(() => alert('Bild konnte nicht gelesen werden.')); };
    fi.addEventListener('change', () => takeImg(fi.files && fi.files[0])); zone.addEventListener('paste', (e) => { const it = [...(e.clipboardData ? e.clipboardData.items : [])].find((x) => /^image\//.test(x.type)); if (it) { e.preventDefault(); takeImg(it.getAsFile()); } });
    for (const ev of ['keydown', 'keyup', 'keypress']) zone.addEventListener(ev, (e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); });
    for (const el of [zone, th]) { el.addEventListener('dragover', (e) => { e.preventDefault(); zone.style.borderColor = '#1a7f37'; }); el.addEventListener('drop', (e) => { e.preventDefault(); zone.style.borderColor = '#999'; const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) takeImg(f); }); }
    zone.appendChild(fi); ic.appendChild(zone); ib.appendChild(th); ib.appendChild(ic); if (!ex) d.appendChild(ib);
    // 1.45 (Tommy, 10.12.): Galerie-Bilder vor dem Anlegen/Übernehmen zeigen, falsche mit ✕ herausnehmen
    const galKeep = new Set(pv.gal || []); if ((pv.gal || []).length) { const gh = t('div', '', 'font-size:12px;color:#555;margin:2px 0'), gw = t('div', '', 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px'); const ghUpd = () => { gh.textContent = `Galerie: ${galKeep.size} von ${pv.gal.length} Bildern (✕ nimmt ein Bild heraus)`; }; ghUpd();
      for (const u of pv.gal) { const c = t('div', '', 'position:relative;width:52px;height:52px;border:1px solid #ddd;border-radius:4px;background:#fafafa'); const im = t('img', '', 'width:100%;height:100%;object-fit:contain'); im.src = u; im.alt = ''; im.title = u.split('/').pop(); const x = t('span', '✕', 'position:absolute;top:-6px;right:-6px;width:16px;height:16px;line-height:16px;text-align:center;border-radius:50%;background:#b00;color:#fff;font-size:10px;cursor:pointer'); x.dataset.gal = '1';
        x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const on = galKeep.has(u); if (on) galKeep.delete(u); else galKeep.add(u); c.style.opacity = on ? '0.25' : '1'; x.textContent = on ? '↺' : '✕'; x.style.background = on ? '#1a7f37' : '#b00'; ghUpd(); }; c.appendChild(im); c.appendChild(x); gw.appendChild(c); }
      d.appendChild(gh); d.appendChild(gw); }
    const galArg = () => ((pv.gal || []).length && galKeep.size !== pv.gal.length ? { galKeep: [...galKeep] } : {});
    const cPub = ex ? { checked: !!pv.publish } : mkChk('Im Webshop veröffentlichen', pv.publish), cOos = !ex && pv.oosOk ? mkChk('Nicht vorrätig: Verkauf fortsetzen', pv.oos) : null;
    const mkSel = (label, list, val, emptyTxt) => { const l = t('label', '', 'display:block;margin:4px 0'); l.appendChild(t('div', label, 'font-size:12px;color:#555'));
      const sel = t('select', '', 'width:100%;border:1px solid #bbb;border-radius:4px;padding:4px;font:13px system-ui,sans-serif;color:#222;background:#fff'); const o0 = t('option', emptyTxt); o0.value = ''; sel.appendChild(o0);
      for (const x of list.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'))) { const o = t('option', x.name); o.value = String(x.id); sel.appendChild(o); }
      sel.value = val || ''; if (val && sel.value !== String(val)) { const o = t('option', 'ID ' + val); o.value = String(val); sel.appendChild(o); sel.value = String(val); }
      sel.addEventListener('keydown', (e) => e.stopPropagation());
      // 1.26: Suchfeld (z. B. „Riftbound“): filtert die Auswahl, bei genau einem Treffer wird er gewählt (Tommy, 30.11.)
      const q = t('input', '', 'width:100%;box-sizing:border-box;border:1px solid #bbb;border-radius:4px;padding:4px;font:13px system-ui,sans-serif;color:#222;background:#fff;margin-bottom:3px'); q.placeholder = 'suchen …';
      for (const ev of ['keydown', 'keyup', 'keypress']) q.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'keydown' && e.key === 'Enter') { e.preventDefault(); const f = [...sel.options].find((o) => o.value && !o.hidden); if (f) sel.value = f.value; } });
      q.addEventListener('input', () => { const w = q.value.trim().toLowerCase(); let n = 0, first = null; for (const o of sel.options) { const ok = !w || !o.value || o.textContent.toLowerCase().includes(w); o.hidden = !ok; if (ok && o.value) { n++; if (!first) first = o; } } if (w && n === 1) sel.value = first.value; else if (w && first && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) sel.value = first.value; });
      l.appendChild(q); l.appendChild(sel); d.appendChild(l); return sel; };
    chrome.runtime.sendMessage({ type: 'pubs_get' }, (L) => { if (chrome.runtime.lastError || !L) L = { pubs: [], cats: [] };
      const sc = mkSel('Produktkategorie', L.cats || [], pv.categ, '– keine –'), sp = mkSel('Webshop-Kategorie', L.pubs || [], pv.pub, '– keine –'), sp2 = mkSel('2. Webshop-Kategorie (optional)', L.pubs || [], pv.pub2 || '', '– keine –');
      /* 1.42: Verantwortliche Person (GPSR) prüfen/ändern (Tommy, 08.12.: Ultra-Pro-Deckbox bekam Games Workshop) */ const sr = mkSel('Verantwortliche Person (GPSR)' + (pv.maker ? ' · Hersteller laut Seite: ' + pv.maker : ''), pv.resps || [], pv.resp || '', '– keine (Lieferant) –');
      /* 1.43 (Tommy, 10.12.): neu anlegen erst, wenn Produkt- und Webshop-Kategorie gewählt sind; Hinweis und Rahmen aktualisieren sich bei der Auswahl */
      /* 1.47 (Tommy, 10.12.): Hersteller laut Seite fehlt in etron → als Firma anlegen (Haken vorab gesetzt); Auswahl einer Firma oben nimmt den Haken weg */
      /* 1.54: ähnliche Firmen (z. B. „Ulisses Spiele …“) oben in der Auswahl, mit ≈ markiert */ for (const id of (pv.respSim || []).slice().reverse()) { const o = [...sr.options].find((x) => x.value === String(id)); if (o) { if (!/^≈ /.test(o.textContent)) o.textContent = '≈ ' + o.textContent; sr.insertBefore(o, sr.options[1] || null); } }
      let cNew = null; if (pv.respNew) { const l = t('label', '', 'display:flex;gap:6px;align-items:flex-start;margin:2px 0 4px;font-size:12.5px;color:#222;cursor:pointer'); cNew = t('input'); cNew.type = 'checkbox'; cNew.checked = !sr.value; cNew.style.margin = '2px 0 0'; l.appendChild(cNew);
        const sp0 = t('span'); sp0.appendChild(t('b', 'Hersteller neu in etron anlegen (Firma)' + ((pv.respSim || []).length ? ', oder oben eine ähnliche Firma wählen' : '') + ': ')); sp0.appendChild(t('span', pv.respNew)); l.appendChild(sp0); d.appendChild(l);
        const sync = () => { sr.style.opacity = cNew.checked ? '0.5' : '1'; }; sync(); cNew.addEventListener('change', () => { if (cNew.checked) sr.value = ''; sync(); }); sr.addEventListener('change', () => { if (sr.value) { cNew.checked = false; sync(); } }); }
      const respNewArg = () => (cNew && cNew.checked ? { respNew: true } : {});
      for (const h of (pv.hints || []).slice(0, 4)) d.appendChild(t('div', h, 'margin-top:6px;padding:4px 6px;border-radius:4px;background:#fff4ce;color:#6b4e00;font-size:12px')); /* 1.53 */
      const missO = (pv.miss || []).filter((m) => !/kategorie|verkaufspreis/i.test(m)); if (missO.length) d.appendChild(t('div', 'Fehlt noch: ' + missO.join(', '), 'margin-top:6px;color:#b00;font-size:12px'));
      const catW = t('div', '', 'margin-top:6px;color:#b00;font-size:12px;font-weight:600'); if (!ex) d.appendChild(catW);
      const catMiss = () => [!sc.value && 'Produktkategorie', !sp.value && 'Webshop-Kategorie'].filter(Boolean);
      const catUpd = () => { if (ex) return; const m = [...catMiss(), vkBad()].filter(Boolean); sc.style.borderColor = sc.value ? '#bbb' : '#b00'; sp.style.borderColor = sp.value ? '#bbb' : '#b00'; catW.textContent = m.length ? 'Bitte ergänzen: ' + m.join(', ') : ''; if (typeof ok !== 'undefined') { ok.style.opacity = m.length ? '0.5' : '1'; ok.style.cursor = m.length ? 'not-allowed' : 'pointer'; } };
      for (const s of [sc, sp]) s.addEventListener('change', catUpd); onChg = catUpd;
      const row = t('div', '', 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px'); const ok = t('button', ex ? 'Übernehmen' : 'Jetzt anlegen', 'padding:7px 12px;border:0;border-radius:6px;background:#1a7f37;color:#fff;cursor:pointer'); const no = t('button', 'Abbrechen', 'padding:7px 12px;border:0;border-radius:6px;background:#888;color:#fff;cursor:pointer');
      ok.type = no.type = 'button'; catUpd(); for (const s of [sc, sp]) { const q = s.previousElementSibling; if (q) q.addEventListener('input', catUpd); } no.onclick = () => d.remove(); ok.onclick = (e) => { e.preventDefault(); e.stopPropagation();
        if (ex) { const pick = optC.filter((c) => c.checked).map((c) => c.dataset.k); if (sc.value !== String(pv.categ || '')) pick.push('categ'); if (sp.value !== String(pv.pub || '') || sp2.value !== String(pv.pub2 || '')) pick.push('pub', 'pubx'); /* geänderte Webshop-Kategorie ersetzt die vorhandene */ if (sr.value !== String(pv.resp || '') || (cNew && cNew.checked)) pick.push('resp');
          if (!pick.length) { d.remove(); return; } d.remove(); send('one', btn, { confirm: true, ...galArg(), ...respNewArg(), pick: [...new Set(pick)], categ: sc.value ? +sc.value : 0, pub: sp.value ? +sp.value : 0, pub2: sp2.value ? +sp2.value : 0, resp: sr.value ? +sr.value : 0 }); return; }
        if (catMiss().length) { catUpd(); (sc.value ? sp : sc).previousElementSibling.focus(); return; } if (vkBad()) { catUpd(); (bVkIn && !bVal() ? bVkIn : vkIn).focus(); return; } d.remove(); send('one', btn, { confirm: true, ...galArg(), ...(vkIn ? { vkFix: vkVal(), ...(lowC.checked ? { vkLowOk: true } : {}) } : {}), ...(bVkIn ? { bVk: bVal(), bName: bNm.value.trim().slice(0, 200) } : {}), ...respNewArg(), resp: sr.value ? +sr.value : 0, categ: sc.value ? +sc.value : 0, pub: sp.value ? +sp.value : 0, pub2: sp2.value ? +sp2.value : 0, ...(nmIn.value.trim() && nmIn.value.trim() !== pv.name ? { nameFix: nmIn.value.trim().slice(0, 200) } : {}), publish: cPub.checked, ...(cOos ? { oos: cOos.checked } : {}), ...(cImg.checked && ownImg ? { imgData: ownImg } : {}), ...(!cImg.checked ? { noImg: true } : {}) }); };
      row.appendChild(no); row.appendChild(ok); d.appendChild(row); if (!(L.cats || []).length) d.appendChild(t('div', 'Auswahllisten fehlen: App einmal öffnen (Artikel anlegen), dann neu laden.', 'margin-top:6px;color:#b00;font-size:12px')); box.appendChild(d); }); };
  // 1.15: Ergebnis der Direkt-Anlage abwarten (bis 3 Minuten) und anzeigen
  const waitResult = (btn, old) => { const url = location.href.split('#')[0], t0 = Date.now();
    const note = (txt, ok, link) => { let n = box && box.querySelector('[data-vbnote]'); if (!n && box) { n = document.createElement('div'); n.setAttribute('data-vbnote', '1'); n.style.cssText = 'position:absolute;right:0;bottom:calc(100% + 8px);max-width:420px;background:#fff;color:#222;border-radius:8px;padding:8px 10px;box-shadow:0 2px 8px rgba(0,0,0,.3);font-size:13px;line-height:1.35'; box.style.position = 'fixed'; box.appendChild(n); }
      if (!n) return; n.textContent = txt; n.style.borderLeft = '4px solid ' + (ok ? '#1a7f37' : '#b00'); if (link) { const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' In etron öffnen'; a.style.color = '#1a7f37'; n.appendChild(a); }
      const x = document.createElement('span'); x.textContent = ' ✕'; x.style.cssText = 'cursor:pointer;color:#888;margin-left:6px'; x.onclick = () => n.remove(); n.appendChild(x); };
    const tick = () => chrome.runtime.sendMessage({ type: 'result_get', url }, (r) => {
      if (chrome.runtime.lastError) r = null;
      if (r && r.done && r.preview) { btn.disabled = false; btn.textContent = old; check(r.preview, btn); return; }
      if (r && r.done) { btn.disabled = false; btn.textContent = r.ok ? '✓ angelegt' : old; note(r.msg || (r.ok ? 'Angelegt.' : 'Nicht angelegt.'), r.ok, r.link); setTimeout(() => { btn.textContent = old; }, 4000); return; }
      if (r && r.msg) btn.textContent = '… ' + r.msg.slice(0, 40);
      if (Date.now() - t0 > 180000) { btn.disabled = false; btn.textContent = old; note('Keine Rückmeldung von der App. Ist die App „TCG Vorbestellungen“ in Chrome offen?', false); return; }
      setTimeout(tick, 1500); });
    setTimeout(tick, 1500); };
  // 1.48: EAN und SKU der Asmodee-Seite (Reiter „Weitere Informationen“)
  const asmIds = () => { const g = (re) => { for (const td of document.querySelectorAll('td[data-th],th+td')) { const k = td.getAttribute('data-th') || ((td.previousElementSibling || {}).textContent || ''); if (re.test(k.trim())) return (td.textContent || '').trim(); } return ''; };
    const t = document.body.innerText || ''; const ean = (g(/^(ean|gtin|barcode)/i) || (t.match(/\bEAN\s*:?\s*(\d{8,14})\b/i) || [])[1] || '').replace(/\D/g, '');
    const sku = (g(/^(sku|artikelnummer)/i) || ((document.querySelector('[itemprop="sku"]') || {}).textContent) || (t.match(/\bSKU#?\s*:?\s*([A-Z0-9][A-Z0-9._-]{2,})/i) || [])[1] || '').trim().split(/\s/)[0]; return { ean, sku }; };
  const half = (x) => Math.ceil(Math.round(x * 100) / 50 - 1e-9) / 2;
  const mkLine = (mk, inp, out) => { const t = (tag, txt, css) => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (css) e.style.cssText = css; return e; };
    const go = t('a', 'Marktpreise zeigen', 'color:#1a5fb4;cursor:pointer;text-decoration:underline'); mk.appendChild(go);
    const chip = (lab, x, extra) => { const w = t('span', '', 'display:inline-block;margin-right:8px'); w.appendChild(t('span', lab + ' ', 'color:#555'));
      if (x && x.price) { const b = t('a', fmt(x.price) + ' €', 'color:#1a7f37;font-weight:600;cursor:pointer'); b.title = 'Klick: als VK übernehmen (' + fmt(half(x.price)) + ' €)'; b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); inp.value = fmt(half(x.price)); marge(inp, out); }; w.appendChild(b);
        if (x.old) w.appendChild(t('span', ' statt ' + fmt(x.old) + ' €', 'color:#888;text-decoration:line-through'));
        if (x.url) { const l = t('a', ' ↗', 'color:#888;text-decoration:none'); l.href = x.url; l.target = '_blank'; l.rel = 'noopener'; l.title = 'Seite öffnen'; w.appendChild(l); } }
      else { const l = t(extra && extra.search ? 'a' : 'span', extra && extra.txt || '–', 'color:#888'); if (extra && extra.search) { l.href = extra.search; l.target = '_blank'; l.rel = 'noopener'; } w.appendChild(l); }
      return w; };
    const shopTxt = (x) => !x ? { txt: '…' } : x.wall ? { txt: 'Bot-Prüfung, selbst ansehen', search: x.search } : x.err ? { txt: 'Fehler', search: x.search } : { txt: 'nicht gefunden', search: x.search };
    const run = (force) => { const id = asmIds(); if (!id.ean && !id.sku) { mk.textContent = 'Marktpreise: keine EAN/SKU auf der Seite gefunden (Reiter „Weitere Informationen“).'; return; }
      mk.textContent = '… suche Marktpreise (Siren Games, Fantasywelt, heo, Burst)'; let shops = null, app = null; const url = location.href.split('#')[0];
      const draw = () => { mk.textContent = ''; mk.appendChild(t('span', 'Vergleich: ', 'font-weight:600'));
        mk.appendChild(chip('heo-UVP', app && app.heo, { txt: app ? app.heoNote || 'keine' : '…' })); mk.appendChild(chip('Burst', app && app.burst, { txt: app ? app.bsNote || 'keine' : '…' }));
        mk.appendChild(chip('Siren', shops && shops.siren && shops.siren.price ? shops.siren : null, shopTxt(shops && shops.siren))); mk.appendChild(chip('Fantasywelt', shops && shops.fw && shops.fw.price ? shops.fw : null, shopTxt(shops && shops.fw)));
        const r = t('a', '↻', 'color:#888;cursor:pointer;margin-left:2px'); r.title = 'neu suchen (sonst 7 Tage gemerkt)'; r.onclick = (e) => { e.preventDefault(); run(true); }; mk.appendChild(r); };
      chrome.runtime.sendMessage({ type: 'mkt_req', url, ean: id.ean, sku: id.sku, name: name(), force: !!force }, (r) => { shops = chrome.runtime.lastError || !r ? { siren: { err: 'keine Antwort' }, fw: { err: 'keine Antwort' } } : r.error ? { siren: { err: r.error }, fw: { err: r.error } } : r; draw(); });
      const t0 = Date.now(), tick = () => chrome.runtime.sendMessage({ type: 'mkt_get', url }, (r) => { if (!chrome.runtime.lastError && r && r.t >= t0 - 1000) { app = r; draw(); return; } if (Date.now() - t0 > 20000) { app = { heoNote: 'App nicht offen', bsNote: 'App nicht offen' }; draw(); return; } setTimeout(tick, 1500); }); setTimeout(tick, 1200); draw(); };
    go.onclick = (e) => { e.preventDefault(); e.stopPropagation(); run(false); }; };
  const show = () => {
    if (document.hidden) return; // Hintergrund-Tabs (Auslesen durch die App) bekommen keine Knöpfe
    // Asmodee: .html sind auch Kategorieseiten → nur mit „SKU#“ und Warenkorb-Knopf
    const on = PRODUCT.test(location.href) && (!/asmodee\.de$/.test(location.host) || (!!document.querySelector('.product-info-main,.product.attribute.sku,[itemprop="sku"]') || /\bSKU\b|Artikelnummer/i.test(document.body.innerText || '')) && (/in den warenkorb|vorbestellen|exkl\.?\s*\d+\s*%/i.test(document.body.innerText || '') || !!document.querySelector('#product-addtocart-button')));
    if (on && isBs && !bsPairs().artikelnummer) { if (box) { box.remove(); box = null; } return; }
    // 1.53: Pegasus – nur echte Produktseiten (Kaufbereich mit Artikelnummer), keine Kategorie-/Kontoseiten
    if (on && /pegasus\.de$/.test(location.host) && !(document.querySelector('.product-detail-buy') && /Artikelnummer/i.test(document.body.innerText || ''))) { if (box) { box.remove(); box = null; } return; }
    if (!on) { if (box) { box.remove(); box = null; } return; }
    if (box && document.body.contains(box)) return;
    box = document.createElement('div'); box.setAttribute('data-vbbox', '1');
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px;align-items:stretch;font:14px/1.2 system-ui,sans-serif';
    const mk = (txt, mode, bg) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
      b.style.cssText = `padding:10px 14px;border:0;border-radius:8px;background:${bg};color:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)`;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); send(mode, b); }); return b; };
    const vb = document.createElement('div'); vb.style.cssText = 'display:flex;flex-direction:column;justify-content:center;background:#fff;color:#222;border-radius:8px;padding:4px 8px;box-shadow:0 2px 8px rgba(0,0,0,.3);min-width:150px';
    const un = unitN(); const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.placeholder = `VK brutto${un ? ' je ' + un.u : ''} €`; inp.title = 'Verkaufspreis inkl. 20 % USt (optional)';
    inp.style.cssText = 'border:1px solid #bbb;border-radius:4px;padding:4px 6px;font:14px system-ui,sans-serif;width:140px;color:#222;background:#fff';
    const out = document.createElement('div'); out.style.cssText = 'font-size:12px;margin-top:3px;white-space:nowrap';
    inp.addEventListener('input', () => marge(inp, out)); inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); box.querySelectorAll('button')[1].click(); } }); inp.addEventListener('keyup', (e) => e.stopPropagation());
    vb.appendChild(inp); vb.appendChild(out);
    // 1.48 (Tommy, 10.12.): Asmodee nennt keine UVP → Vergleichspreise (heo-UVP, Burst, Siren Games, Fantasywelt); Klick übernimmt den Preis, aufgerundet auf ,50 bzw. ganze Euro
    if (/asmodee\.de$/.test(location.host)) { const mk = document.createElement('div'); mk.style.cssText = 'font-size:12px;margin-top:4px;max-width:340px;white-space:normal;line-height:1.5'; vb.appendChild(mk); mkLine(mk, inp, out); }
    box.appendChild(vb); setTimeout(() => marge(inp, out), 300);
    box.appendChild(mk('Zur Liste', 'list', '#555'));
    box.appendChild(mk('In etron anlegen', 'one', '#1a7f37'));
    document.body.appendChild(box);
  };
  show(); document.addEventListener('visibilitychange', show);
  // Seiten, die ohne Neuladen weiterblättern
  // 1.23: Asmodee baut die Produktseite erst nach dem Laden fertig → in der ersten Minute weiter prüfen
  const T0 = Date.now(); let last = location.href; setInterval(() => { if (location.href !== last) { last = location.href; show(); } else if (box && !document.body.contains(box)) { box = null; show(); } else if (!box && Date.now() - T0 < 60000) show(); }, 1000);
})();
