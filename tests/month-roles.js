'use strict';
// End-to-end test: every finance role works from the month that Prepare The Books creates, on TestBooks
// (testbench/testbooks.js), driven by the scripted AI (tests/booksai.js). The team is the Accountant (prepares the books),
// the Tax and ZATCA Specialist, the CFO, the CEO and the Internal Auditor.
// TestBooks' planted bugs that the roles must catch from the month: (1) zero-rated lines charged 15% VAT, (3) a posted
// invoice can still be changed, (5) dashboard revenue includes VAT, (6) a debit note does not reverse VAT.
// Run: node tests/month-roles.js   (needs Playwright with Chromium, and qrcode for TestBooks)
const { spawn } = require('child_process');
const path = require('path');
const pw = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const ROOT = path.join(__dirname, '..');
const { runDoers } = require(path.join(ROOT, 'agents/doer'));
const llm = require(path.join(ROOT, 'agents/llm'));
const MONTH = require(path.join(ROOT, 'agents/month'));
const TB = 'http://localhost:4702', PWD = 'testbooks-test-password';
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + String(detail).slice(0, 300) + ']' : '')); };

(async () => {
  // Pure checks first: dates in the shapes systems show them, and the sample to vouch.
  check('A shown date matches the day it was posted, whatever its format', ['2026-12-12', '12/12/2026', '12-12-2026 10:15', 'Dec 12, 2026', '12 Dec 2026', '13/12/2026'].every(d => MONTH.sameDay(d, '2026-12-12T20:00:00Z')) && !MONTH.sameDay('2026-11-02', '2026-12-12T20:00:00Z') && !MONTH.sameDay('', '2026-12-12'));
  const kids = [spawn('node', [path.join(ROOT, 'testbench/testbooks.js')], { env: Object.assign({}, process.env, { PORT: '4702', TESTBOOKS_PASSWORD: PWD }) }), spawn('node', [path.join(__dirname, 'booksai.js')], { env: Object.assign({}, process.env, { PORT: '4793' }) })];
  await new Promise(r => setTimeout(r, 900));
  const b = await pw.chromium.launch();
  try {
    // Listed in an order that puts the auditor first: the books' preparer must still go first and the auditor last.
    const team = [
      { id: 'auditor', name: 'Internal Auditor', kind: 'reviewer', role: 'auditor', loginAs: 'accountant' },
      { id: 'cfo', name: 'CFO', kind: 'doer', role: 'cfo', tasks: [] },
      { id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant', tasks: [] },
      { id: 'tax', name: 'Tax And ZATCA Specialist', kind: 'doer', role: 'tax', loginAs: 'accountant', tasks: [] },
      { id: 'ceo', name: 'CEO', kind: 'doer', role: 'ceo', loginAs: 'cfo', tasks: [] },
    ];
    const found = []; const F = { add: f => { found.push(f); return { isNew: true, group: {} }; } };
    const ai = { provider: 'compatible', base: 'http://localhost:4793/v1', model: 'scripted', key: '', meter: new llm.Meter(40) };
    const updates = [], t0 = Date.now();
    const res = await runDoers({ browser: b, personas: team, ai, F, stop: () => false, log: () => {}, frame: () => {},
      env: { baseUrl: TB, loginUrl: TB + '/login', accounts: { accountant: { username: 'accountant@testbooks', password: PWD }, cfo: { username: 'cfo@testbooks', password: PWD }, ceo: { username: 'ceo@testbooks', password: PWD } }, confirmed: true },
      books: { on: true, volume: 'light', seed: 3 }, progress: (m, extra) => updates.push({ m, extra: JSON.parse(JSON.stringify(extra || {})) }) });
    const B = res.books || {}, T = (B.tie || {}).checks || [], role = id => res.find(r => r.persona === id) || { tasks: [] };
    const task = (id, tid) => role(id).tasks.find(t => t.id === tid) || {};
    console.log('  ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s, ' + ai.meter.calls + ' AI calls; books ' + JSON.stringify(B.summary || {}));
    if (process.env.MONTH_DUMP) require('fs').writeFileSync(process.env.MONTH_DUMP, JSON.stringify({ books: B, roles: res.map(r => Object.assign({}, r)) }));
    for (const r of res) for (const t of r.tasks) console.log('  ' + r.persona.padEnd(11) + (t.check ? (t.check.pass ? 'pass ' : 'FAIL ') : t.status.padEnd(5) + ' ') + t.name + (t.check && !t.check.pass ? ': ' + t.check.problem.slice(0, 200) : t.check ? '' : t.note ? ': ' + t.note.slice(0, 120) : ''));
    check('The books were prepared: 17 of 17 documents', (B.summary || {}).created === 17, JSON.stringify(B.summary));
    check('The preparer went first and the Internal Auditor last', res.map(r => r.persona).join(',') === 'accountant,cfo,tax,ceo,auditor', res.map(r => r.persona).join(','));
    check('The balance sheet and the dashboard were read before and after', ['bs', 'dash'].every(k => B.before[k] && !B.before[k].failed && B.after[k] && !B.after[k].failed), JSON.stringify({ bs: B.after.bs, dash: B.after.dash }));
    const own = id => T.filter(c => c.by === id).map(c => c.name);
    check('Every tie-out check is answered by the role that owns it', own('tax').length >= 8 && own('tax').every(n => /VAT/.test(n)) && own('cfo').some(n => /balance sheet/.test(n)) && own('ceo').every(n => /dashboard/.test(n)) && own('accountant').some(n => /receivable/i.test(n)), JSON.stringify({ tax: own('tax').length, cfo: own('cfo').length, ceo: own('ceo').length, acc: own('accountant').length }));
    const tx = task('tax', 'month-ties'), cf = task('cfo', 'month-ties'), ce = task('ceo', 'month-ties'), ac = task('accountant', 'month-ties');
    const ck = (t, re) => ((t.check || {}).checks || []).find(c => re.test(c.name)) || {};
    check('Each finance role has its month checks in its results', [tx, cf, ce, ac].every(t => t.month && t.check), [tx, cf, ce, ac].map(t => t.name).join(' | '));
    check('Tax: the VAT return by category ties out (standard, zero rated, exempt, purchases)', ['Standard rated sales', 'Zero rated sales', 'Exempt sales', 'Standard rated purchases'].every(n => ck(tx, new RegExp('^' + n)).pass === true) || ck(tx, /^Standard rated purchases/).pass === false, ['Standard rated sales', 'Zero rated sales', 'Exempt sales', 'Standard rated purchases'].map(n => n + ' ' + ck(tx, new RegExp('^' + n)).pass).join(', '));
    check('Tax: planted bug 1 caught in the return (VAT on sales is more than 15% of standard rated sales)', ck(tx, /15% of the standard rated sales/).pass === false, JSON.stringify(ck(tx, /15% of the standard rated sales/)));
    check('Tax: the QR code was read on every sales invoice of the month (none shown on standard invoices: noted, not failed)', task('tax', 'month-qr').status === 'done' && /No QR code was shown on the 4 sales invoices/.test(task('tax', 'month-qr').note || ''), task('tax', 'month-qr').note);
    check('CFO: equity moved by the net profit posted, and the balance sheet balances', ck(cf, /^Equity in the balance sheet/).pass === true && ck(cf, /balance sheet balances/).pass === true, JSON.stringify([ck(cf, /^Equity/), ck(cf, /balance sheet balances/)]));
    check('CFO: the cash flow agrees with bank and cash, and the month margin agrees', ck(cf, /cash flow agrees/).pass === true && ck(cf, /net margin of the month/).pass === true, JSON.stringify([ck(cf, /cash flow agrees/), ck(cf, /net margin/)]));
    check('CEO: planted bug 5 caught from the month (dashboard revenue moved by revenue plus VAT); profit and cash agree', ck(ce, /^Revenue on the dashboard/).pass === false && ck(ce, /^Net profit on the dashboard/).pass === true && ck(ce, /^Cash on the dashboard/).pass === true, JSON.stringify([ck(ce, /^Revenue/), ck(ce, /^Net profit/)]));
    const aud = role('auditor').tasks, vouch = aud.filter(t => /^month-vouch-/.test(t.id));
    check('Auditor: vouched a sample of 3 documents (an invoice, a bill and a credit note), all agree', vouch.length === 3 && vouch.every(t => t.check && t.check.pass) && /sales invoice/.test(vouch[0].name) && /purchase bill/.test(vouch[1].name) && /credit note/.test(vouch[2].name), vouch.map(t => t.name + ' ' + (t.check ? t.check.pass : t.status) + ' ' + (t.note || '')).join(' | '));
    check('Auditor: every invoice and bill of the month is in its list', ['month-listed-sale', 'month-listed-bill'].every(id => (task('auditor', id).check || {}).pass === true), JSON.stringify(aud.filter(t => /listed/.test(t.id)).map(t => [t.status, t.note, t.result])));
    const ed = task('auditor', 'month-edit-paid');
    check('Auditor: planted bug 3 caught: an invoice that has been paid could be changed', ed.check && ed.check.pass === false && found.some(f => f.rule === 'acct-control' && /Internal Auditor/.test(f.title)), JSON.stringify(ed.result));
    check('Auditor: the month\'s numbers are unique, in order and without gaps', (task('auditor', 'month-numbering').check || {}).pass === true, JSON.stringify((task('auditor', 'month-numbering').check || {}).checks));
    const fOf = re => found.find(f => re.test(f.title)) || { evidence: {} };
    check('Findings carry the role that owns them', fOf(/Output VAT in the VAT report did not move/).evidence.persona === 'tax' && fOf(/Revenue on the dashboard did not move/).evidence.persona === 'ceo' && fOf(/Accounts receivable did not move/).evidence.persona === 'accountant',
      found.filter(f => f.evidence && f.evidence.tie).map(f => f.evidence.persona + ': ' + f.title.slice(0, 60)).join(' || '));
    const last = (updates.filter(u => u.extra && u.extra.roles).pop() || {}).extra || {}, cardA = (last.roles || []).find(r => r.id === 'auditor') || {};
    check('The live view counts the month work on each role card', cardA.total === aud.length && cardA.done === aud.length, JSON.stringify(cardA));
  } finally { await b.close(); kids.forEach(k => k.kill()); }
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
