// 1.49 (Tommy, 11.12.): Knopf „Name kopieren“ auf Cardmarket-Produktseiten.
// Kopiert den exakten Cardmarket-Produktnamen (für das etron-Feld „Hersteller-Link“) in die Zwischenablage,
// wahlweise mit Sprachkennung „;DE“ / „;EN“ für Sealed-Ware. Liest nur die Überschrift der Seite, sendet nichts weg.
(() => {
  if (document.getElementById('vb-cm-copy')) return;
  // nur Produkt-Detailseiten (/<sprache>/<spiel>/Products/<kategorie>/<produkt>), nicht Suche oder Kategorielisten
  const parts = location.pathname.split('/').filter(Boolean);
  if (parts.length < 5 || parts[2] !== 'Products' || /^search$/i.test(parts[3])) return;
  // Die Sync-Software und die App suchen mit dem englischen Namen: nur auf der englischen Seite kopieren
  const en = parts[0] === 'en';
  // Überschrift: nur der eigene Text der h1 (Cardmarket hängt Edition/Spiel als eigenes Element an)
  const title = () => {
    const h = document.querySelector('h1'); if (!h) return '';
    let t = ''; for (const n of h.childNodes) if (n.nodeType === Node.TEXT_NODE) t += n.textContent;
    t = t.replace(/\s+/g, ' ').trim();
    return t || (h.textContent || '').replace(/\s+/g, ' ').trim();
  };
  if (!title()) return;
  const box = document.createElement('div'); box.id = 'vb-cm-copy';
  box.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;background:#fff;border:1px solid #888;border-radius:8px;padding:8px 10px;box-shadow:0 2px 10px rgba(0,0,0,.25);font:13px system-ui,sans-serif;color:#111;max-width:360px';
  const mk = (label, suf) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.style.cssText = 'margin:2px 4px 2px 0;padding:4px 8px;border:1px solid #666;border-radius:5px;background:#f4f4f4;cursor:pointer;font:inherit';
    b.onclick = async () => { const v = title() + suf; try { await navigator.clipboard.writeText(v); msg.textContent = '✓ kopiert: ' + v; }
      catch (e) { msg.textContent = 'Kopieren nicht möglich, bitte markieren: ' + v; } };
    return b; };
  const head = document.createElement('div'); head.textContent = 'Cardmarket-Name für etron („Hersteller-Link“):'; head.style.cssText = 'font-weight:600;margin-bottom:4px';
  const msg = document.createElement('div'); msg.style.cssText = 'margin-top:4px;color:#2a6;word-break:break-word';
  const x = document.createElement('span'); x.textContent = '✕'; x.title = 'ausblenden'; x.style.cssText = 'float:right;cursor:pointer;margin-left:8px;color:#666'; x.onclick = () => box.remove();
  if (en) box.append(x, head, mk('📋 Name kopieren', ''), mk('… ;DE', ';DE'), mk('… ;EN', ';EN'), msg);
  else { const a = document.createElement('a'); a.href = '/en/' + parts.slice(1).join('/') + location.search; a.textContent = 'Zur englischen Seite wechseln';
    const t = document.createElement('div'); t.textContent = 'Der Name muss englisch sein (wie in der Cardmarket-Suche). '; t.appendChild(a); box.append(x, head, t); }
  document.body.appendChild(box);
})();
