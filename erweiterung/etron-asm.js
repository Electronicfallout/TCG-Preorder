// 1.59 (Tommy, 23.12.): Knopf „In Asmodee-Warenkorb“ in etron auf Asmodee-Angebotsanfragen/-Bestellungen (Einkauf).
// Öffnet nur unsere App mit dieser Bestellung (Vorschau mit VE-Vorschlag). In etron selbst wird nichts geändert.
(() => {
  const ID = 'vb-asm-btn';
  const poId = () => { const h = new URLSearchParams(location.hash.replace(/^#/, '')); return h.get('model') === 'purchase.order' && /^\d+$/.test(h.get('id') || '') ? h.get('id') : ''; };
  const partner = (f) => { const w = f.querySelector('[name="partner_id"]'); if (!w) return ''; const i = w.querySelector('input'); return (i && i.value) || w.textContent || ''; };
  // 1.60 (Tommy, 23.12.: „mach da einen Button wie auf der Herstellerseite“): Aussehen wie „In etron anlegen“, ohne etron-Klassen (die machen daraus einen blassen Text in Großbuchstaben)
  // 1.65 (Tommy, 29.12.): derselbe Knopf für die beiden Cubegolem-Shops. 1.69: Burst. Weitere Lieferanten: hier eine Zeile dazu.
  const SHOPS = [{ re: /asmodee/i, page: 'asmkorb', name: 'Asmodee' }, { re: /cube\s*golem/i, page: 'cgkorb', name: 'Cubegolem' }, { re: /burst/i, page: 'bskorb', name: 'Burst' }, { re: /blackfire/i, page: 'bfkorb', name: 'Blackfire' }, { re: /pegasus/i, page: 'pgkorb', name: 'Pegasus' }], shopOf = (f) => SHOPS.find((s) => s.re.test(partner(f)));
  const CSS = 'background:#1a7f37;color:#fff;border:0;border-radius:8px;padding:7px 14px;margin:2px 8px 2px 0;font:600 14px/1.2 system-ui,sans-serif;text-transform:none;white-space:nowrap;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.25)';
  function place() {
    const old = document.getElementById(ID), po = poId(), f = po && document.querySelector('.o_form_view');
    const shop = f && shopOf(f), bar = shop ? f.querySelector('.o_statusbar_buttons') || document.querySelector('.o_cp_action_menus') : null;
    if (!bar) { if (old) old.remove(); return; } if (old && old.parentElement === bar && old.dataset.page === shop.page) return; if (old) old.remove();
    const b = document.createElement('button'); b.id = ID; b.type = 'button'; b.dataset.page = shop.page; b.dataset.t0 = '🛒 In ' + shop.name + '-Warenkorb'; b.style.cssText = CSS; b.title = 'Öffnet die App „TCG Vorbestellungen“ mit dieser Bestellung: Mengen prüfen, dann in den ' + shop.name + '-Warenkorb legen';
    lock(b); b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); const id = poId(); if (!id) return;
      const dirty = document.querySelector('.o_form_button_save'); if (dirty && dirty.offsetParent && getComputedStyle(dirty.closest('.o_form_status_indicator_buttons') || dirty).visibility !== 'hidden') { b.textContent = '🛒 Bitte zuerst speichern'; setTimeout(() => { b.textContent = b.dataset.t0; }, 3000); return; }
      try { chrome.runtime.sendMessage({ type: 'asm_open', po: id, page: b.dataset.page }, (r) => { if (chrome.runtime.lastError || !r || r.error) { b.textContent = '🛒 Nicht geöffnet, bitte Seite neu laden'; } }); } catch (e) { b.textContent = '🛒 Bitte Seite neu laden (F5)'; } });
    bar.prepend(b); // vorne, sonst rutscht er bei schmalem Fenster allein in die zweite Zeile
  }
  // Solange der Planer läuft (von der App gestartet), ist der Knopf gesperrt und sagt, was gerade passiert
  let plan = 0;
  function lock(b) { b = b || document.getElementById(ID); if (!b) return; const on = plan && Date.now() - plan < 11 * 60e3; if (!on && !b.disabled) { if (!b.textContent) b.textContent = b.dataset.t0; return; } b.disabled = !!on; b.style.background = on ? '#8a6d00' : '#1a7f37'; b.style.cursor = on ? 'wait' : 'pointer'; b.textContent = on ? '⏳ Planer läuft, bitte warten (weiter in der App)' : b.dataset.t0; }
  try { chrome.storage.local.get('asmPl').then((o) => { plan = o.asmPl || 0; lock(); }); chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.asmPl) { plan = c.asmPl.newValue || 0; lock(); } }); } catch (e) {}
  setInterval(() => lock(), 30e3); // falls die App mitten im Planer geschlossen wurde
  let t = null; const later = () => { if (!t) t = setTimeout(() => { t = null; place(); }, 300); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true }); window.addEventListener('hashchange', later); place();
})();
