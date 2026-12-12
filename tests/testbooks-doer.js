'use strict';
// Regression test on classic pages: TestBooks (testbench/testbooks.js) signs in with a form post and a redirect, and every screen is a
// full page load. Super Bot must still sign in, follow a menu link, read the trial balance and judge it with the rules.
// Run: node tests/testbooks-doer.js   (needs Playwright with Chromium, and qrcode for TestBooks)
const { spawn } = require('child_process');
const path = require('path');
const pw = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const ROOT = path.join(__dirname, '..');
const { runDoers } = require(path.join(ROOT, 'agents/doer'));
const llm = require(path.join(ROOT, 'agents/llm'));
const TB = 'http://localhost:4700', PWD = 'testbooks-test-password';
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + String(detail).slice(0, 220) + ']' : '')); };

(async () => {
  const kids = [spawn('node', [path.join(ROOT, 'testbench/testbooks.js')], { env: Object.assign({}, process.env, { PORT: '4700', TESTBOOKS_PASSWORD: PWD }) }), spawn('node', [path.join(__dirname, 'scriptai.js')], { env: Object.assign({}, process.env, { PORT: '4791' }) })];
  await new Promise(r => setTimeout(r, 900));
  const b = await pw.chromium.launch();
  try {
    const persona = { id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant', tasks: [
      { id: 'trial-balance', name: 'Trial balance balances', standard: 'Double-entry bookkeeping', goal: 'Open the trial balance report for the current period and read the total of the debit column and the total of the credit column.', read: ['debit', 'credit'], oracle: 'balanced', severity: 'critical', maxSteps: 15 }] };
    const found = []; const F = { add: f => { found.push(f); return { isNew: true, group: {} }; } };
    const ai = { provider: 'compatible', base: 'http://localhost:4791/v1', model: 'scripted', key: '', meter: new llm.Meter(5) };
    const res = await runDoers({ browser: b, personas: [persona], env: { baseUrl: TB, loginUrl: TB + '/login', accounts: { accountant: { username: 'accountant@testbooks', password: PWD } }, confirmed: true }, ai, F, stop: () => false, log: m => console.log('  log: ' + m) });
    const pr = res[0] || {}, t = (pr.tasks || [])[0] || {};
    check('Signed in with a classic form post and redirect', pr.status === 'done' && !pr.why, pr.why);
    check('No ERPGo profile picked for a different system', !pr.profile, pr.profile);
    check('Trial balance read through a classic page load', t.status === 'done', t.note);
    check('Balanced trial balance passes the rule check', t.check && t.check.pass, t.check && t.check.problem);
    console.log('  steps: ' + (t.steps || []).map(s => s.action + (s.label ? ' "' + s.label + '"' : '')).join(' > '));
  } finally { await b.close(); kids.forEach(k => k.kill()); }
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
