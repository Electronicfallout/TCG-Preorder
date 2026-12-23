// 1.59 (Tommy, 23.12.): Knopf „In Asmodee-Warenkorb“ in etron auf Asmodee-Angebotsanfragen/-Bestellungen (Einkauf).
// Öffnet nur unsere App mit dieser Bestellung (Vorschau mit VE-Vorschlag). In etron selbst wird nichts geändert.
(() => {
  const ID = 'vb-asm-btn';
  const poId = () => { const h = new URLSearchParams(location.hash.replace(/^#/, '')); return h.get('model') === 'purchase.order' && /^\d+$/.test(h.get('id') || '') ? h.get('id') : ''; };
  const partner = (f) => { const w = f.querySelector('[name="partner_id"]'); if (!w) return ''; const i = w.querySelector('input'); return (i && i.value) || w.textContent || ''; };
  function place() {
    const old = document.getElementById(ID), po = poId(), f = po && document.querySelector('.o_form_view');
    const bar = f && /asmodee/i.test(partner(f)) ? f.querySelector('.o_statusbar_buttons') || document.querySelector('.o_cp_action_menus') : null;
    if (!bar) { if (old) old.remove(); return; } if (old && old.parentElement === bar) return; if (old) old.remove();
    const b = document.createElement('button'); b.id = ID; b.type = 'button'; b.className = 'btn btn-secondary'; b.title = 'Öffnet die App „TCG Vorbestellungen“ mit dieser Bestellung: Mengen prüfen, dann in den Asmodee-Warenkorb legen';
    lock(b); b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); const id = poId(); if (!id) return;
      const dirty = document.querySelector('.o_form_button_save'); if (dirty && dirty.offsetParent && getComputedStyle(dirty.closest('.o_form_status_indicator_buttons') || dirty).visibility !== 'hidden') { b.textContent = '🛒 Bitte zuerst speichern'; setTimeout(() => { b.textContent = '🛒 In Asmodee-Warenkorb'; }, 3000); return; }
      try { chrome.runtime.sendMessage({ type: 'asm_open', po: id }, (r) => { if (chrome.runtime.lastError || !r || r.error) { b.textContent = '🛒 Nicht geöffnet, bitte Seite neu laden'; } }); } catch (e) { b.textContent = '🛒 Bitte Seite neu laden (F5)'; } });
    bar.appendChild(b);
  }
  // Solange der Planer läuft (von der App gestartet), ist der Knopf gesperrt und sagt, was gerade passiert
  let plan = 0; const T0 = '🛒 In Asmodee-Warenkorb';
  function lock(b) { b = b || document.getElementById(ID); if (!b) return; const on = plan && Date.now() - plan < 11 * 60e3; if (!on && !b.disabled) { if (!b.textContent) b.textContent = T0; return; } b.disabled = !!on; b.textContent = on ? '⏳ Planer läuft, bitte warten (weiter in der App)' : T0; }
  try { chrome.storage.local.get('asmPl').then((o) => { plan = o.asmPl || 0; lock(); }); chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.asmPl) { plan = c.asmPl.newValue || 0; lock(); } }); } catch (e) {}
  setInterval(() => lock(), 30e3); // falls die App mitten im Planer geschlossen wurde
  let t = null; const later = () => { if (!t) t = setTimeout(() => { t = null; place(); }, 300); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true }); window.addEventListener('hashchange', later); place();
})();
