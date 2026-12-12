'use strict';
// Scripted stand-in for the AI that drives Super Bot's browser, for tests only. It speaks the OpenAI-compatible format and
// decides each next action from what Super Bot shows a model: the goal, the steps so far, the numbered controls and the page text.
// It only knows two jobs (create and post a sales invoice; read the trial balance totals), and it reads values from the screen
// exactly as a model would have to, so a test passes only if the screen reading, the waits and the dropdowns really work.
const http = require('http');
const PORT = +process.env.PORT || 4790;
const calls = [];

function parseScreen(text) {
  const scr = { url: (/URL: (\S+)/.exec(text) || [])[1] || '', controls: [], text: '', tables: '', more: /use \{"action":"more"\}/.test(text), raw: text };
  const ci = text.indexOf('\nControls:\n'), pi = text.indexOf('\nPage text');
  if (ci >= 0) for (const line of text.slice(ci + 11, pi > ci ? pi : undefined).split('\n')) {
    const m = /^\[(\d+)\] ([^:]+): (.*)$/.exec(line); if (!m) continue;
    const rest = m[3], value = (/ = "([^"]*)"/.exec(rest) || [])[1];
    scr.controls.push({ id: +m[1], kind: m[2], label: rest.replace(/ = "[^"]*"/, '').replace(/ \[row: .*$/, '').replace(/ \((menu|open list|dialog|behind the dialog|required|checked|unchecked|open|disabled|has an error)\)/g, '').trim(), value, row: (/\[row: ([^\]]*)\]/.exec(rest) || [])[1] || '', menu: / \(menu\)/.test(rest), list: / \(open list\)/.test(rest) });
  }
  if (pi >= 0) { const after = text.slice(pi), ti = after.indexOf('\nTables:\n'); scr.text = ti >= 0 ? after.slice(0, ti) : after; scr.tables = ti >= 0 ? after.slice(ti) : ''; }
  return scr;
}
const nums = s => (s.match(/-?[\d,]+\.\d{2}/g) || []).map(x => +x.replace(/,/g, ''));

function decide(goal, history, scr) {
  const C = scr.controls, find = (re, f) => C.find(c => re.test(c.label) && (!f || f(c)));
  let path = '/'; try { path = new URL(scr.url).pathname; } catch {}
  if (/trial balance/i.test(goal)) {
    if (!/trial-balance|\/reports\/tb/.test(path)) { const l = find(/^Trial Balance$/i, c => c.kind === 'link'); return l ? { action: 'click', id: l.id, why: 'open the trial balance from the menu' } : { action: 'goto', url: new URL('/double-entry/trial-balance', scr.url).href }; }
    const all = scr.tables + '\n' + scr.text, tot = all.split('\n').find(l => /^(\s*\|\s*)?total\b/i.test(l.trim()) || /\|\s*Total\s*\|/.test(l) || /^Total\s/.test(l.trim()));
    const td = /Total debit:?[^\d\n]*([\d,]+\.\d{2})/i.exec(all), tc = /Total credit:?[^\d\n]*([\d,]+\.\d{2})/i.exec(all);
    if (td && tc) return { action: 'done', result: { debit: +td[1].replace(/,/g, ''), credit: +tc[1].replace(/,/g, '') }, note: 'Read Total debit and Total credit' };
    if (!tot) return scr.more ? { action: 'more', why: 'totals are further down' } : { action: 'wait', why: 'report still loading' };
    const n = nums(tot); return { action: 'done', result: { debit: n[0], credit: n[1] }, note: 'Read the Total row: ' + tot.trim() };
  }
  if (/sales invoice/i.test(goal)) {
    const lines = JSON.parse((/(\[\{.*?\}\])/.exec(goal) || [])[1] || '[]'), customer = (/customer "([^"]+)"/.exec(goal) || [])[1];
    if (/^\/sales-invoices\/\d+$/.test(path)) {
      const post = find(/^Post Invoice$/); if (post) return { action: 'click', id: post.id, why: 'post the draft' };
      if (!/Status:\s*\n?\s*Posted|Status: Posted/.test(scr.text)) return { action: 'wait', why: 'waiting for the invoice' };
      const t = scr.text, num = (/#(SI-[\d-]+)/.exec(t) || [])[1], pick = re => { const m = re.exec(t); return m ? +m[1].replace(/,/g, '') : null; };
      return { action: 'done', result: { number: num, subtotal: pick(/Subtotal \$([\d,]+\.\d{2})/), vat: pick(/\nTax \$([\d,]+\.\d{2})/), total: pick(/Total Amount \$([\d,]+\.\d{2})/) }, note: 'Posted invoice ' + num };
    }
    if (path === '/sales-invoices/create') {
      const open = C.filter(c => c.list && c.kind === 'option'); if (open.length) return { action: 'wait', why: 'a list is open' };
      const cust = find(/^Customer/, c => /dropdown/.test(c.kind)); if (cust && /Select customer/i.test(cust.value || '')) return { action: 'select', id: cust.id, value: customer, why: 'choose the customer' };
      const prods = C.filter(c => /^Product/.test(c.label) && /dropdown/.test(c.kind)), prices = C.filter(c => /^Unit Price/.test(c.label));
      for (let i = 0; i < prods.length && i < lines.length; i++) {
        if (/Select item/i.test(prods[i].value || '')) return { action: 'select', id: prods[i].id, value: lines[i].item, why: 'choose item for line ' + (i + 1) };
        if (prices[i] && (+prices[i].value || 0) !== +lines[i].price) return { action: 'fill', id: prices[i].id, value: String(lines[i].price), why: 'unit price for line ' + (i + 1) };
      }
      if (prods.length < lines.length) { const add = find(/^Add another item$/); return { action: 'click', id: add.id, why: 'add a line' }; }
      const save = find(/^Create Invoice$/); return { action: 'click', id: save.id, why: 'save the invoice' };
    }
    if (path === '/sales-invoices') { const plus = find(/^plus icon$/); return plus ? { action: 'click', id: plus.id, why: 'create a new invoice' } : { action: 'wait', why: 'list loading' }; }
    const l = find(/^Sales Invoices$/, c => c.kind === 'link'); return l ? { action: 'click', id: l.id, why: 'open sales invoices from the menu' } : { action: 'fail', reason: 'no Sales Invoices link' };
  }
  return { action: 'fail', reason: 'the scripted AI does not know this goal' };
}

http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    if (req.url === '/calls') { res.end(JSON.stringify(calls)); return; }
    let j = {}; try { j = JSON.parse(b); } catch {}
    const user = ((j.messages || []).find(m => m.role === 'user') || {}).content || '';
    const goal = (/GOAL:\n([\s\S]*?)\n\nSTEPS SO FAR:/.exec(user) || [])[1] || '', hist = (/STEPS SO FAR:\n([\s\S]*?)\n\nCURRENT SCREEN:/.exec(user) || [])[1] || '';
    const scr = parseScreen(user.slice(user.indexOf('CURRENT SCREEN:')));
    let a; try { a = decide(goal, hist, scr); } catch (e) { a = { action: 'fail', reason: 'scripted AI error: ' + e.message }; }
    calls.push({ url: scr.url, controls: scr.controls.length, action: a, skills: ((/Your skills for this task[^\n]*\n([\s\S]*)$/.exec(goal) || [])[1] || '').split('\n').map(l => (/^- ([^:]+):/.exec(l) || [])[1]).filter(Boolean), task: (/^(.{0,60})/.exec(goal) || [])[1] });
    // MESSY=1 answers the way real models sometimes do: several actions at once, wrapped, with prose, or not usable at all (once, then plainly when asked again).
    let content = JSON.stringify(a);
    if (process.env.MESSY) { const k = calls.length % 6, retry = /COULD NOT BE USED/.test(user);
      if (k === 1) content = JSON.stringify([a, { action: 'wait', why: 'then wait' }]);
      else if (k === 2) content = 'Next I will act on the screen.\n' + JSON.stringify(a) + '\n' + JSON.stringify({ action: 'wait' });
      else if (k === 3) content = JSON.stringify({ next_action: Object.assign({}, a, { action: undefined, type: a.action }), why: 'wrapped' });
      else if (k === 4 && !retry) content = 'I think the best next step is to continue with the form.';
      else if (k === 5) content = '```json\n' + JSON.stringify(a) + '\n```'; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: Math.ceil(user.length / 4), completion_tokens: 40 } }));
  });
}).listen(PORT, () => console.log('scripted AI on ' + PORT));
