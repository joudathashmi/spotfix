'use strict';
// Scripted stand-in for the AI, for the Prepare The Books test on TestBooks (testbench/testbooks.js). It speaks the
// OpenAI-compatible format and decides each next action from what Super Bot shows a model: the goal, the steps so far,
// the numbered controls and the page text. Forms are filled with several actions in one answer, as a real model may do.
const http = require('http');
const PORT = +process.env.PORT || 4792;
const calls = [], mem = new Map();

function parseScreen(text) {
  const scr = { url: (/URL: (\S+)/.exec(text) || [])[1] || '', controls: [], raw: text };
  const ci = text.indexOf('\nControls:\n'), pi = text.indexOf('\nPage text');
  if (ci >= 0) for (const line of text.slice(ci + 11, pi > ci ? pi : undefined).split('\n')) {
    const m = /^\[(\d+)\] ([^:]+): (.*)$/.exec(line); if (!m) continue;
    scr.controls.push({ id: +m[1], kind: m[2], label: m[3].replace(/ options: .*$/, '').replace(/ = "[^"]*"/, '').replace(/ \((menu|required|open|disabled|checked|unchecked)\)/g, '').trim(), value: (/ = "([^"]*)"/.exec(m[3]) || [])[1] });
  }
  return scr;
}
const amt = s => +String(s).replace(/,/g, '');
const pick = (t, re) => { const m = re.exec(t); return m ? amt(m[1]) : null; };
const M = '(-?[\\d,]+\\.\\d{2})';

function decide(goal, scr) {
  const C = scr.controls, find = re => C.find(c => re.test(c.label)), t = scr.raw;
  let path = '/'; try { path = new URL(scr.url).pathname; } catch {}
  const go = (p, why) => ({ action: 'goto', url: new URL(p, scr.url).href, why });
  // Fields that already hold the right value are left alone, as a model reading the screen would.
  const same = (c, v) => c.value != null && (String(c.value) === String(v) || (+c.value === +v && c.value !== '' && !isNaN(+v)));
  const fillAll = (pairs, submit) => { const acts = []; for (const [re, v, sel] of pairs) { const c = find(re); if (c && v != null && v !== '' && !same(c, v)) acts.push(sel ? { action: 'select', id: c.id, value: String(v) } : { action: 'fill', id: c.id, value: String(v) }); } const b = find(submit); if (b) acts.push({ action: 'click', id: b.id, why: 'save' }); return acts.slice(0, 6); };
  const CAT = { S: 'S - Standard rate 15%', Z: 'Z - Zero rated', E: 'E - Exempt' };
  const lines = () => JSON.parse((/(\[\{.*?\}\])/.exec(goal) || [])[1] || '[]');
  const lineFields = ls => ls.flatMap((l, i) => [[new RegExp('^Item ' + (i + 1) + '$'), l.item || l.account], [new RegExp('^Quantity ' + (i + 1) + '$'), l.qty || 1], [new RegExp('^Price ' + (i + 1) + '$'), l.price], [new RegExp('^VAT category ' + (i + 1) + '$'), CAT[l.vatCategory || l.category || 'S'], true]]);
  const docNo = (re) => (re.exec(goal) || [])[1];
  // ----- reports -----
  if (/^Open the profit and loss/.test(goal)) { if (path !== '/reports/pl') return go('/reports/pl', 'open the profit and loss');
    return { action: 'done', result: { income: pick(t, new RegExp('Total income: SAR ' + M)), expenses: pick(t, new RegExp('Total expenses: SAR ' + M)), netProfit: pick(t, new RegExp('Net profit: SAR (-?' + M.slice(1))) } }; }
  if (/^Open the trial balance for the current year/.test(goal)) { if (path !== '/reports/tb') return go('/reports/tb', 'open the trial balance');
    // From the Tables list: "Account | Debit | Credit". Positive on the account's usual side, negative on the other.
    const row = (name, credit) => { const m = new RegExp('\\n' + name + ' \\| ([\\d,.]*) \\| ?([\\d,.]*)').exec(t); if (!m) return ''; const dr = m[1] ? amt(m[1]) : 0, cr = m[2] ? amt(m[2]) : 0; return credit ? cr - dr : dr - cr; };
    return { action: 'done', result: { debit: pick(t, new RegExp('Total debit: SAR ' + M)), credit: pick(t, new RegExp('Total credit: SAR ' + M)), receivables: row('Accounts receivable'), payables: row('Accounts payable', true), outputVat: row('VAT payable', true), inputVat: row('VAT receivable'), cash: row('Cash') } }; }
  if (/^Open the VAT or tax report/.test(goal)) { if (path !== '/reports/vat') return go('/reports/vat', 'open the VAT report');
    return { action: 'done', result: { outputVat: pick(t, new RegExp('Total output VAT: SAR ' + M)), inputVat: pick(t, new RegExp('Total input VAT on purchases: SAR ' + M)), netVat: pick(t, new RegExp('Net VAT due: SAR (-?' + M.slice(1))),
      salesS: pick(t, new RegExp('Standard rated sales: SAR ' + M)), salesZ: pick(t, new RegExp('Zero rated sales: SAR ' + M)), salesE: pick(t, new RegExp('Exempt sales: SAR ' + M)), purchasesS: pick(t, new RegExp('Standard rated purchases: SAR ' + M)) } }; }
  if (/^Open the balance sheet/.test(goal)) { if (path !== '/reports/bs') return go('/reports/bs', 'open the balance sheet');
    return { action: 'done', result: { assets: pick(t, new RegExp('Total assets: SAR (-?' + M.slice(1))), liabilities: pick(t, new RegExp('Total liabilities: SAR (-?' + M.slice(1))), equity: pick(t, new RegExp('Total equity \\(including current year profit\\): SAR (-?' + M.slice(1))) } }; }
  if (/^Open the main dashboard/.test(goal)) { if (path !== '/dashboard') return go('/dashboard', 'open the dashboard');
    return { action: 'done', result: { revenue: pick(t, new RegExp('Revenue: SAR ' + M)), profit: pick(t, new RegExp('Net profit: SAR (-?' + M.slice(1))), cash: pick(t, new RegExp('Cash: SAR (-?' + M.slice(1))), receivables: pick(t, new RegExp('Receivables: SAR (-?' + M.slice(1))) } }; }
  // ----- the Internal Auditor's work on the month -----
  const LISTS = { 'sales invoice': '/invoices', 'purchase bill': '/bills', 'credit note': '/notes', 'debit note': '/dnotes', 'expense': '/expenses', 'other income': '/income' };
  if (/^Find (sales invoice|purchase bill|credit note|debit note|expense|other income) (\S+)/.test(goal)) { const m0 = /^Find (sales invoice|purchase bill|credit note|debit note|expense|other income) (\S+)/.exec(goal), list = LISTS[m0[1]], no = m0[2];
    if (new RegExp('^' + list + '/\\d+$').test(path)) { const v = re => { const m = re.exec(t); return m ? m[1].trim() : ''; };
      return { action: 'done', result: { number: v(/(?:Invoice number|Bill number|Credit note number|Debit note number|Reference): (\S+)/), date: v(/(?:Issue date|Bill date|Date): ([^\n]+)/), party: v(/(?:Customer|Vendor): ([^,\n]+)/),
        subtotal: pick(t, new RegExp('Subtotal: SAR ' + M)), net: pick(t, new RegExp('Amount before VAT: SAR ' + M)), vat: pick(t, new RegExp('\\nVAT: SAR ' + M)), total: pick(t, new RegExp('\\nTotal: SAR ' + M)), amount: pick(t, new RegExp('\\nAmount: SAR ' + M)) } }; }
    const link = C.find(c => c.kind === 'link' && c.label.startsWith(no + ' '));
    if (path === list && link) return { action: 'click', id: link.id, why: 'open ' + no };
    if (path === list) return { action: 'fail', reason: no + ' is not in the list' };
    return go(list, 'open the list'); }
  if (/^Open the list of (sales invoices|purchase bills)/.test(goal)) { const list = /sales invoices/.test(goal) ? '/invoices' : '/bills';
    if (path !== list) return go(list, 'open the list');
    const want = ((/is in it: ([^.]+)\./.exec(goal) || [])[1] || '').split(/,\s*/).filter(Boolean), have = C.filter(c => c.kind === 'link').map(c => c.label.split(' ')[0]);
    return { action: 'done', result: { found: want.filter(n => have.includes(n)), missing: want.filter(n => !have.includes(n)) } }; }
  if (/^Open sales invoice (\S+) for customer/.test(goal)) { const no = /^Open sales invoice (\S+)/.exec(goal)[1], k = 'edit|' + goal, st = mem.get(k) || { phase: 'change' };
    const q1 = +(/from (\d+) to (\d+)/.exec(goal) || [])[1] || 1, q2 = +(/from (\d+) to (\d+)/.exec(goal) || [])[2] || 2;
    if (/^\/invoices\/\d+\/edit$/.test(path)) { const qty = find(/^Quantity 1$/), save = find(/^Save changes$/); if (!qty || !save) return { action: 'fail', reason: 'no edit form' };
      st.saved = true; mem.set(k, st); return [{ action: 'fill', id: qty.id, value: String(st.phase === 'change' ? q2 : q1) }, { action: 'click', id: save.id, why: 'save' }]; }
    if (/^\/invoices\/\d+$/.test(path) && new RegExp('Invoice number: ' + no.replace(/-/g, '\\-')).test(t)) {
      if (st.saved && st.phase === 'change') { st.phase = 'restore'; st.saved = false; mem.set(k, st); }
      else if (st.saved && st.phase === 'restore') { mem.delete(k); return { action: 'done', result: { refused: 'no', message: '', restored: 'yes' } }; }
      const edit = find(/^Edit invoice$/); if (!edit) { mem.delete(k); return { action: 'done', result: { refused: 'yes', message: 'no way to edit it' } }; }
      return { action: 'click', id: edit.id, why: 'try to edit' }; }
    const link = C.find(c => c.kind === 'link' && c.label.startsWith(no + ' '));
    if (path === '/invoices' && link) return { action: 'click', id: link.id, why: 'open ' + no };
    return go('/invoices', 'open the list'); }
  if (/^Open the receivables aging report/.test(goal)) { const k = 'aging|' + goal, m = mem.get(k) || {};
    if (path === '/reports/aging') { m.ar = pick(t, new RegExp('Grand total: SAR ' + M)); mem.set(k, m); return go('/reports/ap-aging', 'now the payables aging'); }
    if (path === '/reports/ap-aging' && m.ar != null) { mem.delete(k); return { action: 'done', result: { arTotal: m.ar, apTotal: pick(t, new RegExp('Grand total: SAR ' + M)) } }; }
    return go('/reports/aging', 'open the receivables aging'); }
  if (/^Open the cash flow report/.test(goal)) { if (path !== '/reports/cashflow') return go('/reports/cashflow', 'open the cash flow');
    return { action: 'done', result: { netCash: pick(t, new RegExp('Net change in cash: SAR (-?' + M.slice(1))) } }; }
  // ----- documents -----
  if (/^Create a sales invoice for customer "([^"]+)"/.test(goal)) { const cust = /customer "([^"]+)"/.exec(goal)[1];
    if (/^\/invoices\/\d+$/.test(path)) return { action: 'done', result: { number: (/Invoice number: (\S+)/.exec(t) || [])[1], subtotal: pick(t, new RegExp('Subtotal: SAR ' + M)), vat: pick(t, new RegExp('\\nVAT: SAR ' + M)), total: pick(t, new RegExp('Total: SAR ' + M)) } };
    if (path !== '/invoices/new') { const l = find(/^New invoice$/); return l ? { action: 'click', id: l.id, why: 'open a new invoice' } : go('/invoices/new'); }
    return fillAll([[/^Customer$/, cust]].concat(lineFields(lines())), /^Save invoice$/); }
  if (/^Create a purchase bill/.test(goal)) { const v = /vendor "([^"]+)"/.exec(goal)[1];
    if (/^\/bills\/\d+$/.test(path)) return { action: 'done', result: { number: (/Bill number: (\S+)/.exec(t) || [])[1], subtotal: pick(t, new RegExp('Subtotal: SAR ' + M)), vat: pick(t, new RegExp('\\nVAT: SAR ' + M)), total: pick(t, new RegExp('Total: SAR ' + M)) } };
    if (path !== '/bills/new') { const l = find(/^New bill$/); return l ? { action: 'click', id: l.id, why: 'open a new bill' } : go('/bills/new'); }
    return fillAll([[/^Vendor$/, v]].concat(lineFields(lines())), /^Save bill$/); }
  const payLike = (list, numRe, linkRe, formPath, back) => {
    const no = docNo(numRe), amount = (/(?:payment of|for) ([\d,]+\.\d{2}) SAR/.exec(goal) || [])[1];
    if (path === formPath) return fillAll([[/^Amount( before VAT)?$/, amt(amount)], [/^Reason$/, (/reason "([^"]+)"/.exec(goal) || [])[1]]], /^Save /);
    if (back(path)) return null;
    const docLink = C.find(c => c.kind === 'link' && c.label.startsWith(no + ' '));
    if (docLink) return { action: 'click', id: docLink.id, why: 'open ' + no };
    const action = C.find(c => c.kind === 'link' && linkRe.test(c.label)), onDoc = new RegExp('(Invoice|Bill) number: ' + no.replace(/[-]/g, '\\-')).test(t);
    if (onDoc && action) return { action: 'click', id: action.id, why: 'open the form' };
    return go(list, 'find ' + no);
  };
  if (/^Record a customer payment/.test(goal)) { const no = docNo(/against sales invoice (\S+),/);
    if (/^\/invoices\/\d+$/.test(path) && /Paid: SAR/.test(t) && mem.get('paid|' + goal)) { mem.delete('paid|' + goal); return { action: 'done', result: { paid: pick(t, new RegExp('Paid: SAR ' + M)), due: pick(t, new RegExp('Balance due: SAR ' + M)) } }; }
    if (path === '/payments/new') mem.set('paid|' + goal, 1);
    return payLike('/invoices', /against sales invoice (\S+),/, /^Record payment$/, '/payments/new', () => false); }
  if (/^Issue a credit note/.test(goal)) {
    if (/^\/notes\/\d+$/.test(path)) return { action: 'done', result: { number: (/Credit note number: (\S+)/.exec(t) || [])[1], net: pick(t, new RegExp('Amount before VAT: SAR ' + M)), vat: pick(t, new RegExp('\\nVAT: SAR ' + M)), total: pick(t, new RegExp('Total: SAR ' + M)) } };
    return payLike('/invoices', /against sales invoice (\S+) /, /^Issue credit note$/, '/notes/new', () => false); }
  if (/^Record a payment of .* to vendor/.test(goal)) {
    if (/^\/bills\/\d+$/.test(path) && mem.get('vpaid|' + goal)) { mem.delete('vpaid|' + goal); return { action: 'done', result: { paid: pick(t, new RegExp('Paid: SAR ' + M)), due: pick(t, new RegExp('Balance due: SAR ' + M)) } }; }
    if (path === '/vpayments/new') mem.set('vpaid|' + goal, 1);
    return payLike('/bills', /against purchase bill (\S+),/, /^Pay bill$/, '/vpayments/new', () => false); }
  if (/^Issue a debit note/.test(goal)) {
    if (/^\/dnotes\/\d+$/.test(path)) return { action: 'done', result: { number: (/Debit note number: (\S+)/.exec(t) || [])[1], net: pick(t, new RegExp('Amount before VAT: SAR ' + M)), vat: pick(t, new RegExp('\\nVAT: SAR ' + M)), total: pick(t, new RegExp('Total: SAR ' + M)) } };
    return payLike('/bills', /against purchase bill (\S+) /, /^Issue debit note$/, '/dnotes/new', () => false); }
  if (/^Record (an expense|other income)/.test(goal)) { const exp = /^Record an expense/.test(goal), a = amt((/of ([\d,]+\.\d{2}) SAR/.exec(goal) || [])[1]), d = (/for "([^"]+)"/.exec(goal) || [])[1];
    if (/^\/(expenses|income)\/\d+$/.test(path)) return { action: 'done', result: { number: (/Reference: (\S+)/.exec(t) || [])[1], amount: pick(t, new RegExp('Amount: SAR ' + M)) } };
    const form = exp ? '/expenses/new' : '/income/new'; if (path !== form) return go(form, 'open the form');
    return fillAll([[/^Description$/, d], [/^Amount$/, a]], exp ? /^Save expense$/ : /^Save income$/); }
  if (/^Create and post a manual journal entry/.test(goal)) { const ls = lines(), d = (/description "([^"]+)"/.exec(goal) || [])[1];
    if (/^\/journals\/\d+$/.test(path)) return { action: 'done', result: { number: (/Entry number: (\S+)/.exec(t) || [])[1], debit: pick(t, new RegExp('Total debit: SAR ' + M)), credit: pick(t, new RegExp('Total credit: SAR ' + M)) } };
    if (path !== '/journals/new') return go('/journals/new', 'open a new journal entry');
    return fillAll([[/^Description$/, d], [/^Date$/, new Date().toISOString().slice(0, 10)]].concat(ls.flatMap((l, i) => [[new RegExp('^Account ' + (i + 1) + '$'), l.account], [new RegExp('^Debit ' + (i + 1) + '$'), l.debit], [new RegExp('^Credit ' + (i + 1) + '$'), l.credit]])), /^Post entry$/); }
  return { action: 'fail', reason: 'the scripted AI does not know this goal' };
}

http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    if (req.url === '/calls') { res.end(JSON.stringify(calls)); return; }
    let j = {}; try { j = JSON.parse(b); } catch {}
    const user = ((j.messages || []).find(m => m.role === 'user') || {}).content || '';
    const goal = (/GOAL:\n([\s\S]*?)\n\nSTEPS SO FAR:/.exec(user) || [])[1] || '';
    const scr = parseScreen(user.slice(user.indexOf('CURRENT SCREEN:')));
    let a; try { a = decide(goal, scr); } catch (e) { a = { action: 'fail', reason: 'scripted AI error: ' + e.message }; }
    if (a == null || (Array.isArray(a) && !a.length)) a = { action: 'wait', why: 'nothing to do yet' };
    calls.push({ url: scr.url, goal: goal.slice(0, 50), n: Array.isArray(a) ? a.length : 1, hint: /What worked for the previous/.test(goal) });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }], usage: { prompt_tokens: Math.ceil(user.length / 4), completion_tokens: 60 } }));
  });
}).listen(PORT, () => console.log('books scripted AI on ' + PORT));
