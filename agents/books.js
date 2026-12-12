'use strict';
// Prepare The Books: before the roles' tasks, Super Bot fills the test system with a synthetic company's month
// (sales at 15%, zero rated and exempt; receipts; credit notes; purchase bills; payments to vendors; debit notes;
// expenses; other income; and, where the system has a journal screen, an accrual, a prepayment and depreciation).
// It keeps its own shadow books of everything it posted, reads the reports before and after, and checks that each
// figure moved by exactly what was posted. Expected figures always come from these rules, never from the AI.
const browse = require('./browse');
const SK = require('./skills');
const zatca = require('./zatca');

const r2 = n => Math.round(n * 100) / 100;
const RATE = { S: 0.15, Z: 0, E: 0 };
const VOLUMES = { light: 1, full: 2, heavy: 4 };
const num = v => { if (typeof v === 'number') return v; if (v == null || v === '') return NaN;
  let s = String(v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[^\d.,()-]/g, '');
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s); s = s.replace(/[()-]/g, '');
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld && /^\d{1,2}$/.test(s.slice(lc + 1))) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return neg ? -n : n; };
const money = n => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'not shown';

// A seeded random generator, so the same run can be repeated exactly.
function rng(seed) { let s = (Math.abs(seed | 0) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }

const TYPES = {
  sale: { name: 'Sales invoice', plural: 'Sales invoices', skills: ['vat-ksa', 'zatca-einvoice'] },
  receipt: { name: 'Customer payment', plural: 'Customer payments', skills: ['receivables'] },
  credit: { name: 'Credit note', plural: 'Credit notes', skills: ['credit-debit-notes', 'vat-ksa'] },
  bill: { name: 'Purchase bill', plural: 'Purchase bills', skills: ['vat-ksa'] },
  payout: { name: 'Vendor payment', plural: 'Vendor payments', skills: [] },
  debit: { name: 'Debit note', plural: 'Debit notes', skills: ['credit-debit-notes', 'vat-ksa'] },
  expense: { name: 'Expense', plural: 'Expenses', skills: [] },
  income: { name: 'Other income', plural: 'Other income', skills: [] },
  journal: { name: 'Journal entry', plural: 'Journal entries', skills: ['double-entry', 'accruals-revenue'] },
};

// The synthetic month. Every document says what it should do to the books (its effects), worked out here.
// o: { volume, seed, customers, vendors, items: { S, Z, E }, purchaseItem, journals, have: { type: true|false } }
function scenario(o) {
  o = Object.assign({ volume: 'full', seed: 7, journals: false, have: {} }, o || {});
  const k = VOLUMES[o.volume] || VOLUMES.full, rnd = rng(o.seed), docs = [];
  const has = t => o.have[t] !== false;
  const customers = (o.customers && o.customers.length ? o.customers : ['Spotfix Test Trading Co', 'Al Noor Contracting', 'Riyadh Office Supplies']);
  const vendors = (o.vendors && o.vendors.length ? o.vendors : ['Gulf Office Supplies', 'Najd Logistics']);
  const items = Object.assign({ S: 'Consulting services', Z: 'Services exported outside the GCC', E: 'Residential rent' }, o.items || {});
  const buy = o.purchaseItem || items.S;
  // Prices with halalas now and then, so rounding is exercised: 1,250.00, 3,480.50, 2,199.75 ...
  const price = (lo, hi) => { const base = Math.round(lo + rnd() * (hi - lo)); const cents = [0, 0, 0.5, 0.25, 0.75][Math.floor(rnd() * 5)]; return r2(base + cents); };
  const line = (cat, lo, hi) => ({ item: cat === 'P' ? buy : items[cat], qty: 1, price: price(lo, hi), category: cat === 'P' ? 'S' : cat });
  const add = d => { d.n = docs.length + 1; d.no = docs.filter(x => x.type === d.type).length + 1; docs.push(d); return d; };
  for (let u = 0; u < k; u++) {
    const c = i => customers[(u * 4 + i) % customers.length], v = i => vendors[(u * 2 + i) % vendors.length];
    const s1 = has('sale') && add({ type: 'sale', customer: c(0), lines: [line('S', 800, 6000)] });
    const s2 = has('sale') && add({ type: 'sale', customer: c(1), lines: [line('S', 500, 3000), line('S', 300, 2500)] });
    const s3 = has('sale') && add({ type: 'sale', customer: c(2), lines: [line('S', 900, 5000), line('Z', 1500, 8000)] });
    has('sale') && add({ type: 'sale', customer: c(3), lines: [line('S', 400, 2000), line('E', 1000, 4000)] });
    if (has('receipt') && s1) add({ type: 'receipt', customer: s1.customer, of: s1.n, full: true });
    if (has('receipt') && s2) add({ type: 'receipt', customer: s2.customer, of: s2.n, share: 0.4 });
    if (has('credit') && s3) add({ type: 'credit', customer: s3.customer, of: s3.n, amount: r2(Math.max(50, Math.round(s3.lines[0].price * 0.2 / 10) * 10)), category: 'S' });
    const b1 = has('bill') && add({ type: 'bill', vendor: v(0), lines: [line('P', 600, 4000)] });
    const b2 = has('bill') && add({ type: 'bill', vendor: v(1), lines: [line('P', 300, 2000), line('P', 200, 1500)] });
    if (has('payout') && b1) add({ type: 'payout', vendor: b1.vendor, of: b1.n, full: true });
    if (has('debit') && b2 && (u % 2 === 0 || k === 1)) add({ type: 'debit', vendor: b2.vendor, of: b2.n, amount: r2(Math.max(20, Math.round(b2.lines[0].price * 0.1 / 10) * 10)) });
    if (has('expense')) add({ type: 'expense', description: ['Office cleaning', 'Internet and phone', 'Fuel', 'Printing'][u % 4], amount: price(150, 1200) });
    if (has('income') && (u % 2 === 0)) add({ type: 'income', description: 'Bank interest received', amount: price(50, 600) });
  }
  // Month-end entries, where the system has a journal screen.
  if (o.journals && has('journal')) {
    add({ type: 'journal', kind: 'accrual', description: 'Spotfix test: electricity used this month, not yet billed', lines: [{ account: 'Utilities expense', debit: 1800, credit: 0 }, { account: 'Accrued expenses', debit: 0, credit: 1800 }] });
    add({ type: 'journal', kind: 'prepaid', description: 'Spotfix test: rent paid one year in advance', lines: [{ account: 'Prepaid rent', debit: 12000, credit: 0 }, { account: 'Cash', debit: 0, credit: 12000 }] });
    add({ type: 'journal', kind: 'amortise', description: 'Spotfix test: one month of prepaid rent used', lines: [{ account: 'Rent expense', debit: 1000, credit: 0 }, { account: 'Prepaid rent', debit: 0, credit: 1000 }] });
    add({ type: 'journal', kind: 'depreciation', description: 'Spotfix test: monthly depreciation of office equipment', lines: [{ account: 'Depreciation expense', debit: 750, credit: 0 }, { account: 'Accumulated depreciation', debit: 0, credit: 750 }] });
  }
  for (const d of docs) d.label = TYPES[d.type].name + ' ' + d.no;
  return docs;
}

// Totals of a document from its lines, at each line's VAT rate, rounded per line to the halala.
function totals(lines) {
  const net = r2(lines.reduce((s, l) => s + (+l.qty || 1) * (+l.price || 0), 0));
  const vat = r2(lines.reduce((s, l) => s + r2((+l.qty || 1) * (+l.price || 0) * (RATE[l.category || 'S'] || 0)), 0));
  return { net, vat, total: r2(net + vat) };
}

// What a created document does to the books. "shown" holds what the system showed for the document it refers to.
function effects(d, shownOf) {
  const e = { revenue: 0, expenses: 0, receivables: 0, payables: 0, outputVat: 0, inputVat: 0, cash: 0, salesS: 0, salesZ: 0, salesE: 0, purchasesS: 0 };
  // The taxable amounts by VAT category, as a VAT return shows them.
  const base = (lines, pre) => { for (const l of lines) { const k = pre + (l.category || 'S'); if (k in e) e[k] = r2(e[k] + (+l.qty || 1) * (+l.price || 0)); } };
  if (d.type === 'sale') { const t = totals(d.lines); e.revenue = t.net; e.outputVat = t.vat; e.receivables = t.total; base(d.lines, 'sales'); }
  if (d.type === 'receipt') { e.receivables = -d.amount; e.cash = d.amount; }
  if (d.type === 'credit') { const v = r2(d.amount * RATE[d.category || 'S']); e.revenue = -d.amount; e.outputVat = -v; e.receivables = -r2(d.amount + v); e['sales' + (d.category || 'S')] = -d.amount; }
  if (d.type === 'bill') { const t = totals(d.lines); e.expenses = t.net; e.inputVat = t.vat; e.payables = t.total; e.purchasesS = t.net; }
  if (d.type === 'payout') { e.payables = -d.amount; e.cash = -d.amount; }
  if (d.type === 'debit') { const v = r2(d.amount * 0.15); e.expenses = -d.amount; e.inputVat = -v; e.payables = -r2(d.amount + v); e.purchasesS = -d.amount; }
  if (d.type === 'expense') { e.expenses = d.amount; e.cash = -d.amount; }
  if (d.type === 'income') { e.revenue = d.amount; e.cash = d.amount; }
  if (d.type === 'journal') for (const l of d.lines) { const amt = r2((+l.debit || 0) - (+l.credit || 0));
    if (/expense/i.test(l.account) && !/accrued|prepaid/i.test(l.account)) e.expenses = r2(e.expenses + amt); if (/^cash|bank/i.test(l.account)) e.cash = r2(e.cash + amt); }
  return e;
}

// The goal for one document, in plain words. A profile may add how to do it in its system (hint) or replace the goal.
const fmtLines = lines => JSON.stringify(lines.map(l => ({ item: l.item, qty: l.qty || 1, price: l.price, vatCategory: l.category || 'S' })));
function goalFor(d, ref, prof) {
  const P = ((prof || {}).books || {}).docs || {}, own = P[d.type] || {};
  const G = {
    sale: () => 'Create a sales invoice for customer "' + d.customer + '", dated today, with these lines: ' + fmtLines(d.lines) + '. vatCategory S is standard rated 15%, Z is zero rated, E is exempt: use the item or tax that matches. Save it, then post or approve it so it counts in the books. Do not send or e-mail it. Then read from the saved invoice its number, the subtotal before VAT, the VAT and the total.',
    receipt: () => 'Record a customer payment of ' + money(d.amount) + ' SAR from "' + d.customer + '" against sales invoice ' + (ref && ref.number) + ', dated today, into the main bank account. Save it so it counts in the books. Then read the amount paid and the balance still due on invoice ' + (ref && ref.number) + '.',
    credit: () => 'Issue a credit note (or a sales return) against sales invoice ' + (ref && ref.number) + ' of customer "' + d.customer + '" for ' + money(d.amount) + ' SAR before VAT, at the standard 15% rate, with the reason "Spotfix test: price adjustment". Save it so it counts in the books. Then read the credit note number, the amount before VAT (as net), the VAT and the total.',
    bill: () => 'Create a purchase bill (a vendor invoice) from vendor "' + d.vendor + '", dated today, with these lines: ' + fmtLines(d.lines) + '. vatCategory S is standard rated 15%. Save it, then post or approve it so it counts in the books. Then read its number, the subtotal before VAT, the VAT and the total.',
    payout: () => 'Record a payment of ' + money(d.amount) + ' SAR to vendor "' + d.vendor + '" against purchase bill ' + (ref && ref.number) + ', dated today, from the main bank account. Save it so it counts in the books. Then read the amount paid and the balance still due on bill ' + (ref && ref.number) + '.',
    debit: () => 'Issue a debit note (or a purchase return) against purchase bill ' + (ref && ref.number) + ' of vendor "' + d.vendor + '" for ' + money(d.amount) + ' SAR before VAT, at the standard 15% rate, with the reason "Spotfix test: returned goods". Save it so it counts in the books. Then read its number, the amount before VAT (as net), the VAT and the total.',
    expense: () => 'Record an expense of ' + money(d.amount) + ' SAR for "' + d.description + '", dated today, paid from the main bank account, with no VAT. Save it so it counts in the books. Then read its number or reference and the amount.',
    income: () => 'Record other income (money received that is not from an invoice) of ' + money(d.amount) + ' SAR for "' + d.description + '", dated today, received into the main bank account, with no VAT. Save it so it counts in the books. Then read its number or reference and the amount.',
    journal: () => 'Create and post a manual journal entry dated today with the description "' + d.description + '" and these lines: ' + JSON.stringify(d.lines) + '. Use the closest existing account for each line. Then read its number, the total debit and the total credit.',
  };
  const read = { sale: ['number', 'subtotal', 'vat', 'total'], receipt: ['paid', 'due'], credit: ['number', 'net', 'vat', 'total'], bill: ['number', 'subtotal', 'vat', 'total'], payout: ['paid', 'due'], debit: ['number', 'net', 'vat', 'total'], expense: ['number', 'amount'], income: ['number', 'amount'], journal: ['number', 'debit', 'credit'] }[d.type];
  return { id: 'books-' + d.type + '-' + d.no, name: d.label, goal: own.goal ? own.goal(d, ref) : G[d.type](), hint: own.hint || '', read, maxSteps: own.maxSteps || 45 };
}

// The reports read before and after. Each read returns the figures it names; empty when the system has no such figure.
const READS = [
  { id: 'pl', name: 'Profit and loss', read: ['income', 'expenses', 'netProfit'],
    goal: 'Open the profit and loss (income statement) report for the current year, or the widest period it allows, and read total income or revenue (as income), total expenses (as expenses) and net profit (as netProfit; a loss is negative).' },
  { id: 'tb', name: 'Trial balance', read: ['debit', 'credit', 'receivables', 'payables', 'outputVat', 'inputVat', 'cash'],
    goal: 'Open the trial balance for the current year and read: the total debit (as debit) and total credit (as credit); the balance of accounts receivable (as receivables); of accounts payable (as payables); of VAT or tax payable on sales, also called output VAT (as outputVat); of VAT or tax receivable on purchases, also called input VAT (as inputVat); and the total of all bank and cash accounts (as cash). Give each balance as a positive number when it is on its usual side (debit for receivables, input VAT, bank and cash; credit for payables and output VAT) and as a negative number when it is on the other side; the Tables list shows which column each figure is in. If the system keeps one VAT account for both, give its balance as outputVat and leave inputVat empty. Leave a value empty when the account is not listed.' },
  { id: 'bs', name: 'Balance sheet', read: ['assets', 'liabilities', 'equity'],
    goal: 'Open the balance sheet (statement of financial position) as at today and read total assets (as assets), total liabilities (as liabilities) and total equity including the current year profit or loss (as equity). Leave a figure empty if the report does not show it, and all of them if the system has no balance sheet.' },
  { id: 'vat', name: 'VAT report', read: ['outputVat', 'inputVat', 'netVat', 'salesS', 'salesZ', 'salesE', 'purchasesS'],
    goal: 'Open the VAT or tax report (tax summary, VAT return) for the current year and read the total VAT on sales, output VAT (as outputVat), the total VAT on purchases, input VAT (as inputVat), and the net VAT due (as netVat). If it shows the taxable amounts, also read the standard rated sales before VAT (as salesS), the zero rated sales (as salesZ), the exempt sales (as salesE) and the standard rated purchases before VAT (as purchasesS). Leave any figure empty that the report does not show, and all of them if the system has no such report.' },
  { id: 'aging', name: 'Aging reports', read: ['arTotal', 'apTotal'],
    goal: 'Open the receivables aging report and read its grand total (as arTotal). Then open the payables aging report (bill aging) and read its grand total (as apTotal). Leave a value empty if the report does not exist.' },
  { id: 'cash', name: 'Cash flow', read: ['netCash'],
    goal: 'Open the cash flow report for the current year and read the net change in cash for the period (as netCash; a decrease is negative). Leave it empty if the system has no cash flow report.' },
  // Only when a CEO role is in the team: the figures an executive sees first.
  { id: 'dash', name: 'Dashboard', read: ['revenue', 'profit', 'cash', 'receivables'], when: x => !!(x.want && x.want.dash),
    goal: 'Open the main dashboard (the first page after signing in, or the accounting dashboard) and read the figures it shows for total revenue or income (as revenue), net profit (as profit), cash or bank balance (as cash) and money owed by customers, receivables (as receivables). Read only the dashboard, not the reports. Leave a figure empty if the dashboard does not show it.' },
];

// The tie-out: each figure moved (after minus before) by exactly what Super Bot posted.
function tieOut(before, after, posted, ctx) {
  const B = before || {}, A = after || {}, n = posted.length, tol = 0.05 + 0.01 * n, checks = [];
  const sum = k => r2(posted.reduce((s, d) => s + (d.effects[k] || 0), 0));
  const exp = { revenue: sum('revenue'), expenses: sum('expenses'), receivables: sum('receivables'), payables: sum('payables'), outputVat: sum('outputVat'), inputVat: sum('inputVat'), cash: sum('cash'),
    salesS: sum('salesS'), salesZ: sum('salesZ'), salesE: sum('salesE'), purchasesS: sum('purchasesS') };
  exp.netProfit = r2(exp.revenue - exp.expenses);
  // An account that was not listed before (a fresh system) and is listed after counts as zero before.
  const read = r => r && !r.failed && !r.missing;
  const shown = (src, key, which) => { const v = num(((which === 'b' ? B : A)[src] || {})[key]); if (which === 'b' && !Number.isFinite(v) && read(B[src]) && Number.isFinite(num((A[src] || {})[key]))) return 0; return v; };
  const moved = (src, key) => { const b = shown(src, key, 'b'), a = shown(src, key, 'a'); return Number.isFinite(a) && Number.isFinite(b) ? r2(a - b) : NaN; };
  // what: the figure; why: what should have moved it; owner: the role that answers for it (accountant, tax, cfo, ceo).
  const add = (what, src, key, expected, why, ref, skill, owner) => {
    const name = what + ' moves by ' + why, b = shown(src, key, 'b'), a = shown(src, key, 'a'), m = moved(src, key);
    if (!Number.isFinite(b) || !Number.isFinite(a)) { checks.push({ name, what, report: src, before: money(b), after: money(a), moved: 'not shown', expected: money(expected), pass: null, ref, skill, owner }); return; }
    checks.push({ name, what, report: src, before: money(b), after: money(a), moved: money(m), expected: money(expected), pass: Math.abs(m - expected) <= tol, ref, skill, owner });
  };
  // A check between two figures the system shows (no "before"): pass when they agree.
  const pair = (name, what, src, after, expected, pass, ref, skill, owner) => checks.push({ name, what, report: src, before: '', after, moved: '', expected, pass, ref, skill, owner });
  const pct = x => Number.isFinite(x) ? (Math.round(x * 1000) / 10).toFixed(1) + '%' : 'not shown';
  add('Revenue in the profit and loss', 'pl', 'income', exp.revenue, 'the sales, credit notes and other income posted', 'IFRS 15; IAS 1 profit or loss', 'Financial Statements (IAS 1)', 'cfo');
  add('Expenses in the profit and loss', 'pl', 'expenses', exp.expenses, 'the bills, debit notes, expenses and journals posted', 'IAS 1 profit or loss', 'Financial Statements (IAS 1)', 'cfo');
  add('Net profit', 'pl', 'netProfit', exp.netProfit, 'revenue less expenses posted', 'IAS 1 profit or loss', 'Financial Statements (IAS 1)', 'cfo');
  add('Accounts receivable', 'tb', 'receivables', exp.receivables, 'sales less customer payments and credit notes', 'Sub-ledger to general ledger', 'Reconciliation', 'accountant');
  add('Accounts payable', 'tb', 'payables', exp.payables, 'bills less vendor payments and debit notes', 'Sub-ledger to general ledger', 'Reconciliation', 'accountant');
  add('Output VAT in the trial balance', 'tb', 'outputVat', exp.outputVat, 'the VAT on sales less credit notes', 'Saudi VAT: output tax', 'Saudi VAT', 'tax');
  add('Input VAT in the trial balance', 'tb', 'inputVat', exp.inputVat, 'the VAT on bills less debit notes', 'Saudi VAT: input tax', 'Saudi VAT', 'tax');
  add('Bank and cash', 'tb', 'cash', exp.cash, 'money received less money paid', 'Cash', 'Reconciliation', 'accountant');
  add('Equity in the balance sheet', 'bs', 'equity', exp.netProfit, 'the net profit posted', 'IAS 1: statement of financial position', 'Financial Statements (IAS 1)', 'cfo');
  add('Output VAT in the VAT report', 'vat', 'outputVat', exp.outputVat, 'the VAT on sales less credit notes', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Input VAT in the VAT report', 'vat', 'inputVat', exp.inputVat, 'the VAT on bills less debit notes', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Net VAT due in the VAT report', 'vat', 'netVat', r2(exp.outputVat - exp.inputVat), 'output VAT less input VAT posted', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Standard rated sales in the VAT report', 'vat', 'salesS', exp.salesS, 'the standard rated sales less credit notes posted', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Zero rated sales in the VAT report', 'vat', 'salesZ', exp.salesZ, 'the zero rated sales posted', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Exempt sales in the VAT report', 'vat', 'salesE', exp.salesE, 'the exempt sales posted', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Standard rated purchases in the VAT report', 'vat', 'purchasesS', exp.purchasesS, 'the standard rated bills less debit notes posted', 'Saudi VAT return', 'VAT Return', 'tax');
  add('Receivables aging', 'aging', 'arTotal', exp.receivables, 'sales less customer payments and credit notes', 'Aging agrees with the ledger', 'Receivables And Collections', 'accountant');
  add('Payables aging', 'aging', 'apTotal', exp.payables, 'bills less vendor payments and debit notes', 'Aging agrees with the ledger', 'Reconciliation', 'accountant');
  add('Net change in cash in the cash flow', 'cash', 'netCash', exp.cash, 'money received less money paid', 'IAS 7 statement of cash flows', 'Financial Statements (IAS 1)', 'cfo');
  if (A.dash || B.dash) {
    add('Revenue on the dashboard', 'dash', 'revenue', exp.revenue, 'the revenue posted', 'Management reporting must agree with the books (IAS 1)', 'Management Reporting', 'ceo');
    add('Net profit on the dashboard', 'dash', 'profit', exp.netProfit, 'the net profit posted', 'Management reporting must agree with the books (IAS 1)', 'Management Reporting', 'ceo');
    add('Cash on the dashboard', 'dash', 'cash', exp.cash, 'money received less money paid', 'Management reporting must agree with the books (IAS 1)', 'Management Reporting', 'ceo');
    add('Receivables on the dashboard', 'dash', 'receivables', exp.receivables, 'sales less customer payments and credit notes', 'Management reporting must agree with the books (IAS 1)', 'Management Reporting', 'ceo');
  }
  // Still in balance afterwards, and the statements agree with each other.
  const d = shown('tb', 'debit', 'a'), c = shown('tb', 'credit', 'a');
  if (Number.isFinite(d) && Number.isFinite(c)) pair('The trial balance still balances after the month', 'Trial balance totals', 'tb', money(d) + ' / ' + money(c), 'equal', Math.abs(d - c) <= 0.01, 'Double-entry bookkeeping', 'Double-Entry Bookkeeping', 'accountant');
  const ar = shown('aging', 'arTotal', 'a'), arTb = shown('tb', 'receivables', 'a');
  if (Number.isFinite(ar) && Number.isFinite(arTb)) pair('The receivables aging equals accounts receivable', 'Receivables aging against the ledger', 'aging', money(ar) + ' / ' + money(arTb), 'equal', Math.abs(ar - arTb) <= 0.01, 'Sub-ledger to general ledger', 'Reconciliation', 'accountant');
  const as = shown('bs', 'assets', 'a'), li = shown('bs', 'liabilities', 'a'), eq = shown('bs', 'equity', 'a');
  if ([as, li, eq].every(Number.isFinite)) pair('The balance sheet balances after the month', 'Assets against liabilities plus equity', 'bs', money(as) + ' / ' + money(r2(li + eq)), 'equal', Math.abs(as - (li + eq)) <= 0.01, 'IAS 1: statement of financial position', 'Financial Statements (IAS 1)', 'cfo');
  const mCf = moved('cash', 'netCash'), mTb = moved('tb', 'cash');
  if (Number.isFinite(mCf) && Number.isFinite(mTb)) pair('The cash flow agrees with the change in bank and cash', 'Cash flow against bank and cash in the trial balance', 'cash', money(mCf) + ' / ' + money(mTb), 'equal', Math.abs(mCf - mTb) <= 0.01, 'IAS 7 statement of cash flows', 'Financial Statements (IAS 1)', 'cfo');
  const mInc = moved('pl', 'income'), mNp = moved('pl', 'netProfit');
  if (Number.isFinite(mInc) && mInc && Number.isFinite(mNp) && exp.revenue) { const sys = mNp / mInc, want = exp.netProfit / exp.revenue;
    pair('The net margin of the month equals the margin of what was posted', 'Net margin of the month', 'pl', pct(sys), pct(want), Math.abs(sys - want) <= 0.001, 'IAS 1 profit or loss', 'Financial Statements (IAS 1)', 'cfo'); }
  const mOut = moved('vat', 'outputVat'), mS = moved('vat', 'salesS');
  if (Number.isFinite(mOut) && Number.isFinite(mS) && mS) pair('The VAT on sales is 15% of the standard rated sales', 'VAT on sales against standard rated sales', 'vat', money(mOut) + ' / ' + money(mS), money(r2(mS * 0.15)), Math.abs(mOut - mS * 0.15) <= tol, 'Saudi VAT: 15% standard rate; zero-rated and exempt supplies carry no VAT', 'Saudi VAT', 'tax');
  return { expected: exp, checks, shared: !!(ctx && ctx.shared) };
}

// Checks on one created document: its figures, from the rules.
function docChecks(d, R, ref) {
  const out = [], chk = (name, expected, actual, ok, refTxt) => out.push({ name, expected: money(expected), actual: money(actual), pass: ok, ref: refTxt });
  const near = (a, b, t) => Number.isFinite(a) && Math.abs(a - b) <= (t || 0.01);
  if (d.type === 'sale' || d.type === 'bill') { const t = totals(d.lines), n = d.lines.length, a = { s: num(R.subtotal), v: num(R.vat), t: num(R.total) };
    chk('Subtotal before VAT', t.net, a.s, near(a.s, t.net), 'Sum of the line amounts');
    chk('VAT', t.vat, a.v, near(a.v, t.vat, 0.011 * n), d.lines.some(l => l.category === 'Z' || l.category === 'E') ? 'Saudi VAT: zero-rated and exempt lines carry no VAT' : 'Saudi VAT: 15% standard rate');
    chk('Total with VAT', t.total, a.t, near(a.t, t.total, 0.011 * n), 'Total = subtotal + VAT'); }
  if (d.type === 'credit' || d.type === 'debit') { const v = r2(d.amount * 0.15), a = { n: num(R.net), v: num(R.vat), t: num(R.total) };
    chk('Amount before VAT', d.amount, a.n, near(a.n, d.amount), 'VAT Implementing Regulations Article 40');
    chk('VAT reversed', v, a.v, near(a.v, v), 'VAT Implementing Regulations Article 40'); chk('Note total', r2(d.amount + v), a.t, near(a.t, r2(d.amount + v)), 'Total = amount + VAT'); }
  if (d.type === 'receipt' || d.type === 'payout') {
    chk('Amount paid', d.amount, num(R.paid), near(num(R.paid), d.amount), d.type === 'receipt' ? 'Accounts receivable' : 'Accounts payable');
    if (ref && Number.isFinite(ref.dueBefore)) { const due = r2(ref.dueBefore - d.amount); chk('Balance still due', due, num(R.due), near(num(R.due), due), d.type === 'receipt' ? 'Accounts receivable' : 'Accounts payable'); } }
  if (d.type === 'expense' || d.type === 'income') chk('Amount', d.amount, num(R.amount), near(num(R.amount), d.amount), 'As recorded');
  if (d.type === 'journal') { const dr = r2(d.lines.reduce((s, l) => s + l.debit, 0)); chk('Total debit', dr, num(R.debit), near(num(R.debit), dr), 'Double-entry bookkeeping'); chk('Total credit', dr, num(R.credit), near(num(R.credit), dr), 'Double-entry bookkeeping'); }
  return out;
}

// Short "what worked last time" text from a finished document of the same kind, so the AI goes straight there.
function learned(steps) {
  const s = (steps || []).filter(x => !x.error && !['done', 'fail', 'unreadable', 'wait', 'more'].includes(x.action)).map(x => browse.stepText(x)).join('; ');
  return s ? s.slice(0, 1200) : '';
}

// Run the books: read the reports, create the documents, read the reports again and tie out. Returns the books summary.
// x: { page, ai, origin, base, home, prof, volume, seed, stop, log, hooksFor(name, skills), progress(current, books), F, persona }
async function run(x) {
  const P = (x.prof && x.prof.books) || {}, t0 = Date.now();
  const docs = scenario({ volume: x.volume, seed: x.seed, customers: P.customers, vendors: P.vendors, items: P.items, purchaseItem: P.purchaseItem, journals: P.journals !== false, have: P.have || {} });
  // A shared demo (other visitors post too) can move company totals during the run: the tie-out says so.
  const shared = P.shared instanceof RegExp ? P.shared.test(String(x.base || '')) : !!P.shared;
  const out = { volume: x.volume || 'full', system: x.prof ? x.prof.name : '', startedAt: new Date().toISOString(), docs: [], before: {}, after: {}, gaps: [], notes: [], shared };
  const byType = {}; for (const d of docs) { byType[d.type] = byType[d.type] || { done: 0, total: 0, failed: 0 }; byType[d.type].total++; }
  const meter = (now) => x.progress && x.progress(now, { done: out.docs.filter(d => d.status === 'created').length, failed: out.docs.filter(d => d.status !== 'created').length, total: docs.length, byType, phase: now });
  const go = async () => { if (x.home) await x.page.goto(x.home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); };
  // The skills each document needs, and the preparing role's own skills that are used while preparing the books.
  const ownBooks = SK.forBooks(x.persona), skillText = ids => SK.brief(ids.map(SK.byId).filter(Boolean).concat(ownBooks), 1400);
  const doRead = async (which) => {
    const res = {};
    for (const r of READS) {
      if (x.stop()) break;
      if (r.when && !r.when(x)) continue;
      meter((which === 'before' ? 'Reading the reports before: ' : 'Reading the reports after: ') + r.name);
      await go();
      const hint = (P.reports || {})[r.id] || '';
      if (hint === false) { res[r.id] = { missing: true }; continue; }
      const run = await browse.perform(x.page, x.ai, { goal: r.goal, read: r.read, hint, system: x.prof && x.prof.name, general: x.prof && x.prof.general, data: { base: x.base }, role: x.persona.name, skills: skillText(['double-entry', 'reconciliation']) },
        Object.assign({ origin: x.origin, stop: x.stop, maxSteps: 30 }, x.hooksFor('Books: ' + (which === 'before' ? 'reports before' : 'reports after') + ': ' + r.name, ['Reconciliation'])));
      res[r.id] = run.status === 'done' ? Object.assign({}, run.result || {}) : { failed: true, note: run.note };
      if (run.aiError) break;
    }
    return res;
  };
  // 1. The reports as they are now.
  out.before = await doRead('before'); out.beforeAt = new Date().toISOString();
  // 2. The month, document by document. A document that refers to another (a payment to an invoice) waits for it.
  const memo = {}, lastSteps = {}, fails = {};
  for (const d of docs) {
    if (x.stop()) break;
    const ref = d.of ? memo[d.of] : null, rec = { n: d.n, type: d.type, label: d.label, of: d.of, customer: d.customer, vendor: d.vendor, description: d.description, lines: d.lines, status: 'skipped', note: '' };
    out.docs.push(rec);
    if (d.of && (!ref || !ref.number)) { rec.note = 'Skipped: the document it refers to was not created.'; byType[d.type].failed++; continue; }
    if ((fails[d.type] || 0) >= 2) { rec.note = 'Skipped: two ' + TYPES[d.type].plural.toLowerCase() + ' in a row could not be created.'; byType[d.type].failed++; continue; }
    if (d.type === 'receipt' || d.type === 'payout') d.amount = d.full ? (Number.isFinite(ref.dueBefore) ? ref.dueBefore : ref.total) : r2(Math.round((ref.total || 0) * (d.share || 0.4) / 10) * 10);
    rec.amount = d.amount;
    const task = goalFor(d, ref, x.prof);
    if (lastSteps[d.type]) task.hint = (task.hint ? task.hint + ' ' : '') + 'What worked for the previous ' + TYPES[d.type].name.toLowerCase() + ' (same screens, other values): ' + lastSteps[d.type];
    meter('Preparing the books: ' + d.label + ' of ' + byType[d.type].total);
    await go();
    const run = await browse.perform(x.page, x.ai, Object.assign({}, task, { system: x.prof && x.prof.name, general: x.prof && x.prof.general, data: { base: x.base }, role: x.persona.name, skills: skillText(TYPES[d.type].skills) }),
      Object.assign({ origin: x.origin, stop: x.stop, maxSteps: task.maxSteps }, x.hooksFor('Books: ' + d.label, TYPES[d.type].skills.map(id => (SK.byId(id) || {}).name).filter(Boolean).concat(ownBooks.map(k => k.name)))));
    rec.steps = run.steps.length; rec.note = run.note || '';
    // The last steps, so a person can see where a document got stuck.
    if (run.status !== 'done') rec.trail = run.steps.slice(-8).map(st => browse.stepText(st) + (st.error ? ': ' + st.error : ''));
    if (run.status !== 'done') { rec.status = 'failed'; fails[d.type] = (fails[d.type] || 0) + 1; byType[d.type].failed++; if (run.aiError) { out.notes.push(/spending limit/i.test(run.note || '') ? 'The spending limit for this run was reached while preparing the books, so the rest of the month was not created.' : 'The AI stopped answering: ' + (run.note || '').slice(0, 200)); break; } continue; }
    fails[d.type] = 0; lastSteps[d.type] = learned(run.steps);
    const R = run.result || {}; rec.status = 'created'; rec.number = R.number ? String(R.number).slice(0, 60) : ''; rec.result = R; rec.at = new Date().toISOString(); byType[d.type].done++;
    // The ZATCA QR code on a sales invoice, read from the page by code (not by the AI) while the invoice is open.
    if (d.type === 'sale') { const qr = await zatca.readQr(x.page).catch(() => null);
      rec.qr = qr ? (qr.tlv ? Object.fromEntries(Object.entries(qr.tlv).map(([k, v]) => [k, String(v).slice(0, 80)])) : { raw: String(qr.raw).slice(0, 120) }) : null;
      if (qr) rec.qrChecks = zatca.checkQr(qr, { total: R.total, vat: R.vat }); }
    rec.checks = docChecks(d, R, ref); rec.pass = rec.checks.every(c => c.pass);
    // What the books should now say, from the rules (for a payment: the amount Super Bot paid).
    rec.effects = effects(d);
    if (d.type === 'sale' || d.type === 'bill') { const t = totals(d.lines); memo[d.n] = { number: rec.number, total: Number.isFinite(num(R.total)) ? num(R.total) : t.total, dueBefore: Number.isFinite(num(R.total)) ? num(R.total) : t.total }; }
    if ((d.type === 'receipt' || d.type === 'payout' || d.type === 'credit' || d.type === 'debit') && ref) { const paid = d.type === 'credit' || d.type === 'debit' ? r2(d.amount * 1.15) : d.amount; ref.dueBefore = r2((ref.dueBefore || ref.total) - paid); }
    if (!rec.pass && x.F) {
      const bad = rec.checks.filter(c => !c.pass);
      const res = x.F.add({ rule: d.type === 'sale' && bad.some(c => /VAT/.test(c.name)) ? 'acct-zatca' : 'acct-wrong', scope: 'site', key: 'books|' + d.type + '|' + d.no, url: x.page.url(), severity: ['sale', 'bill', 'credit', 'debit'].includes(d.type) ? 'high' : 'medium', source: 'persona',
        ref: [...new Set(bad.map(c => c.ref))].join('; '), title: x.persona.name + ': ' + d.label + ' has wrong figures. ' + bad.map(c => c.name + ' should be ' + c.expected + ', the system shows ' + c.actual).join('; ').slice(0, 160),
        detail: bad.map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; ') + '. Created by Super Bot while preparing the books' + (rec.number ? ' (' + rec.number + ')' : '') + '.',
        evidence: { persona: x.persona.id, books: true, document: rec.label, number: rec.number, checks: rec.checks, skills: TYPES[d.type].skills.map(id => (SK.byId(id) || {}).name).filter(Boolean) } });
      if (res && res.isNew && run.shots) res.group.shot = run.shots.last;
    }
  }
  // Types the system could not do at all are a gap to report, not a pass.
  for (const [t, v] of Object.entries(byType)) if (v.total && !v.done && v.failed) out.gaps.push(TYPES[t].plural + ': none could be created (' + ((out.docs.find(d => d.type === t && d.note) || {}).note || 'no reason given').slice(0, 200) + ')');
  if (P.journals === false) out.gaps.push('No manual journal entries: ' + (P.journalsNote || 'this system has no screen for them, so month-end accruals, prepaid costs and depreciation cannot be booked.'));
  // 3. The reports again, and the tie-out.
  if (!x.stop()) { out.after = await doRead('after'); out.afterAt = new Date().toISOString(); }
  const posted = out.docs.filter(d => d.status === 'created' && d.effects);
  out.tie = tieOut(out.before, out.after, posted, { shared: out.shared });
  out.summary = { created: posted.length, planned: docs.length, failed: out.docs.filter(d => d.status === 'failed').length, skipped: out.docs.filter(d => d.status === 'skipped').length, wrongDocs: out.docs.filter(d => d.pass === false).length,
    tiesPassed: out.tie.checks.filter(c => c.pass === true).length, tiesFailed: out.tie.checks.filter(c => c.pass === false).length, tiesNotShown: out.tie.checks.filter(c => c.pass === null).length, minutes: Math.round((Date.now() - t0) / 60000) };
  // Each check is answered by the role that owns it when that role is in the team (the CFO for the statements, the Tax
  // specialist for VAT, the CEO for the dashboard), otherwise by the role that prepared the books.
  const who = owner => (x.team || []).find(p => (p.role || p.id) === owner) || x.persona;
  for (const c of out.tie.checks) { const w = who(c.owner); c.by = w.id; c.byName = w.name; }
  if (x.F) {
    for (const c of out.tie.checks.filter(c => c.pass === false)) { const w = who(c.owner);
      x.F.add({ rule: 'acct-wrong', scope: 'site', key: 'books-tie|' + c.name, url: x.home || x.base, severity: 'high', source: 'persona', ref: c.ref,
        title: w.name + ': ' + (c.moved ? c.what + ' did not move by what was posted (moved ' + c.moved + ', expected ' + c.expected + ')' : c.name + ' (shows ' + c.after + ')'),
        detail: (c.moved ? 'Before: ' + c.before + '. After: ' + c.after + '. It moved by ' + c.moved + '; the ' + posted.length + ' documents Super Bot created should have moved it by ' + c.expected + ' (' + c.name.replace(/^.*? moves by /, '') + ').' : c.name + ': ' + c.after + '.') + (out.shared ? ' This is a shared demo: other people\'s work during the run can also move company totals.' : ''),
        evidence: { persona: w.id, books: true, tie: c, skills: [c.skill].filter(Boolean) } });
    }
    // A QR code that is there but does not match its invoice is wrong whatever the invoice type.
    for (const d of out.docs.filter(d => (d.qrChecks || []).some(k => !k.pass))) { const w = who('tax'), bad = d.qrChecks.filter(k => !k.pass);
      x.F.add({ rule: 'acct-zatca', scope: 'site', key: 'books-qr|' + d.n, url: x.home || x.base, severity: 'high', source: 'persona', ref: 'ZATCA QR code specification',
        title: w.name + ': the QR code on ' + d.label + (d.number ? ' (' + d.number + ')' : '') + ' does not match the invoice. ' + bad.map(k => k.name + ': ' + k.actual).join('; ').slice(0, 140),
        detail: bad.map(k => k.name + ': expected ' + k.expected + ', the QR code holds ' + k.actual).join('; ') + '. Read by code from the invoice page right after Super Bot created it.',
        evidence: { persona: w.id, books: true, document: d.label, number: d.number, checks: d.qrChecks, qr: d.qr, skills: ['ZATCA QR Code'] } });
    }
    for (const g of out.gaps) x.F.add({ rule: 'acct-control', scope: 'site', key: 'books-gap|' + g.slice(0, 40), url: x.home || x.base, severity: 'medium', source: 'persona', ref: 'Month-end close', title: x.persona.name + ': ' + g.split(':')[0] + ' could not be done in this system', detail: g, evidence: { persona: x.persona.id, books: true, skills: ['Period Close'] } });
  }
  meter('Books prepared: ' + posted.length + ' of ' + docs.length + ' documents');
  return out;
}

module.exports = { run, scenario, totals, effects, tieOut, docChecks, goalFor, READS, TYPES, VOLUMES };
