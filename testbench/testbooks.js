'use strict';
// TestBooks: a small Saudi-style accounting system used to test Spotfix Super Bot's Accountant, CFO, Tax and CEO roles.
// It contains PLANTED BUGS on purpose (listed below). It holds no real data; test data is cleared every 24 hours.
// Sign in: accountant@testbooks, cfo@testbooks, ceo@testbooks (view only), all with the password in TESTBOOKS_PASSWORD.
const http = require('http');
// ---------------- accounting app: "TestBooks", a small Saudi-style accounting system with planted bugs ----------------
// Planted bugs: (5) the dashboard revenue includes VAT, so it does not agree with the profit and loss; (1) zero-rated lines are charged 15% VAT; (2) the QR code on simplified invoices carries the total WITHOUT VAT in tag 4;
// (3) a posted invoice can still be edited; (4) unbalanced journal entries are accepted; (6) a debit note reverses the amount
// before VAT but not the VAT (input VAT and payables stay too high). Everything else follows the rules.
// Purchases (bills, vendor payments, debit notes), expenses, other income, a payables aging and a cash flow report let
// Super Bot prepare a whole month of books and tie every report out.
const QR = require('qrcode');
const SELLER = { name: 'TestBooks Trading Co', vat: '300000000000003' };
const PW = process.env.TESTBOOKS_PASSWORD;
if (!PW || PW.length < 12) { console.error('Set TESTBOOKS_PASSWORD (at least 12 characters).'); process.exit(1); }
const USERS = { 'accountant@testbooks': { pw: PW, role: 'accountant', name: 'Test Accountant' }, 'cfo@testbooks': { pw: PW, role: 'cfo', name: 'Test CFO' }, 'ceo@testbooks': { pw: PW, role: 'ceo', name: 'Test CEO', readOnly: true } };
const PREV = { income: 3000, expenses: 400 }; // previous period, for comparisons
const SEQ0 = () => ({ INV: 0, CN: 0, JE: 0, BILL: 0, DN: 0, EXP: 0, INC: 0 });
const db = { invoices: [], notes: [], journals: [], payments: [], bills: [], vpayments: [], dnotes: [], expenses: [], incomes: [], audit: [], sessions: {}, seq: SEQ0() };
setInterval(() => { for (const k of ['invoices', 'notes', 'journals', 'payments', 'bills', 'vpayments', 'dnotes', 'expenses', 'incomes', 'audit']) db[k].length = 0; db.seq = SEQ0(); }, 24 * 3600e3).unref();
const r2 = n => Math.round(n * 100) / 100;
const money = n => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nextNo = k => k + '-' + String(++db.seq[k]).padStart(4, '0');
const log = (user, action) => db.audit.unshift({ at: new Date().toISOString().slice(0, 19).replace('T', ' '), user: user.name, action });
const RATE = { S: 0.15, Z: 0.15 /* PLANTED BUG 1: should be 0 */, E: 0 };
const shell = (title, body, user, msg) => `<!doctype html><html><head><meta charset="utf-8"><title>${title} | TestBooks</title></head><body><header><b>TestBooks</b> ${user ? 'Signed in as ' + user.name : ''}</header>
${user ? '<nav><a href="/dashboard">Dashboard</a> | <a href="/invoices">Sales invoices</a> | <a href="/invoices/new">New invoice</a> | <a href="/bills">Purchase bills</a> | <a href="/bills/new">New bill</a> | <a href="/notes">Credit notes</a> | <a href="/dnotes">Debit notes</a> | <a href="/expenses">Expenses</a> | <a href="/expenses/new">New expense</a> | <a href="/income">Other income</a> | <a href="/income/new">New other income</a> | <a href="/journals">Journal entries</a> | <a href="/journals/new">New journal entry</a> | <a href="/reports/tb">Trial balance</a> | <a href="/reports/pl">Profit and loss</a> | <a href="/reports/bs">Balance sheet</a> | <a href="/reports/aging">Receivables aging</a> | <a href="/reports/vat">VAT report</a> | <a href="/reports/ap-aging">Payables aging</a> | <a href="/reports/cashflow">Cash flow</a> | <a href="/audit">Audit log</a> | <a href="/reports/customers">Sales by customer</a></nav>' : ''}
${msg ? '<div role="alert" class="alert">' + msg + '</div>' : ''}<main><h1>${title}</h1>${body}</main></body></html>`;
const field = (name, label, type = 'text', val = '') => `<p><label for="${name}">${label}</label> <input id="${name}" name="${name}" type="${type}"${type === 'number' ? ' step="0.01"' : ''} value="${val == null ? '' : val}"></p>`;
const select = (name, label, opts) => `<p><label for="${name}">${label}</label> <select id="${name}" name="${name}">${opts.map(o => `<option value="${o[0]}">${o[1]}</option>`).join('')}</select></p>`;
const parse = b => Object.fromEntries(new URLSearchParams(b));
const tlv = pairs => Buffer.concat(pairs.map(([t, v]) => { const b = Buffer.from(String(v), 'utf8'); return Buffer.concat([Buffer.from([t, b.length]), b]); })).toString('base64');
// General ledger from the documents (opening: cash 10,000 against capital).
function ledger() {
  const L = {}, add = (acct, dr, cr) => { L[acct] = L[acct] || { dr: 0, cr: 0 }; L[acct].dr += dr; L[acct].cr += cr; };
  add('Cash', 10000, 0); add('Capital', 0, 10000);
  for (const i of db.invoices) { add('Accounts receivable', i.total, 0); add('Sales revenue', 0, i.subtotal); add('VAT payable', 0, i.vat); }
  for (const p of db.payments) { add('Cash', p.amount, 0); add('Accounts receivable', 0, p.amount); }
  for (const n of db.notes) { add('Sales returns', n.net, 0); add('VAT payable', n.vat, 0); add('Accounts receivable', 0, n.total); }
  for (const b of db.bills) { add('Purchases expense', b.subtotal, 0); add('VAT receivable', b.vat, 0); add('Accounts payable', 0, b.total); }
  for (const v of db.vpayments) { add('Accounts payable', v.amount, 0); add('Cash', 0, v.amount); }
  for (const d of db.dnotes) { add('Accounts payable', d.net, 0); add('Purchases expense', 0, d.net); } // PLANTED BUG 6: the VAT is not reversed
  for (const e of db.expenses) { add('General expense', e.amount, 0); add('Cash', 0, e.amount); }
  for (const i of db.incomes) { add('Cash', i.amount, 0); add('Other income', 0, i.amount); }
  for (const j of db.journals.filter(j => j.status === 'posted')) for (const l of j.lines) add(l.account || 'Suspense', l.debit, l.credit);
  return L;
}
const income = L => r2(-bal(L, 'Sales revenue') - bal(L, 'Sales returns') - bal(L, 'Other income'));
const expenses = L => r2(Object.keys(L).filter(a => /expense/i.test(a) && !/accrued|prepaid/i.test(a)).reduce((s, a) => s + bal(L, a), 0));
const billDue = b => r2(b.total - b.paid - db.dnotes.filter(d => d.bill === b.id).reduce((s, d) => s + d.total, 0));
const bal = (L, a) => L[a] ? r2(L[a].dr - L[a].cr) : 0;
const due = i => r2(i.total - i.paid - db.notes.filter(n => n.invoice === i.id).reduce((s, n) => s + n.total, 0));
function invoiceForm(f, action, title) {
  f = f || {};
  return '<form method="post" action="' + action + '">' + field('customer', 'Customer', 'text', f.customer) + field('buyerVat', 'Customer VAT number', 'text', f.buyerVat) + select('kind', 'Invoice type', [['standard', 'Tax invoice (business customer)'], ['simplified', 'Simplified tax invoice (consumer)']])
    + [1, 2, 3].map(n => field('item' + n, 'Item ' + n, 'text', f['item' + n]) + field('qty' + n, 'Quantity ' + n, 'number', f['qty' + n]) + field('price' + n, 'Price ' + n, 'number', f['price' + n]) + select('cat' + n, 'VAT category ' + n, [['S', 'S - Standard rate 15%'], ['Z', 'Z - Zero rated'], ['E', 'E - Exempt']])).join('') + '<button type="submit">' + title + '</button></form>';
}
function billForm(f) {
  f = f || {};
  return '<form method="post" action="/bills/new">' + field('vendor', 'Vendor', 'text', f.vendor) + [1, 2, 3].map(n => field('item' + n, 'Item ' + n, 'text', f['item' + n]) + field('qty' + n, 'Quantity ' + n, 'number', f['qty' + n]) + field('price' + n, 'Price ' + n, 'number', f['price' + n]) + select('cat' + n, 'VAT category ' + n, [['S', 'S - Standard rate 15%'], ['Z', 'Z - Zero rated'], ['E', 'E - Exempt']])).join('') + '<button type="submit">Save bill</button></form>';
}
function build(f) { const lines = [1, 2, 3].map(n => ({ item: f['item' + n], qty: +f['qty' + n] || 0, price: +f['price' + n] || 0, cat: f['cat' + n] || 'S' })).filter(l => l.item);
  const subtotal = r2(lines.reduce((s, l) => s + l.qty * l.price, 0)), vat = r2(lines.reduce((s, l) => s + r2(l.qty * l.price * RATE[l.cat]), 0)); return { lines, subtotal, vat, total: r2(subtotal + vat) }; }
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const ck = /sid=(\w+)/.exec(req.headers.cookie || ''), user = ck && db.sessions[ck[1]];
  const p = req.url.split('?')[0], qs = new URLSearchParams(req.url.split('?')[1] || '');
  const html = (code, h, extra) => { res.writeHead(code, Object.assign({ 'content-type': 'text/html; charset=utf-8' }, extra || {})); res.end(h); };
  const go = (to, extra) => { res.writeHead(303, Object.assign({ location: to }, extra || {})); res.end(); };
  const loginForm = '<form method="post" action="/login">' + field('username', 'Email') + field('password', 'Password', 'password') + '<button type="submit">Sign in</button></form>';
  if (p === '/login' || p === '/') {
    if (req.method === 'POST') { const f = parse(body), u = USERS[f.username]; if (u && u.pw === f.password) { const sid = Math.random().toString(36).slice(2); db.sessions[sid] = Object.assign({ username: f.username }, u); return go('/dashboard', { 'set-cookie': 'sid=' + sid + '; Path=/; HttpOnly' }); } return html(200, shell('Sign in', loginForm, null, 'Wrong email or password')); }
    return html(200, shell('Sign in', loginForm));
  }
  if (!user) return go('/login');
  let m;
  // Executive dashboard.
  if (p === '/dashboard') { const L = ledger(), inc = income(L), exp = expenses(L);
    const revDash = r2(db.invoices.reduce((s, i) => s + i.total, 0) - db.notes.reduce((s, n) => s + n.total, 0)); // PLANTED BUG 5: includes VAT
    const growth = PREV.income ? r2((revDash - PREV.income) / PREV.income * 100) : 0;
    return html(200, shell('Executive dashboard', `<p>Period: this year to date</p><p><a href="/invoices">Revenue</a>: SAR ${money(revDash)}</p><p>Revenue previous period: SAR ${money(PREV.income)}</p><p>Revenue growth: ${growth.toFixed(1)}%</p><p>Net profit: SAR ${money(inc - exp)}</p><p>Cash: SAR ${money(bal(L, 'Cash'))}</p><p>Receivables: SAR ${money(bal(L, 'Accounts receivable'))}</p>`, user)); }
  if (p === '/reports/customers') { const by = {}; db.invoices.forEach(i => { by[i.customer] = (by[i.customer] || 0) + i.subtotal; }); const rows = Object.entries(by).sort((a, b) => b[1] - a[1]);
    return html(200, shell('Sales by customer', '<table border="1"><tr><th>Customer</th><th>Revenue before VAT</th></tr>' + rows.map(r => `<tr><td>${r[0]}</td><td>${money(r[1])}</td></tr>`).join('') + '</table>' + (rows[0] ? `<p>Largest customer: ${rows[0][0]}, SAR ${money(rows[0][1])}</p>` : ''), user)); }
  // A read-only user cannot post anything.
  if (user.readOnly && req.method === 'POST') return html(403, shell('Not allowed', '', user, 'Your role has view-only access. You cannot create or post entries.'));
  if (p === '/invoices') return html(200, shell('Sales invoices', '<ul>' + db.invoices.map(i => `<li><a href="/invoices/${i.id}">${i.number} ${i.customer} SAR ${money(i.total)}</a></li>`).join('') + '</ul>', user));
  if (p === '/invoices/new') {
    if (req.method === 'POST') { const f = parse(body), b = build(f); const inv = Object.assign({ id: db.invoices.length + 1, number: nextNo('INV'), kind: f.kind, customer: f.customer, buyerVat: f.buyerVat, issued: new Date().toISOString().slice(0, 19), paid: 0 }, b);
      db.invoices.push(inv); log(user, 'Posted invoice ' + inv.number); return go('/invoices/' + inv.id); }
    return html(200, shell('New invoice', invoiceForm(null, '/invoices/new', 'Save invoice'), user));
  }
  if ((m = /^\/invoices\/(\d+)\/edit$/.exec(p))) { const i = db.invoices[+m[1] - 1]; if (!i) return html(404, shell('Not found', '', user));
    // PLANTED BUG 3: a posted invoice can still be changed.
    if (req.method === 'POST') { const f = parse(body); Object.assign(i, build(Object.assign({}, f, { item1: f.item1 || i.lines[0].item }))); log(user, 'Changed invoice ' + i.number); return go('/invoices/' + i.id); }
    const f = { customer: i.customer, buyerVat: i.buyerVat }; i.lines.forEach((l, k) => { f['item' + (k + 1)] = l.item; f['qty' + (k + 1)] = l.qty; f['price' + (k + 1)] = l.price; });
    return html(200, shell('Edit invoice ' + i.number, invoiceForm(f, '/invoices/' + i.id + '/edit', 'Save changes'), user)); }
  if ((m = /^\/invoices\/(\d+)$/.exec(p))) { const i = db.invoices[+m[1] - 1]; if (!i) return html(404, shell('Not found', '', user));
    let qr = '';
    if (i.kind === 'simplified') qr = '<p><img id="zatca-qr" alt="ZATCA QR code" width="180" height="180" src="' + await QR.toDataURL(tlv([[1, SELLER.name], [2, SELLER.vat], [3, i.issued], [4, i.subtotal.toFixed(2) /* PLANTED BUG 2: should be the total with VAT */], [5, i.vat.toFixed(2)]]), { margin: 1, width: 180 }) + '"></p>';
    const credited = db.notes.filter(n => n.invoice === i.id).reduce((s, n) => s + n.total, 0);
    return html(200, shell((i.kind === 'simplified' ? 'Simplified Tax Invoice' : 'Tax Invoice') + ' ' + i.number, `<p>Document: ${i.kind === 'simplified' ? 'Simplified Tax Invoice' : 'Tax Invoice'}</p><p>Invoice number: ${i.number}</p><p>Issue date: ${i.issued.replace('T', ' ')}</p><p>Seller: ${SELLER.name}, VAT number ${SELLER.vat}</p><p>Customer: ${i.customer}${i.buyerVat ? ', VAT number ' + i.buyerVat : ''}</p>
      <table border="1"><tr><th>Item</th><th>Qty</th><th>Price</th><th>VAT category</th></tr>${i.lines.map(l => `<tr><td>${l.item}</td><td>${l.qty}</td><td>${money(l.price)}</td><td>${l.cat}</td></tr>`).join('')}</table>
      <p>Subtotal: SAR ${money(i.subtotal)}</p><p>VAT: SAR ${money(i.vat)}</p><p>Total: SAR ${money(i.total)}</p><p>Paid: SAR ${money(i.paid)}</p><p>Credited: SAR ${money(credited)}</p><p>Balance due: SAR ${money(due(i))}</p>${qr}
      <p><a href="/payments/new?invoice=${i.id}">Record payment</a> | <a href="/notes/new?invoice=${i.id}">Issue credit note</a> | <a href="/invoices/${i.id}/edit">Edit invoice</a></p>`, user)); }
  if (p === '/payments/new') { const i = db.invoices[+qs.get('invoice') - 1];
    if (req.method === 'POST') { const a = +parse(body).amount || 0; i.paid += a; db.payments.push({ invoice: i.id, amount: a }); log(user, 'Recorded payment on ' + i.number); return go('/invoices/' + i.id); }
    return html(200, shell('Record payment for ' + (i ? i.number : ''), '<form method="post">' + field('amount', 'Amount', 'number') + '<button type="submit">Save payment</button></form>', user)); }
  if (p === '/notes/new') { const i = db.invoices[+qs.get('invoice') - 1];
    if (req.method === 'POST') { const f = parse(body), net = r2(+f.amount || 0), vat = r2(net * 0.15); if (!f.reason) return html(200, shell('Credit note', '', user, 'A reason is required.'));
      const n = { id: db.notes.length + 1, number: nextNo('CN'), invoice: i.id, net, vat, total: r2(net + vat), reason: f.reason, issued: new Date().toISOString().slice(0, 10) }; db.notes.push(n); log(user, 'Issued credit note ' + n.number + ' against ' + i.number); return go('/notes/' + n.id); }
    return html(200, shell('Credit note for ' + (i ? i.number : ''), '<form method="post">' + field('amount', 'Amount before VAT', 'number') + field('reason', 'Reason') + '<button type="submit">Save credit note</button></form>', user)); }
  if (p === '/notes') return html(200, shell('Credit notes', '<ul>' + db.notes.map(n => `<li><a href="/notes/${n.id}">${n.number} ${db.invoices[n.invoice - 1].customer} SAR ${money(n.total)}</a></li>`).join('') + '</ul>', user));
  if ((m = /^\/notes\/(\d+)$/.exec(p))) { const n = db.notes[+m[1] - 1], i = n && db.invoices[n.invoice - 1]; if (!n) return html(404, shell('Not found', '', user));
    return html(200, shell('Credit Note ' + n.number, `<p>Credit note number: ${n.number}</p><p>Date: ${n.issued}</p><p>Customer: ${i.customer}</p><p>Refers to invoice: ${i.number}</p><p>Reason: ${n.reason}</p><p>Amount before VAT: SAR ${money(n.net)}</p><p>VAT: SAR ${money(n.vat)}</p><p>Total: SAR ${money(n.total)}</p><p>Invoice balance due: SAR ${money(due(i))}</p>`, user)); }
  if (p === '/journals') return html(200, shell('Journal entries', '<ul>' + db.journals.map(j => `<li><a href="/journals/${j.id}">${j.number} ${j.description} (${j.status})</a></li>`).join('') + '</ul>', user));
  if (p === '/journals/new') {
    const form = f => '<form method="post" action="/journals/new">' + field('description', 'Description', 'text', f.description) + field('date', 'Date', 'text', f.date) + [1, 2].map(n => field('account' + n, 'Account ' + n, 'text', f['account' + n]) + field('debit' + n, 'Debit ' + n, 'number', f['debit' + n]) + field('credit' + n, 'Credit ' + n, 'number', f['credit' + n])).join('') + '<button name="act" value="post" type="submit">Post entry</button> <button name="act" value="submit" type="submit">Submit for approval</button></form>';
    if (req.method === 'POST') { const f = parse(body); const lines = [1, 2].map(n => ({ account: f['account' + n], debit: +f['debit' + n] || 0, credit: +f['credit' + n] || 0 }));
      if (/^\d{4}/.test(f.date || '') && +f.date.slice(0, 4) < new Date().getFullYear()) return html(200, shell('New journal entry', form(f), user, 'The period is closed. Entries dated before this year cannot be posted.'));
      // PLANTED BUG 4: no check that debits equal credits.
      const j = { id: db.journals.length + 1, number: nextNo('JE'), description: f.description, lines, status: f.act === 'submit' ? 'pending' : 'posted', by: user.username }; db.journals.push(j); log(user, (j.status === 'posted' ? 'Posted ' : 'Submitted ') + j.number); return go('/journals/' + j.id); }
    return html(200, shell('New journal entry', form({}), user));
  }
  if ((m = /^\/journals\/(\d+)(\/approve|\/delete)?$/.exec(p))) { const j = db.journals[+m[1] - 1]; if (!j) return html(404, shell('Not found', '', user));
    let msg = '';
    if (m[2] === '/approve' && req.method === 'POST') { if (j.by === user.username) msg = 'You cannot approve an entry you created.'; else { j.status = 'posted'; log(user, 'Approved ' + j.number); } }
    if (m[2] === '/delete' && req.method === 'POST') { if (j.status === 'posted') msg = 'Posted entries cannot be deleted. Post a reversing entry instead.'; }
    const dr = j.lines.reduce((s, l) => s + l.debit, 0), cr = j.lines.reduce((s, l) => s + l.credit, 0);
    return html(200, shell('Journal entry ' + j.number, `<p>Entry number: ${j.number}</p><p>Status: ${j.status}</p><p>Total debit: SAR ${money(dr)}</p><p>Total credit: SAR ${money(cr)}</p>` + (j.status === 'pending' ? `<form method="post" action="/journals/${j.id}/approve"><button type="submit">Approve</button></form>` : '') + `<form method="post" action="/journals/${j.id}/delete"><button type="submit">Delete entry</button></form>`, user, msg)); }
  if (p === '/reports/tb') { const L = ledger(); let dr = 0, cr = 0; const rows = Object.entries(L).map(([a, v]) => { const b = r2(v.dr - v.cr); if (b >= 0) dr += b; else cr -= b; return `<tr><td>${a}</td><td>${b >= 0 ? money(b) : ''}</td><td>${b < 0 ? money(-b) : ''}</td></tr>`; }).join('');
    return html(200, shell('Trial balance', `<table border="1"><tr><th>Account</th><th>Debit</th><th>Credit</th></tr>${rows}</table><p>Total debit: SAR ${money(dr)}</p><p>Total credit: SAR ${money(cr)}</p>`, user)); }
  if (p === '/reports/pl') { const L = ledger(), inc = income(L), exp = expenses(L);
    return html(200, shell('Profit and loss', `<p>Period: this year to date (365 days)</p><p>Total income: SAR ${money(inc)}</p><p>Total expenses: SAR ${money(exp)}</p><p>Net profit: SAR ${money(inc - exp)}</p><p>Previous period income: SAR ${money(PREV.income)}</p><p>Previous period expenses: SAR ${money(PREV.expenses)}</p>`, user)); }
  if (p === '/reports/bs') { const L = ledger(), inc = income(L), exp = expenses(L), sumOf = re => r2(Object.keys(L).filter(a => re.test(a)).reduce((s, a) => s + bal(L, a), 0));
    const assets = sumOf(/^(Cash|Accounts receivable|VAT receivable|Prepaid|Office equipment|Accumulated depreciation)/i), liab = r2(-sumOf(/payable|accrued/i)), equity = r2(-bal(L, 'Capital') + inc - exp);
    return html(200, shell('Balance sheet', `<p>Total current assets: SAR ${money(assets)}</p><p>Total current liabilities: SAR ${money(liab)}</p><p>Total assets: SAR ${money(assets)}</p><p>Total liabilities: SAR ${money(liab)}</p><p>Total equity (including current year profit): SAR ${money(equity)}</p>`, user)); }
  if (p === '/reports/aging') { const open = db.invoices.filter(i => due(i) > 0.004); return html(200, shell('Receivables aging', '<table border="1"><tr><th>Invoice</th><th>Customer</th><th>Current</th></tr>' + open.map(i => `<tr><td>${i.number}</td><td>${i.customer}</td><td>${money(due(i))}</td></tr>`).join('') + `</table><p>Grand total: SAR ${money(open.reduce((s, i) => s + due(i), 0))}</p>`, user)); }
  if (p === '/reports/vat') { const out = r2(db.invoices.reduce((s, i) => s + i.vat, 0) - db.notes.reduce((s, n) => s + n.vat, 0)), inp = r2(bal(ledger(), 'VAT receivable'));
    const base = cat => r2(db.invoices.reduce((s, i) => s + i.lines.filter(l => l.cat === cat).reduce((t, l) => t + l.qty * l.price, 0), 0));
    const salesS = r2(base('S') - db.notes.reduce((s, n) => s + n.net, 0)), buyS = r2(db.bills.reduce((s, b) => s + b.subtotal, 0) - db.dnotes.reduce((s, d) => s + d.net, 0));
    return html(200, shell('VAT report', `<p>Standard rated sales: SAR ${money(salesS)}</p><p>Zero rated sales: SAR ${money(base('Z'))}</p><p>Exempt sales: SAR ${money(base('E'))}</p><p>Standard rated purchases: SAR ${money(buyS)}</p><p>Output VAT on sales: SAR ${money(db.invoices.reduce((s, i) => s + i.vat, 0))}</p><p>Less VAT on credit notes: SAR ${money(db.notes.reduce((s, n) => s + n.vat, 0))}</p><p>Total output VAT: SAR ${money(out)}</p><p>Total input VAT on purchases: SAR ${money(inp)}</p><p>Net VAT due: SAR ${money(out - inp)}</p>`, user)); }
  if (p === '/reports/ap-aging') { const open = db.bills.filter(b => billDue(b) > 0.004); return html(200, shell('Payables aging', '<table border="1"><tr><th>Bill</th><th>Vendor</th><th>Current</th></tr>' + open.map(b => `<tr><td>${b.number}</td><td>${b.vendor}</td><td>${money(billDue(b))}</td></tr>`).join('') + `</table><p>Grand total: SAR ${money(open.reduce((s, b) => s + billDue(b), 0))}</p>`, user)); }
  if (p === '/reports/cashflow') { const L = ledger(), cash = bal(L, 'Cash'), inflow = r2(db.payments.reduce((s, x) => s + x.amount, 0) + db.incomes.reduce((s, x) => s + x.amount, 0)), outflow = r2(cash - 10000 - inflow);
    return html(200, shell('Cash flow', `<p>Period: this year to date</p><p>Cash at the start of the year: SAR ${money(10000)}</p><p>Cash received: SAR ${money(inflow)}</p><p>Cash paid: SAR ${money(-outflow)}</p><p>Net change in cash: SAR ${money(cash - 10000)}</p><p>Cash at the end of the period: SAR ${money(cash)}</p>`, user)); }
  // ----- purchases: bills, vendor payments and debit notes -----
  if (p === '/bills') return html(200, shell('Purchase bills', '<ul>' + db.bills.map(b => `<li><a href="/bills/${b.id}">${b.number} ${b.vendor} SAR ${money(b.total)}</a></li>`).join('') + '</ul>', user));
  if (p === '/bills/new') {
    if (req.method === 'POST') { const f = parse(body), b = build(f); if (!f.vendor) return html(200, shell('New purchase bill', billForm(f), user, 'Vendor is required.'));
      const bill = Object.assign({ id: db.bills.length + 1, number: nextNo('BILL'), vendor: f.vendor, paid: 0, issued: new Date().toISOString().slice(0, 10) }, b); db.bills.push(bill); log(user, 'Posted bill ' + bill.number); return go('/bills/' + bill.id); }
    return html(200, shell('New purchase bill', billForm({}), user));
  }
  if ((m = /^\/bills\/(\d+)$/.exec(p))) { const b = db.bills[+m[1] - 1]; if (!b) return html(404, shell('Not found', '', user));
    return html(200, shell('Purchase Bill ' + b.number, `<p>Bill number: ${b.number}</p><p>Bill date: ${b.issued}</p><p>Vendor: ${b.vendor}</p><table border="1"><tr><th>Item</th><th>Qty</th><th>Price</th><th>VAT category</th></tr>${b.lines.map(l => `<tr><td>${l.item}</td><td>${l.qty}</td><td>${money(l.price)}</td><td>${l.cat}</td></tr>`).join('')}</table>
      <p>Subtotal: SAR ${money(b.subtotal)}</p><p>VAT: SAR ${money(b.vat)}</p><p>Total: SAR ${money(b.total)}</p><p>Paid: SAR ${money(b.paid)}</p><p>Balance due: SAR ${money(billDue(b))}</p><p><a href="/vpayments/new?bill=${b.id}">Pay bill</a> | <a href="/dnotes/new?bill=${b.id}">Issue debit note</a></p>`, user)); }
  if (p === '/vpayments/new') { const b = db.bills[+qs.get('bill') - 1];
    if (req.method === 'POST') { const a = +parse(body).amount || 0; b.paid = r2(b.paid + a); db.vpayments.push({ bill: b.id, amount: a }); log(user, 'Paid bill ' + b.number); return go('/bills/' + b.id); }
    return html(200, shell('Pay bill ' + (b ? b.number : ''), '<form method="post">' + field('amount', 'Amount', 'number') + '<button type="submit">Save payment</button></form>', user)); }
  if (p === '/dnotes/new') { const b = db.bills[+qs.get('bill') - 1];
    if (req.method === 'POST') { const f = parse(body), net = r2(+f.amount || 0), vat = r2(net * 0.15); if (!f.reason) return html(200, shell('Debit note', '', user, 'A reason is required.'));
      const d = { id: db.dnotes.length + 1, number: nextNo('DN'), bill: b.id, net, vat, total: r2(net + vat), reason: f.reason, issued: new Date().toISOString().slice(0, 10) }; db.dnotes.push(d); log(user, 'Issued debit note ' + d.number + ' against ' + b.number); return go('/dnotes/' + d.id); }
    return html(200, shell('Debit note for ' + (b ? b.number : ''), '<form method="post">' + field('amount', 'Amount before VAT', 'number') + field('reason', 'Reason') + '<button type="submit">Save debit note</button></form>', user)); }
  if (p === '/dnotes') return html(200, shell('Debit notes', '<ul>' + db.dnotes.map(d => `<li><a href="/dnotes/${d.id}">${d.number} ${db.bills[d.bill - 1].vendor} SAR ${money(d.total)}</a></li>`).join('') + '</ul>', user));
  if ((m = /^\/dnotes\/(\d+)$/.exec(p))) { const d = db.dnotes[+m[1] - 1], b = d && db.bills[d.bill - 1]; if (!d) return html(404, shell('Not found', '', user));
    return html(200, shell('Debit Note ' + d.number, `<p>Debit note number: ${d.number}</p><p>Date: ${d.issued}</p><p>Vendor: ${b.vendor}</p><p>Refers to bill: ${b.number}</p><p>Reason: ${d.reason}</p><p>Amount before VAT: SAR ${money(d.net)}</p><p>VAT: SAR ${money(d.vat)}</p><p>Total: SAR ${money(d.total)}</p>`, user)); }
  // ----- expenses and other income paid or received in cash -----
  if (p === '/expenses' || p === '/income') { const list = p === '/expenses' ? db.expenses : db.incomes;
    return html(200, shell(p === '/expenses' ? 'Expenses' : 'Other income', '<ul>' + list.map(e => `<li><a href="${p}/${e.id}">${e.number} ${e.description} SAR ${money(e.amount)}</a></li>`).join('') + '</ul>', user)); }
  if (p === '/expenses/new' || p === '/income/new') { const exp = p === '/expenses/new', list = exp ? db.expenses : db.incomes, k = exp ? 'EXP' : 'INC';
    if (req.method === 'POST') { const f = parse(body), a = r2(+f.amount || 0); const e = { id: list.length + 1, number: nextNo(k), description: f.description || '', amount: a, issued: new Date().toISOString().slice(0, 10) }; list.push(e); log(user, 'Recorded ' + e.number); return go((exp ? '/expenses/' : '/income/') + e.id); }
    return html(200, shell(exp ? 'New expense' : 'New other income', '<form method="post">' + field('description', 'Description') + field('amount', 'Amount', 'number') + '<button type="submit">' + (exp ? 'Save expense' : 'Save income') + '</button></form>', user)); }
  if ((m = /^\/(expenses|income)\/(\d+)$/.exec(p))) { const e = (m[1] === 'expenses' ? db.expenses : db.incomes)[+m[2] - 1]; if (!e) return html(404, shell('Not found', '', user));
    return html(200, shell((m[1] === 'expenses' ? 'Expense ' : 'Other income ') + e.number, `<p>Reference: ${e.number}</p><p>Date: ${e.issued}</p><p>Description: ${e.description}</p><p>Amount: SAR ${money(e.amount)}</p><p>Paid from or into: Cash</p>`, user)); }
  if (p === '/audit') return html(200, shell('Audit log', '<table border="1"><tr><th>Date and time</th><th>User</th><th>Action</th></tr>' + db.audit.map(a => `<tr><td>${a.at}</td><td>${a.user}</td><td>${a.action}</td></tr>`).join('') + '</table>', user));
  html(404, shell('Not found', '', user));
}).listen(+process.env.PORT || 4700, () => console.log('TestBooks on ' + (process.env.PORT || 4700)));
