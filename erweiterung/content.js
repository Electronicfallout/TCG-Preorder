// 1.12: Knöpfe „In etron anlegen“ und „Zur Liste“ auf Produktseiten von heo und Cubegolem (Tommy, 29.11.), ab 1.13 auch Blackfire.
// Übergeben wird nur der Link der Seite und der angezeigte Produktname, an die eigene Erweiterung; nichts geht an Dritte.
(() => {
  const PRODUCT = /^https:\/\/((www\.)?heo\.com\/[a-z]{2}\/[a-z]{2}\/product\/[A-Za-z0-9-]+|(www\.)?cubegolem\.si\/(([a-z]{2})\/)?product\/[A-Za-z0-9%_.-]+\/?|(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/[A-Za-z0-9-]+-\d{3,8}|retail\.asmodee\.de\/[A-Za-z0-9-]+\.html)([?#].*)?$/i;
  let box = null;
  const name = () => ((document.querySelector('h1') || document.querySelector('[itemprop="name"]') || {}).textContent || document.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const send = (mode, btn) => {
    const old = btn.textContent; btn.disabled = true;
    const vk = pr(box && box.querySelector('input') && box.querySelector('input').value);
    chrome.runtime.sendMessage({ type: 'queue_add', mode, url: location.href.split('#')[0], name: name(), ...(vk ? { vk } : {}) }, (r) => {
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
    if (/heo\.com/.test(location.host)) { const L = T.split('\n').filter((l) => /\d,\d{2}\s*€/.test(l)); const bi = L.findIndex((l) => /basispreis/i.test(l)); const l = bi > 0 ? L[bi - 1] : L[0]; return l ? all(l)[0] || null : null; }
    return null; };
  const unitN = () => { const m = name().match(/\((\d{1,3})\s*(decks?|tins?|bundles?|blister)\)/i); return m && +m[1] > 1 ? { n: +m[1], u: /deck/i.test(m[2]) ? 'Deck' : /tin/i.test(m[2]) ? 'Tin' : /bundle/i.test(m[2]) ? 'Bundle' : 'Blister' } : null; };
  const fmt = (x) => x.toFixed(2).replace('.', ',');
  const marge = (inp, out) => { const vk = pr(inp.value); let ek = ekGuess(); const un = unitN(); if (ek && un) ek = ek / un.n;
    if (!ek) { out.textContent = vk ? 'EK nicht erkannt' : ''; return; }
    if (!vk) { out.textContent = `EK${un ? ' je ' + un.u : ''} ${fmt(ek)} €`; return; }
    const net = vk / 1.2, m = net - ek; out.textContent = `EK ${fmt(ek)} € · Marge ${fmt(m)} € (${Math.round(m / net * 100)} %)`; out.style.color = m < 0 ? '#b00' : '#1a7f37'; };
  // 1.15: Ergebnis der Direkt-Anlage abwarten (bis 3 Minuten) und anzeigen
  const waitResult = (btn, old) => { const url = location.href.split('#')[0], t0 = Date.now();
    const note = (txt, ok, link) => { let n = box && box.querySelector('[data-vbnote]'); if (!n && box) { n = document.createElement('div'); n.setAttribute('data-vbnote', '1'); n.style.cssText = 'position:absolute;right:0;bottom:calc(100% + 8px);max-width:420px;background:#fff;color:#222;border-radius:8px;padding:8px 10px;box-shadow:0 2px 8px rgba(0,0,0,.3);font-size:13px;line-height:1.35'; box.style.position = 'fixed'; box.appendChild(n); }
      if (!n) return; n.textContent = txt; n.style.borderLeft = '4px solid ' + (ok ? '#1a7f37' : '#b00'); if (link) { const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' In etron öffnen'; a.style.color = '#1a7f37'; n.appendChild(a); }
      const x = document.createElement('span'); x.textContent = ' ✕'; x.style.cssText = 'cursor:pointer;color:#888;margin-left:6px'; x.onclick = () => n.remove(); n.appendChild(x); };
    const tick = () => chrome.runtime.sendMessage({ type: 'result_get', url }, (r) => {
      if (chrome.runtime.lastError) r = null;
      if (r && r.done) { btn.disabled = false; btn.textContent = r.ok ? '✓ angelegt' : old; note(r.msg || (r.ok ? 'Angelegt.' : 'Nicht angelegt.'), r.ok, r.link); setTimeout(() => { btn.textContent = old; }, 4000); return; }
      if (r && r.msg) btn.textContent = '… ' + r.msg.slice(0, 40);
      if (Date.now() - t0 > 180000) { btn.disabled = false; btn.textContent = old; note('Keine Rückmeldung von der App. Ist die App „TCG Vorbestellungen“ in Chrome offen?', false); return; }
      setTimeout(tick, 1500); });
    setTimeout(tick, 1500); };
  const show = () => {
    if (document.hidden) return; // Hintergrund-Tabs (Auslesen durch die App) bekommen keine Knöpfe
    // Asmodee: .html sind auch Kategorieseiten → nur mit „SKU#“ und Warenkorb-Knopf
    const on = PRODUCT.test(location.href) && (!/asmodee\.de$/.test(location.host) || (!!document.querySelector('.product-info-main,.product.attribute.sku,[itemprop="sku"]') || /\bSKU\b|Artikelnummer/i.test(document.body.innerText || '')) && (/in den warenkorb|vorbestellen|exkl\.?\s*\d+\s*%/i.test(document.body.innerText || '') || !!document.querySelector('#product-addtocart-button')));
    if (!on) { if (box) { box.remove(); box = null; } return; }
    if (box && document.body.contains(box)) return;
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px;align-items:stretch;font:14px/1.2 system-ui,sans-serif';
    const mk = (txt, mode, bg) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
      b.style.cssText = `padding:10px 14px;border:0;border-radius:8px;background:${bg};color:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)`;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); send(mode, b); }); return b; };
    const vb = document.createElement('div'); vb.style.cssText = 'display:flex;flex-direction:column;justify-content:center;background:#fff;color:#222;border-radius:8px;padding:4px 8px;box-shadow:0 2px 8px rgba(0,0,0,.3);min-width:150px';
    const un = unitN(); const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.placeholder = `VK brutto${un ? ' je ' + un.u : ''} €`; inp.title = 'Verkaufspreis inkl. 20 % USt (optional)';
    inp.style.cssText = 'border:1px solid #bbb;border-radius:4px;padding:4px 6px;font:14px system-ui,sans-serif;width:140px;color:#222;background:#fff';
    const out = document.createElement('div'); out.style.cssText = 'font-size:12px;margin-top:3px;white-space:nowrap';
    inp.addEventListener('input', () => marge(inp, out)); inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); box.querySelectorAll('button')[1].click(); } }); inp.addEventListener('keyup', (e) => e.stopPropagation());
    vb.appendChild(inp); vb.appendChild(out); box.appendChild(vb); setTimeout(() => marge(inp, out), 300);
    box.appendChild(mk('Zur Liste', 'list', '#555'));
    box.appendChild(mk('In etron anlegen', 'one', '#1a7f37'));
    document.body.appendChild(box);
  };
  show(); document.addEventListener('visibilitychange', show);
  // Seiten, die ohne Neuladen weiterblättern
  // 1.23: Asmodee baut die Produktseite erst nach dem Laden fertig → in der ersten Minute weiter prüfen
  const T0 = Date.now(); let last = location.href; setInterval(() => { if (location.href !== last) { last = location.href; show(); } else if (box && !document.body.contains(box)) { box = null; show(); } else if (!box && Date.now() - T0 < 60000) show(); }, 1000);
})();
