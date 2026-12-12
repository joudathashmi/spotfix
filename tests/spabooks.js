'use strict';
// SPA Books: a small single-page accounting app that behaves like ERPGo and other React or Inertia apps, for testing Super Bot's hands.
// What makes it hard on purpose: a 2-second loading screen, a sign-in that answers after 1.8 seconds without a page load,
// screens that change without page loads (history.pushState) and fetch their data with delays, a left menu of 100 links placed before
// the content, icon-only buttons, dropdowns that open in a separate layer with a search box, a toast, and a long trial balance
// (220 accounts) whose totals are at the bottom. PLANTED BUG: the trial balance credit total is 10.00 short of the debit total.
// Test only: no real data. Sign in with accountant@spa.test and the password in SPA_PASSWORD (default spa-test-password).
const http = require('http');
const PORT = +process.env.PORT || 4780, PW = process.env.SPA_PASSWORD || 'spa-test-password';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r2 = n => Math.round(n * 100) / 100;
const ITEMS = [{ name: 'IT Support Service', price: 75, tax: 15 }, { name: 'Spotfix Standard Service', price: 1000, tax: 15 }, { name: 'Spotfix Zero Rated Service', price: 2000, tax: 0 }, { name: 'Tailoring Service', price: 45, tax: 15 }];
const CUSTOMERS = ['Sarah Johnson', 'Emily Davis', 'ABC Corporation', 'XYZ Industries', 'Global Solutions Ltd'];
const db = { invoices: [], seq: 0, sessions: new Set() };
const TB = Array.from({ length: 220 }, (_, i) => ({ code: 1000 + i * 10, name: ['Cash', 'Petty Cash', 'Bank Account - Main', 'Accounts Receivable', 'Inventory', 'Prepaid Expenses', 'Equipment', 'Accounts Payable', 'VAT Payable', 'Accrued Expenses'][i % 10] + (i >= 10 ? ' ' + Math.floor(i / 10) : ''), debit: i % 2 ? 0 : 200 + i * 7, credit: i % 2 ? 200 + (i - 1) * 7 : 0 }));
const tbTotals = () => { const d = r2(TB.reduce((s, a) => s + a.debit, 0)), c = r2(TB.reduce((s, a) => s + a.credit, 0)); return { debit: d, credit: r2(c - 10) /* PLANTED BUG */ }; };

