// 1.68 (Tommy, 29.12.): Knopf „GW-Bestellung der Woche“ in etron auf Games-Workshop-Angebotsanfragen/-Bestellungen (Einkauf).
// Öffnet nur unsere App auf der Seite „Games Workshop“ mit dieser Bestellung als Ziel. In etron selbst wird nichts geändert.
(() => {
  const ID = 'vb-gw-btn', T0 = '📋 GW-Bestellung der Woche';
  const poId = () => { const h = new URLSearchParams(location.hash.replace(/^#/, '')); return h.get('model') === 'purchase.order' && /^\d+$/.test(h.get('id') || '') ? h.get('id') : ''; };
  const partner = (f) => { const w = f.querySelector('[name="partner_id"]'); if (!w) return ''; const i = w.querySelector('input'); return (i && i.value) || w.textContent || ''; };
  const CSS = 'background:#1a7f37;color:#fff;border:0;border-radius:8px;padding:7px 14px;margin:2px 8px 2px 0;font:600 14px/1.2 system-ui,sans-serif;text-transform:none;white-space:nowrap;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.25)';
  function place() {
    const old = document.getElementById(ID), po = poId(), f = po && document.querySelector('.o_form_view');
    const bar = f && /games\s*workshop/i.test(partner(f)) ? f.querySelector('.o_statusbar_buttons') || document.querySelector('.o_cp_action_menus') : null;
    if (!bar) { if (old) old.remove(); return; } if (old && old.parentElement === bar) return; if (old) old.remove();
    const b = document.createElement('button'); b.id = ID; b.type = 'button'; b.style.cssText = CSS; b.textContent = T0; b.title = 'Öffnet die App „TCG Vorbestellungen“: neue GW-Liste hochladen, Änderungen prüfen, Bestellvorschlag eintragen';
    const say = (t) => { b.textContent = t; setTimeout(() => { b.textContent = T0; }, 4000); };
    b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); const id = poId(); if (!id) return;
      const dirty = document.querySelector('.o_form_button_save'); if (dirty && dirty.offsetParent && getComputedStyle(dirty.closest('.o_form_status_indicator_buttons') || dirty).visibility !== 'hidden') return say('📋 Bitte zuerst speichern');
      try { chrome.runtime.sendMessage({ type: 'gw_open', po: id }, (r) => { if (chrome.runtime.lastError || !r || r.error) say('📋 Nicht geöffnet, bitte Seite neu laden'); }); } catch (e) { b.textContent = '📋 Bitte Seite neu laden (F5)'; } });
    bar.prepend(b);
  }
  let t = null; const later = () => { if (!t) t = setTimeout(() => { t = null; place(); }, 300); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true }); window.addEventListener('hashchange', later); place();
})();
