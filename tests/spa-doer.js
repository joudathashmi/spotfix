'use strict';
// End-to-end test of Super Bot's hands on a single-page app (tests/spabooks.js), driven by the scripted AI (tests/scriptai.js).
// Part 1 compares the previous browser code (git HEAD, or OLD_BROWSE) with the new one on the hard parts: a slow sign-in without a page
// load, icon-only buttons, and totals at the bottom of a long report. Part 2 runs real doer tasks through runDoers: create and post an
// invoice through dropdowns that open in a separate layer, then read the trial balance, where a planted bug must be caught.
// Run: node tests/spa-doer.js   (needs Playwright with Chromium)
const { spawn, execSync } = require('child_process');
const path = require('path'), fs = require('fs');
const pw = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const ROOT = path.join(__dirname, '..');
const browse = require(path.join(ROOT, 'agents/browse'));
const { runDoers } = require(path.join(ROOT, 'agents/doer'));
const llm = require(path.join(ROOT, 'agents/llm'));
const SPA = 'http://localhost:4780', PWD = 'spa-test-password';
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + String(detail).slice(0, 220) + ']' : '')); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const kids = [spawn('node', [path.join(__dirname, 'spabooks.js')], { env: Object.assign({}, process.env, { PORT: '4780', SPA_PASSWORD: PWD }) }), spawn('node', [path.join(__dirname, 'scriptai.js')], { env: Object.assign({}, process.env, { PORT: '4790' }) })];
  await wait(900);
  // The previous browser code, for the before-and-after comparison.
  let old = null;
  try {
    const dir = fs.mkdtempSync('/tmp/oldbrowse-'); fs.copyFileSync(path.join(ROOT, 'agents/llm.js'), path.join(dir, 'llm.js'));
    fs.writeFileSync(path.join(dir, 'browse.js'), process.env.OLD_BROWSE ? fs.readFileSync(process.env.OLD_BROWSE, 'utf8') : execSync('git -C ' + ROOT + ' show HEAD:agents/browse.js', { encoding: 'utf8' }));
    old = require(path.join(dir, 'browse.js'));
  } catch (e) { console.log('(no previous version to compare: ' + e.message.split('\n')[0] + ')'); }
  const b = await pw.chromium.launch();
  try {
    console.log('=== Part 1: previous code against new code ===');
    const acct = { username: 'accountant@spa.test', password: PWD, label: 'Accountant' };
    if (old) { const c = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await c.newPage(); const t0 = Date.now(); const r = await old.login(p, SPA + '/login', acct).catch(e => ({ ok: false, why: e.message.split('\n')[0] }));
      console.log('  previous code, sign-in: ' + (r.ok ? 'signed in' : 'FAILED: ' + r.why) + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)'); await c.close(); }
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage();
    const t0 = Date.now(); const li = await browse.login(page, SPA + '/login', acct);
    check('New code signs in through the loading screen and the 1.8-second sign-in', li.ok, (li.ok ? 'signed in' : li.why) + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
    await page.goto(SPA + '/sales-invoices'); await browse.settle(page, 15000);
    const sNew = await browse.snapshot(page);
    const plus = sNew.items.find(i => i.label === 'plus icon');
    check('Icon-only "create" button is named for the model', !!plus, plus ? '[' + plus.id + '] ' + plus.kind + ': ' + plus.label : sNew.items.slice(0, 5).map(i => i.label).join(' | '));
    check('Page controls come before the 100-link menu', sNew.items[0].area === 'page' && sNew.items.filter(i => i.area === 'menu').length <= 60, 'first: ' + sNew.items[0].label + ', menu items shown: ' + sNew.items.filter(i => i.area === 'menu').length);
    if (old) { const sOld = await old.snapshot(page); const unl = sOld.items.filter(i => !i.label).length; console.log('  previous code on the same screen: ' + unl + ' control(s) with no label; first control: "' + (sOld.items[0] || {}).label + '"'); }
    await page.goto(SPA + '/double-entry/trial-balance'); await browse.settle(page, 15000);
    const tbNew = await browse.snapshot(page), totalsSeen = s => /Total[\s|]*\$?[\d,]+\.\d{2}[\s|]*\$?[\d,]+\.\d{2}/.test(s);
    check('Long report: the model sees the totals at the bottom', totalsSeen((tbNew.tables || []).join('\n') + '\n' + tbNew.text), 'text ' + tbNew.textLength + ' chars, tables: ' + (tbNew.tables || []).length);
    if (old) { const tbOld = await old.snapshot(page); console.log('  previous code on the trial balance: page text cut at ' + tbOld.text.length + ' characters; totals visible to the model: ' + (totalsSeen(tbOld.text) ? 'yes' : 'NO')); }
    const more = await browse.snapshot(page, 6000);
    check('"more" reads the next part of a long page', more.offset === 6000 && more.text.length > 0, 'offset ' + more.offset + ', ' + more.text.length + ' chars');
    await ctx.close();

    console.log('=== Part 2: doer tasks through runDoers with the scripted AI ===');
    // Skills: a library skill and the role's own skill for the invoice task; the trial balance task uses none of them.
    const persona = { id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant', skills: ['double-entry', { id: 'own-spa-vat', name: 'Spa Books VAT', summary: 'VAT on every line at 15%.', checks: ['Line VAT is 15% of the line amount.'], tasks: ['spa-invoice'], own: true }], tasks: [
      { id: 'spa-invoice', name: 'Create and post a sales invoice', standard: 'Saudi VAT 15%', goal: 'Create a new sales invoice for customer "{customer}" with these lines: {lines}. Save it, post it, then read its number, the subtotal, the tax and the total.', data: { customer: 'ABC Corporation', lines: [{ item: 'Spotfix Standard Service', qty: 1, price: 3000 }, { item: 'Spotfix Standard Service', qty: 1, price: 2350.5 }] }, read: ['number', 'subtotal', 'vat', 'total'], oracle: 'invoice', severity: 'critical', maxSteps: 30 },
      { id: 'spa-tb', name: 'Trial balance balances', standard: 'Double-entry bookkeeping', goal: 'Open the trial balance report and read the total of the debit column and the total of the credit column.', read: ['debit', 'credit'], oracle: 'balanced', severity: 'critical', maxSteps: 15 },
    ] };
    const found = []; const F = { add: f => { found.push(f); return { isNew: true, group: {} }; } };
    const ai = { provider: 'compatible', base: 'http://localhost:4790/v1', model: 'scripted', key: '', meter: new llm.Meter(5) };
    const t1 = Date.now();
    const frames = [], updates = [];
    const res = await runDoers({ browser: b, personas: [persona], env: { baseUrl: SPA, loginUrl: SPA + '/login', accounts: { accountant: { username: acct.username, password: PWD } }, confirmed: true }, ai, F, stop: () => false, log: m => console.log('  log: ' + m),
      progress: (m, extra) => updates.push({ m, extra: JSON.parse(JSON.stringify(extra || {})) }), frame: (buf, meta) => frames.push({ bytes: buf.length, meta }) });
    const pr = res[0] || {}, tasks = pr.tasks || [];
    console.log('  finished in ' + ((Date.now() - t1) / 1000).toFixed(0) + ' s, ' + ai.meter.calls + ' AI calls');
    const inv = tasks.find(t => t.id === 'spa-invoice') || {}, tb = tasks.find(t => t.id === 'spa-tb') || {};
    for (const t of tasks) console.log('  task ' + t.name + ': ' + t.status + (t.check ? (t.check.pass ? ' / checks passed' : ' / checks FAILED: ' + t.check.problem) : '') + ' (' + (t.steps || []).length + ' steps)' + (t.status !== 'done' ? ' note: ' + t.note : ''));
    check('Invoice created through the dropdowns, posted, and read back', inv.status === 'done', inv.note);
    check('Invoice figures agree with the rules (5,350.50 + 802.58 VAT = 6,153.08)', inv.check && inv.check.pass, inv.check && inv.check.problem);
    check('Trial balance read to the bottom', tb.status === 'done', tb.note);
    check('Planted bug caught: debits and credits differ by 10.00', tb.check && !tb.check.pass && found.some(f => f.rule === 'acct-wrong'), tb.check && tb.check.problem);
    const withStep = updates.filter(u => u.extra && u.extra.step), lastRoles = (updates[updates.length - 1] || {}).extra || {};
    check('Live screen frames sent for each step', frames.length >= 8 && frames.every(f => f.bytes > 1000 && f.meta.slot === 0 && /Accountant · /.test(f.meta.action)), frames.length + ' frames, e.g. "' + ((frames[frames.length - 1] || {}).meta || {}).action + '"');
    check('Live step progress in plain words', withStep.length >= 8 && withStep.some(u => /^Chose "ABC Corporation" in /.test(u.extra.step.text)), withStep.length + ' updates, e.g. "' + ((withStep.find(u => /^Chose/.test(u.extra.step.text)) || {}).extra || { step: {} }).step.text + '"');
    const card = (lastRoles.roles || [])[0] || {};
    check('Role card counts tasks done, passed and failed', card.done === 2 && card.passed === 1 && card.failed === 1 && card.status === 'done', JSON.stringify(card));
    // The invoice task's instructions carried the role's skill for it; the trial balance task's carried none; the live card names the role's skills.
    const calls = await fetch('http://localhost:4790/calls').then(r => r.json()).catch(() => []);
    const invCalls = calls.filter(c => /sales invoice/i.test(c.task || '')), tbCalls = calls.filter(c => /trial balance/i.test(c.task || ''));
    check('Skills go with the task that uses them', invCalls.length && invCalls.every(c => (c.skills || []).join() === 'Spa Books VAT') && tbCalls.length && tbCalls.every(c => !(c.skills || []).length) && JSON.stringify(card.skills) === JSON.stringify(['Double-Entry Bookkeeping', 'Spa Books VAT']) && (inv.skills || []).join() === 'Spa Books VAT',
      'invoice: ' + JSON.stringify((invCalls[0] || {}).skills) + ', trial balance: ' + JSON.stringify((tbCalls[0] || {}).skills) + ', card: ' + JSON.stringify(card.skills));
    if (process.env.MESSY) check('Messy AI answers were read (arrays, wrapped, prose, fenced) and unreadable ones asked again', inv.status === 'done' && tb.status === 'done', 'invoice ' + inv.status + ', trial balance ' + tb.status);
    console.log('  steps of the invoice task: ' + (inv.steps || []).map(s => s.action + (s.label ? ' "' + s.label + '"' : '') + (s.value ? '=' + s.value : '') + (s.error ? ' (error: ' + s.error + ')' : '')).join(' > '));
  } finally { await b.close(); kids.forEach(k => k.kill()); }
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
