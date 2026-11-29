// 1.12: Knöpfe „In etron anlegen“ und „Zur Liste“ auf Produktseiten von heo und Cubegolem (Tommy, 29.11.), ab 1.13 auch Blackfire.
// Übergeben wird nur der Link der Seite und der angezeigte Produktname, an die eigene Erweiterung; nichts geht an Dritte.
(() => {
  const PRODUCT = /^https:\/\/((www\.)?heo\.com\/[a-z]{2}\/[a-z]{2}\/product\/[A-Za-z0-9-]+|(www\.)?cubegolem\.si\/(([a-z]{2})\/)?product\/[A-Za-z0-9%_.-]+\/?|(www\.)?blackfire\.eu\/[a-z]{2}-[a-z]{2}\/[A-Za-z0-9-]+-\d{3,8})([?#].*)?$/i;
  let box = null;
  const name = () => ((document.querySelector('h1') || document.querySelector('[itemprop="name"]') || {}).innerText || document.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const send = (mode, btn) => {
    const old = btn.textContent; btn.disabled = true;
    chrome.runtime.sendMessage({ type: 'queue_add', mode, url: location.href.split('#')[0], name: name() }, (r) => {
      btn.disabled = false;
      if (chrome.runtime.lastError || !r || r.error) { btn.textContent = 'Fehler'; setTimeout(() => { btn.textContent = old; }, 2500); return; }
      if (mode === 'list') { btn.textContent = `✓ in der Liste (${r.n})`; setTimeout(() => { btn.textContent = old; }, 2500); }
      else { btn.textContent = '✓ App geöffnet'; setTimeout(() => { btn.textContent = old; }, 2500); }
    });
  };
  const show = () => {
    if (document.hidden) return; // Hintergrund-Tabs (Auslesen durch die App) bekommen keine Knöpfe
    const on = PRODUCT.test(location.href);
    if (!on) { if (box) { box.remove(); box = null; } return; }
    if (box && document.body.contains(box)) return;
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px;font:14px/1.2 system-ui,sans-serif';
    const mk = (txt, mode, bg) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
      b.style.cssText = `padding:10px 14px;border:0;border-radius:8px;background:${bg};color:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)`;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); send(mode, b); }); return b; };
    box.appendChild(mk('Zur Liste', 'list', '#555'));
    box.appendChild(mk('In etron anlegen', 'one', '#1a7f37'));
    document.body.appendChild(box);
  };
  show(); document.addEventListener('visibilitychange', show);
  // Seiten, die ohne Neuladen weiterblättern
  let last = location.href; setInterval(() => { if (location.href !== last) { last = location.href; show(); } else if (box && !document.body.contains(box)) { box = null; show(); } }, 1000);
})();