const APP = `<!doctype html><html><head><meta charset="utf-8"><title>SPA Books</title><style>
body{font-family:Arial,sans-serif;margin:0;display:flex}aside{width:220px;height:100vh;overflow:auto;border-right:1px solid #ddd;padding:8px;box-sizing:border-box}aside a{display:block;padding:3px 0;color:#234}
main{flex:1;padding:16px;height:100vh;overflow:auto;box-sizing:border-box}button{margin:3px;padding:6px 10px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}
.ico{width:16px;height:16px;display:inline-block}[data-radix-popper-content-wrapper]{position:absolute;background:#fff;border:1px solid #999;padding:4px;z-index:9}[role=option]{padding:4px;cursor:pointer}[role=option]:hover{background:#eef}
[data-sonner-toast]{position:fixed;right:10px;bottom:10px;background:#efe;border:1px solid #9c9;padding:8px}#splash{padding:40px;font-size:22px}
</style></head><body><div id="splash"><h1>Loading...</h1><p>Please wait while we prepare your webapp...</p></div><script>
const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
const svg = n => '<svg class="lucide lucide-' + n + ' ico" viewBox="0 0 16 16"><rect width="16" height="16" fill="#678"/></svg>';
const money = n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const api = (u, o) => fetch('/api' + u, Object.assign({ headers: { 'content-type': 'application/json' } }, o || {})).then(r => r.ok ? r.json() : Promise.reject(r.status));
const go = p => { history.pushState({}, '', p); route(); };
addEventListener('popstate', route);
document.addEventListener('click', e => { const a = e.target.closest('a[data-nav]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); } });
function toast(t) { const d = $('<div data-sonner-toast>' + t + '</div>'); document.body.appendChild(d); setTimeout(() => d.remove(), 2500); }
function shell(content) {
  document.body.innerHTML = '';
  const links = ['<a data-nav href="/dashboard">Dashboard</a>', '<a data-nav href="/sales-invoices">Sales Invoices</a>', '<a data-nav href="/double-entry/trial-balance">Trial Balance</a>']
    .concat(Array.from({ length: 97 }, (_, i) => '<a data-nav href="/module-' + i + '">Module ' + (i + 1) + ' Reports And Settings</a>'));
  document.body.appendChild($('<aside data-sidebar="sidebar"><input placeholder="Search menu..."><nav>' + links.join('') + '</nav></aside>'));
  const m = $('<main></main>'); m.innerHTML = content; document.body.appendChild(m); return m;
}
// A dropdown that opens in a separate layer with a search box, like Radix Select or React Select.
function dropdown(btn, options, onPick) {
  btn.addEventListener('click', () => setTimeout(() => {
    document.querySelectorAll('[data-radix-popper-content-wrapper]').forEach(x => x.remove());
    const r = btn.getBoundingClientRect(), w = $('<div data-radix-popper-content-wrapper style="left:' + r.left + 'px;top:' + (r.bottom + scrollY) + 'px"><input placeholder="Search..."><div role="listbox"></div></div>');
    const lb = w.querySelector('[role=listbox]'), inp = w.querySelector('input');
    const draw = q => { lb.innerHTML = ''; options.filter(o => o.toLowerCase().includes(q.toLowerCase())).forEach(o => { const d = $('<div role="option"></div>'); d.textContent = o; d.onclick = () => { w.remove(); btn.firstChild.textContent = o; btn.setAttribute('aria-expanded', 'false'); onPick(o); }; lb.appendChild(d); }); };
    draw(''); inp.oninput = () => draw(inp.value); document.body.appendChild(w); btn.setAttribute('aria-expanded', 'true'); inp.focus();
    inp.onkeydown = e => { if (e.key === 'Escape') { w.remove(); btn.setAttribute('aria-expanded', 'false'); } };
  }, 250));
}
async function route() {
  const p = location.pathname;
  let me = null; try { me = await api('/me'); } catch (e) {}
  if (!me) { if (p !== '/login') history.replaceState({}, '', '/login'); return login(); }
  if (p === '/' || p === '/login') { history.replaceState({}, '', '/dashboard'); return route(); }
  if (p === '/dashboard') return shell('<h1>Dashboard</h1><p>Welcome back, ' + me.name + '.</p>');
  if (p === '/sales-invoices') { const m = shell('<h1>Manage Sales Invoices</h1><p>Loading invoices...</p>'); const list = await api('/invoices');
    m.innerHTML = '<h1>Manage Sales Invoices</h1><button id="new">' + svg('plus') + '</button><table><thead><tr><th>Invoice Number</th><th>Customer</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + list.map(i => '<tr><td>' + i.number + '</td><td>' + i.customer + '</td><td>' + money(i.total) + '</td><td>' + i.status + '</td><td><button data-id="' + i.id + '">' + svg('eye') + '</button></td></tr>').join('') + '</tbody></table>';
    m.querySelector('#new').onclick = () => go('/sales-invoices/create'); m.querySelectorAll('button[data-id]').forEach(b => b.onclick = () => go('/sales-invoices/' + b.dataset.id)); return; }
  if (p === '/sales-invoices/create') return createForm();
  if (/^\\/sales-invoices\\/\\d+$/.test(p)) return viewInvoice(+p.split('/').pop());
  if (p === '/double-entry/trial-balance') { const m = shell('<h1>Trial Balance</h1><p>Loading...</p>'); const tb = await api('/tb');
    m.innerHTML = '<h1>Trial Balance</h1><p>Verify the mathematical accuracy of your double-entry records for the selected period.</p><table><thead><tr><th>Account Code</th><th>Account Name</th><th>Debit</th><th>Credit</th></tr></thead><tbody>' + tb.rows.map(a => '<tr><td>' + a.code + '</td><td>' + a.name + '</td><td>' + (a.debit ? money(a.debit) : '-') + '</td><td>' + (a.credit ? money(a.credit) : '-') + '</td></tr>').join('') + '<tr><td></td><td><b>Total</b></td><td><b>' + money(tb.totals.debit) + '</b></td><td><b>' + money(tb.totals.credit) + '</b></td></tr></tbody></table>'; return; }
  shell('<h1>Not found</h1>');
}
function login() {
  document.body.innerHTML = '<main style="padding:40px"><h1>Welcome back!</h1><form id="f"><label for="em">Email address</label><br><input id="em" type="email" placeholder="company@example.com"><br><label for="pw">Password</label><br><input id="pw" type="password"><br><button type="submit">Login</button><div id="err" role="alert"></div></form></main>';
  document.getElementById('f').onsubmit = async e => { e.preventDefault(); try { await api('/login', { method: 'POST', body: JSON.stringify({ email: document.getElementById('em').value, password: document.getElementById('pw').value }) }); go('/dashboard'); } catch (x) { document.getElementById('err').textContent = 'These credentials do not match our records.'; } };
}
let ITEMS = [], CUSTOMERS = [];
async function createForm() {
  const m = shell('<h1>Create Sales Invoice</h1><p>Loading form...</p>'); const meta = await api('/meta'); ITEMS = meta.items; CUSTOMERS = meta.customers;
  m.innerHTML = '<h1>Create Sales Invoice</h1><div><label for="cust">Customer*</label> <button type="button" id="cust" role="combobox" aria-expanded="false"><span>Select customer</span></button></div><h2>Sales Invoice Items</h2><table><thead><tr><th>Product *</th><th>Unit Price *</th><th>Tax</th><th>Total</th><th>Action</th></tr></thead><tbody id="rows"></tbody></table><button type="button" id="add">Add another item</button><h3>Invoice Summary</h3><p id="sum"></p><button type="button" id="save">Create Invoice</button>';
  const st = { customer: '', rows: [] };
  dropdown(m.querySelector('#cust'), CUSTOMERS, v => { st.customer = v; });
  const recalc = () => { let s = 0, t = 0; st.rows.forEach(r => { const it = ITEMS.find(i => i.name === r.item); const v = +r.price || 0; s += v; t += it ? Math.round(v * it.tax) / 100 : 0; }); m.querySelector('#sum').textContent = 'Subtotal ' + money(s) + ' Tax ' + money(t) + ' Total ' + money(s + t); };
  const addRow = () => { const r = { item: '', price: '' }; st.rows.push(r); const tr = $('<tr><td><button type="button" role="combobox" aria-expanded="false"><span>Select item</span></button></td><td><input type="number" step="0.01" value="0"></td><td class="tx">No tax</td><td class="tt">$0.00</td><td><button type="button">' + svg('trash-2') + '</button></td></tr>');
    dropdown(tr.querySelector('[role=combobox]'), ITEMS.map(i => i.name), v => { r.item = v; const it = ITEMS.find(i => i.name === v); tr.querySelector('.tx').textContent = it.tax ? 'VAT (' + it.tax + '%)' : 'Zero rated'; recalc(); });
    tr.querySelector('input').oninput = e => { r.price = e.target.value; tr.querySelector('.tt').textContent = money(+e.target.value || 0); recalc(); };
    m.querySelector('#rows').appendChild(tr); };
  addRow(); m.querySelector('#add').onclick = addRow; recalc();
  m.querySelector('#save').onclick = async () => { const lines = st.rows.filter(r => r.item); if (!st.customer || !lines.length) { toast('Choose a customer and at least one item.'); return; }
    const r = await api('/invoices', { method: 'POST', body: JSON.stringify({ customer: st.customer, lines }) }); toast('Invoice saved as draft'); go('/sales-invoices/' + r.id); };
}
async function viewInvoice(id) {
  const m = shell('<h1>Sales Invoice</h1><p>Loading...</p>'); const i = await api('/invoices/' + id);
  m.innerHTML = '<h1>Sales Invoice #' + i.number + '</h1><p>Status: <b>' + i.status + '</b></p><p>Billed To ' + i.customer + '</p><table><thead><tr><th>Product</th><th>Unit Price</th><th>Tax</th><th>Total</th></tr></thead><tbody>' + i.lines.map(l => '<tr><td>' + l.item + '</td><td>' + money(l.price) + '</td><td>' + money(l.tax) + '</td><td>' + money(l.price + l.tax) + '</td></tr>').join('') + '</tbody></table><p>Subtotal ' + money(i.subtotal) + '</p><p>Tax ' + money(i.tax) + '</p><p>Total Amount ' + money(i.total) + '</p>' + (i.status === 'Draft' ? '<button type="button" id="post">Post Invoice</button>' : '') + '<button type="button">Download PDF</button>';
  const b = m.querySelector('#post'); if (b) b.onclick = async () => { await api('/invoices/' + id + '/post', { method: 'POST' }); toast('Invoice posted'); route(); };
}
setTimeout(route, 2000);
</script></body></html>`;

