// Aufruf: node --test tests/planer-etron.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import { freieTickets, zaehle, vergissToken } from '../js/planer-etron.js';
const prov = { read: async n => { assert.equal(n, 'etron-zugang.json'); return { data: { key: 'k', secret: 's', url: 'https://abc.wawi.onretail.eu/api/v2/' } }; } };
const P = (t, q, x = {}) => ({ id: t + 1000, product_tmpl_id: [t, 'x'], detailed_type: 'product', free_qty: q, allow_out_of_stock_order: false, ...x });
function etron(l, plan = []) { const log = []; const s = async m => { if (m.type === 'hello') return { ok: true }; log.push(m); const z = plan.shift(); if (z) return { status: z, text: '<html>' }; return m.url.endsWith('/token') ? { status: 200, text: '{"access_token":"T","expires_in":3600}' } : { status: 200, text: JSON.stringify(l) }; }; return { s, log }; }
test('liest freie Stück, nur mit Lesen, nur Etron', async () => {
  vergissToken(); const e = etron([P(1, 44), P(2, 0)]); assert.deepEqual(await freieTickets(prov, [1, 2, 0, 1], { senden: e.s, pause: 1 }), { 1: 44, 2: 0 });
  assert.equal(e.log.length, 2); assert.equal(e.log[1].method, 'GET'); assert.ok(e.log.every(m => m.url.startsWith('https://abc.wawi.onretail.eu/api/v2/')));
  await freieTickets(prov, [1], { senden: e.s }); assert.equal(e.log.length, 3);
});
test('abgelaufene Anmeldung und kurzer Serverfehler', async () => {
  vergissToken(); const e = etron([P(1, 5)], [500, 0, 401]); assert.deepEqual(await freieTickets(prov, [1], { senden: e.s, pause: 1 }), { 1: 5 });
});
test('Fehler wird gemeldet, ohne Zugang und ohne Erweiterung klar gesagt', async () => {
  vergissToken(); await assert.rejects(freieTickets(prov, [1], { senden: etron([], [403]).s, pause: 1 }), /abgelehnt \(403\)/);
  await assert.rejects(freieTickets({ read: async () => null }, [1], { senden: etron([]).s }), e => e.ohne); await assert.rejects(freieTickets(prov, [1]), e => e.ohne && /Erweiterung/.test(e.message));
});
test('unklare Zahlen fehlen: Dienstleistung, Weiterverkauf ohne Bestand', () => {
  assert.deepEqual(zaehle([P(1, 0, { detailed_type: 'service' }), P(2, 0, { allow_out_of_stock_order: true }), P(3, 4, { allow_out_of_stock_order: true }), P(4, 2), P(4, 3), P(5, -2), P(6, 1, { allow_out_of_stock_order: undefined })]), { 3: 4, 4: 5, 5: 0 });
  const a = P(7, 0, { allow_out_of_stock_order: true }); assert.deepEqual(zaehle([a, P(7, 3)]), { 7: 3 }); assert.deepEqual(zaehle([P(7, 3), a]), { 7: 3 });
});
