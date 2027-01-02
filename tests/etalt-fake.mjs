// Erfundenes etron im Speicher: für die Tests und die Testversion von „Alte Kunden“. Keine echten Kunden.
const V = v => Array.isArray(v) && typeof v[0] === "number" && v.length === 2 && typeof v[1] === "string" ? v[0] : v;
const like = (v, op, x) => { v = V(v); if (Array.isArray(v) && op === "in") return v.some(y => x.includes(y)); if (op === "in") return x.includes(v); if (op === "=") return (v || false) === x; if (op === "!=") return (v ?? 0) !== x; if (op === "<") return v < x; if (op === ">") return v > x; throw new Error("Operator " + op); };
export function match(r, dom) { const act = JSON.stringify(dom).includes('"active"'); if (!act && r.active === false) return false; const st = []; // polnische Schreibweise, von hinten
  for (const t of [...dom].reverse()) { if (t === "|") { const a = st.pop(), b = st.pop(); st.push(a || b); } else st.push(like(t[0] === "active" ? r.active !== false : r[t[0]], t[1], t[2])); } return st.every(Boolean); }
const NOACT = ["loyalty.card", "sale.order", "account.move", "account.move.line", "pos.order", "stock.picking", "purchase.order", "product.supplierinfo"];
export function fakeX(DB, o = {}) { const mem = {}, W = []; DB["res.partner.category"] ||= [];
  const PARTNER = ["id", "name", "firstname", "lastname", "ref", "phone", "mobile", "email", "zip", "city", "create_date", "is_company", "parent_id", "supplier_rank", "manufacturer_rank", "partner_share", "employee", "user_ids", "active"];
  const X = { W, DB, mem, isBoss: () => o.boss !== false, etronOn: () => true, extCheck: async () => true, customerUrl: () => "", staffName: () => "Tommy", appCustomers: () => o.app || [{ name: "Anna App" }], toast() {}, dlog() {}, rerender: o.rerender || (() => {}),
    esc: s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), store: (k, v) => { if (v === undefined) return mem[k] ?? null; mem[k] = v; }, ewCfg: async () => ({ url: "" }), ewList: v => v,
    ewCall: async (c, m, path, q, b) => { if (o.wait) await new Promise(r => setTimeout(r, o.wait)); const [, kind, model, fn] = path.split("/");
      if (o.deny?.includes(model)) throw new Error("kein Zugriff " + model);
      if (fn === "fields_get") return model === "res.partner" ? Object.fromEntries(PARTNER.map(f => [f, {}])) : { id: {}, ...(NOACT.includes(model) ? {} : { active: {} }) };
      if (fn === "has_group") return { result: o.own !== true };
      if (kind === "search_read" && NOACT.includes(model) && JSON.stringify(q.domain).includes('"active"')) throw new Error("Invalid field active in " + model);
      if (kind === "search_read") return (DB[model] || []).filter(r => match(r, q.domain)).sort((a, b) => a.id - b.id).slice(0, Math.min(q.limit, o.page || 1000)).map(r => Object.fromEntries(q.fields.map(f => [f, r[f] ?? false])));
      if (kind === "create") { const id = 900 + DB[model].length; DB[model].push({ id, ...b.values }); return { result: id }; }
      if (fn === "write") { W.push(b.ids); const P = b.ids.map(id => DB[model].find(p => p.id === id)); if (b.args[0].active === false && P.some(p => o.refuse?.includes(p.id))) throw new Error("You cannot archive contacts linked to an active user.");
        for (const p of P) { const { category_id, ...v } = b.args[0]; Object.assign(p, v); for (const [op, t] of category_id || []) p.category_id = op === 4 ? [...new Set([...(p.category_id || []), t])] : (p.category_id || []).filter(x => x !== t); } return true; }
      throw new Error("unbekannt " + path); } };
  return X; }
export const person = (id, name, x = {}) => ({ id, name, firstname: false, lastname: false, ref: "IMPORT_EWIN_NO_" + id, phone: false, mobile: false, email: false, zip: false, city: false, create_date: "2025-12-22 10:00:00", is_company: false, parent_id: false, supplier_rank: 0, manufacturer_rank: 0, partner_share: true, employee: false, user_ids: [], active: true, ...x });
