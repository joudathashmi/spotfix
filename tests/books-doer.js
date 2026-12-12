'use strict';
// End-to-end test of Prepare The Books on TestBooks (testbench/testbooks.js), driven by a scripted AI (tests/booksai.js).
// Super Bot reads the reports, creates a light month (sales, payments, a credit note, bills, a vendor payment, a debit note,
// an expense, other income and four journals), reads the reports again and ties out. TestBooks has planted bugs:
// zero-rated lines are charged 15% (1) and debit notes do not reverse VAT (6). The tie-out must catch both, and pass the rest.
// Run: node tests/books-doer.js   (needs Playwright with Chromium, and qrcode for TestBooks)
const { spawn } = require('child_process');
const path = require('path');
const pw = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const ROOT = path.join(__dirname, '..');
const { runDoers } = require(path.join(ROOT, 'agents/doer'));
const llm = require(path.join(ROOT, 'agents/llm'));
const TB = 'http://localhost:4701', PWD = 'testbooks-test-password';
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + String(detail).slice(0, 260) + ']' : '')); };

(async () => {
  const kids = [spawn('node', [path.join(ROOT, 'testbench/testbooks.js')], { env: Object.assign({}, process.env, { PORT: '4701', TESTBOOKS_PASSWORD: PWD }) }), spawn('node', [path.join(__dirname, 'booksai.js')], { env: Object.assign({}, process.env, { PORT: '4792' }) })];
  await new Promise(r => setTimeout(r, 900));
  const b = await pw.chromium.launch();
  try {
    const persona = { id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant', tasks: [] };
    const found = []; const F = { add: f => { found.push(f); return { isNew: true, group: {} }; } };
    const ai = { provider: 'compatible', base: 'http://localhost:4792/v1', model: 'scripted', key: '', meter: new llm.Meter(20) };
    const updates = [], t0 = Date.now();
    const res = await runDoers({ browser: b, personas: [persona], env: { baseUrl: TB, loginUrl: TB + '/login', accounts: { accountant: { username: 'accountant@testbooks', password: PWD } }, confirmed: true }, ai, F, stop: () => false, log: () => {},
      books: { on: true, volume: 'light', seed: 3 }, progress: (m, extra) => updates.push({ m, extra: JSON.parse(JSON.stringify(extra || {})) }), frame: () => {} });
    const B = res.books || {}, S = B.summary || {}, T = (B.tie || {}).checks || [];
    if (process.env.BOOKS_DUMP) require('fs').writeFileSync(process.env.BOOKS_DUMP, JSON.stringify(B));
    if (!B.summary) console.log("  books result: " + JSON.stringify(res.books).slice(0, 600) + " roles: " + JSON.stringify(res).slice(0, 300));
    console.log('  ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s, ' + ai.meter.calls + ' AI calls for ' + (B.docs || []).reduce((s, d) => s + (d.steps || 0), 0) + ' steps');
    for (const d of B.docs || []) console.log('  ' + d.label.padEnd(18) + d.status.padEnd(8) + (d.number || '').padEnd(10) + (d.pass === false ? 'WRONG: ' + d.checks.filter(c => !c.pass).map(c => c.name + ' ' + c.expected + ' vs ' + c.actual).join('; ') : d.note || ''));
    for (const d of (B.docs || []).filter(d => d.trail).slice(0, 3)) console.log('  trail of ' + d.label + ': ' + d.trail.join(' > '));
    for (const c of T) console.log('  ' + (c.pass === true ? 'ok    ' : c.pass === false ? 'WRONG ' : 'n/a   ') + c.name + ': moved ' + c.moved + ', expected ' + c.expected);
    check('Every document of the light month was created (13, plus 4 journals)', S.created === 17 && S.planned === 17, JSON.stringify(S));
    check('The reports were read before and after', ['pl', 'tb', 'vat', 'aging', 'cash'].every(k => B.before[k] && !B.before[k].failed && B.after[k] && !B.after[k].failed), JSON.stringify(B.before).slice(0, 200));
    const z = (B.docs || []).find(d => d.type === 'sale' && d.lines.some(l => l.category === 'Z'));
    check('Planted bug 1 caught on the document: the zero-rated line was charged VAT', z && z.pass === false && z.checks.some(c => c.name === 'VAT' && !c.pass), z && JSON.stringify(z.checks));
    const by = name => T.find(c => c.name.startsWith(name)) || {};
    check('Revenue, expenses and net profit moved by exactly what was posted', ['Revenue in the profit', 'Expenses in the profit', 'Net profit'].every(n => by(n).pass === true), ['Revenue in the profit', 'Expenses in the profit', 'Net profit'].map(n => by(n).moved + ' / ' + by(n).expected).join(', '));
    check('Bank and cash, the cash flow and the payables aging moved by exactly what was posted', [by('Bank and cash'), by('Net change in cash'), by('Payables aging')].every(c => c.pass === true));
    check('Planted bug 1 caught in the books: receivables and output VAT moved more than posted', [by('Accounts receivable'), by('Output VAT in the trial'), by('Output VAT in the VAT'), by('Receivables aging')].every(c => c.pass === false));
    check('Planted bug 6 caught in the books: input VAT and payables did not come down by the debit note VAT', [by('Input VAT in the trial'), by('Input VAT in the VAT'), by('Accounts payable')].every(c => c.pass === false), by('Input VAT in the trial').moved + ' vs ' + by('Input VAT in the trial').expected);
    check('The trial balance still balances, and the aging agrees with the ledger', by('The trial balance still balances').pass === true && by('The receivables aging equals').pass === true);
    check('Each difference is a finding with what moved and what was expected', found.filter(f => f.evidence && f.evidence.tie).length === T.filter(c => c.pass === false).length && found.some(f => /did not move by what was posted/.test(f.title)), found.map(f => f.title).slice(0, 3).join(' || '));
    check('No manual-journal gap is reported for a system that has journals', !(B.gaps || []).some(g => /journal/i.test(g)), (B.gaps || []).join('; '));
    const calls = await fetch('http://localhost:4792/calls').then(r => r.json()).catch(() => []), batch = calls.filter(c => c.n > 1).length;
    check('Forms are filled with several actions per AI answer', batch >= 10 && ai.meter.calls < (B.docs || []).reduce((s, d) => s + (d.steps || 0), 0), batch + ' answers with several actions; ' + ai.meter.calls + ' calls');
    check('What worked for the previous document of a kind is passed on', calls.some(c => c.hint));
    const live = updates.filter(u => u.extra && u.extra.books), last = (live[live.length - 1] || {}).extra || {};
    check('The live view gets the books progress (stage, documents done of total)', live.length > 10 && last.stage === 'books' && last.books.total === 17, JSON.stringify(last.books || {}).slice(0, 160));
  } finally { await b.close(); kids.forEach(k => k.kill()); }
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