http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const sid = (/sid=(\w+)/.exec(req.headers.cookie || '') || [])[1], authed = sid && db.sessions.has(sid);
  const json = (code, o, h) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json' }, h || {})); res.end(JSON.stringify(o)); };
  const p = req.url.split('?')[0];
  if (p.startsWith('/api/')) {
    if (p === '/api/login' && req.method === 'POST') { await sleep(1800); let f = {}; try { f = JSON.parse(body); } catch {} if (f.email === 'accountant@spa.test' && f.password === PW) { const s = Math.random().toString(36).slice(2); db.sessions.add(s); return json(200, { ok: true }, { 'set-cookie': 'sid=' + s + '; Path=/; HttpOnly' }); } return json(422, { error: 'bad credentials' }); }
    if (!authed) return json(401, { error: 'sign in' });
    if (p === '/api/me') return json(200, { name: 'Test Accountant' });
    if (p === '/api/meta') { await sleep(500); return json(200, { items: ITEMS, customers: CUSTOMERS }); }
    if (p === '/api/invoices' && req.method === 'GET') { await sleep(700); return json(200, db.invoices.slice().reverse()); }
    if (p === '/api/invoices' && req.method === 'POST') { await sleep(900); const f = JSON.parse(body || '{}');
      const lines = (f.lines || []).map(l => { const it = ITEMS.find(i => i.name === l.item) || { tax: 0 }; const price = r2(+l.price || 0); return { item: l.item, price, tax: r2(price * it.tax / 100) }; });
      const inv = { id: ++db.seq, number: 'SI-2026-12-' + String(db.seq).padStart(3, '0'), customer: f.customer, lines, subtotal: r2(lines.reduce((s, l) => s + l.price, 0)), tax: r2(lines.reduce((s, l) => s + l.tax, 0)), status: 'Draft' }; inv.total = r2(inv.subtotal + inv.tax);
      db.invoices.push(inv); return json(200, { id: inv.id }); }
    let m;
    if ((m = /^\/api\/invoices\/(\d+)$/.exec(p))) { await sleep(500); const i = db.invoices.find(x => x.id === +m[1]); return i ? json(200, i) : json(404, {}); }
    if ((m = /^\/api\/invoices\/(\d+)\/post$/.exec(p)) && req.method === 'POST') { await sleep(800); const i = db.invoices.find(x => x.id === +m[1]); if (i) i.status = 'Posted'; return json(200, { ok: true }); }
    if (p === '/api/tb') { await sleep(900); return json(200, { rows: TB, totals: tbTotals() }); }
    return json(404, {});
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(APP);
}).listen(PORT, () => console.log('SPA Books on ' + PORT));
