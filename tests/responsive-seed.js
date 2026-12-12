'use strict';
// For tests/responsive.js: seeds a local Spotfix (port 3312, database sfresp; MONTH_DUMP=/tmp/month.json node tests/month-roles.js first) with what a person sees after the recent work: a finished Super Bot
// run on an ERP with the prepared month and the finance team's results, a run in progress (live view), skills of your own.
const { Client } = require('pg');
const fs = require('fs');
const M = JSON.parse(fs.readFileSync('/tmp/month.json', 'utf8'));
const names = { accountant: 'Accountant', cfo: 'CFO', tax: 'Tax And ZATCA Specialist', ceo: 'CEO', auditor: 'Internal Auditor' };
(async () => {
  const c = new Client({ connectionString: 'postgres://review:review@localhost:5432/sfresp' }); await c.connect();
  const site = (await c.query('SELECT id FROM sites ORDER BY id LIMIT 1')).rows[0];
  const admin = (await c.query("SELECT id FROM users WHERE username = 'admin'")).rows[0];
  await c.query('DELETE FROM agent_runs');
  const cfg = { maxPages: 10, viewports: ['desktop', 'mobile'], langs: ['en', 'ar'], lenses: ['nav', 'visual', 'content', 'links', 'seo', 'a11y', 'perf', 'business'], ai: true,
    superbot: { enabled: true, keyId: 1, personas: Object.keys(names), spendCap: 12, pages: 10, books: { on: true, volume: 'light', seed: 3 }, testEnv: { baseUrl: 'https://demo.workdo.io/erpgo-saas', confirmed: true, roles: ['accountant', 'cfo', 'ceo'] } } };
  const personas = Object.fromEntries(M.roles.map(r => [r.persona, Object.assign({ id: r.persona, name: names[r.persona], kind: 'doer' }, r)]));
  const summary = { pagesTested: ['/', '/account-dashboard', '/invoice', '/bill', '/account/reports'], scores: { business: 58, visual: 82, a11y: 74, content: 90, links: 96, perf: 71, nav: 88, seo: 80 }, counts: { critical: 2, high: 6, medium: 4, low: 2 }, durationMs: 2280e3,
    superbot: { personaList: M.roles.map(r => ({ id: r.persona, name: names[r.persona], kind: 'doer' })), personas, books: M.books, spend: { spentUsd: 6.42, capUsd: 12, calls: 412 }, notes: [], skipped: [], validation: [],
      want: { security: false, validate: false, content: false, judge: true, personas: true, doers: true } } };
  const r1 = (await c.query("INSERT INTO agent_runs (created_by, site_id, start_url, config, status, progress, summary, started_at, finished_at) VALUES ($1,$2,$3,$4,'done','{}',$5, now() - interval '40 minutes', now() - interval '2 minutes') RETURNING id",
    [admin.id, site.id, 'https://demo.workdo.io/erpgo-saas/login', JSON.stringify(cfg), JSON.stringify(summary)])).rows[0].id;
  // Findings as the finance team reported them, and a few from the website checks.
  const F = [];
  for (const k of (M.books.tie || {}).checks.filter(k => k.pass === false)) F.push({ rule: 'acct-wrong', lens: 'business', severity: 'high', title: k.byName + ': ' + k.what + ' did not move by what was posted (moved ' + k.moved + ', expected ' + k.expected + ')', detail: 'Before: ' + k.before + '. After: ' + k.after + '.', ref: k.ref, evidence: { persona: k.by, books: true, tie: k, skills: [k.skill].filter(Boolean) } });
  F.push({ rule: 'acct-control', lens: 'business', severity: 'critical', title: 'Internal Auditor: Try to change an invoice that has been paid (must be refused) failed. The system refused to change issued invoice INV-0001: expected refused, the system shows accepted', detail: 'The quantity of the first line was changed and saved.', ref: 'ZATCA: issued invoices cannot be changed; corrections only by credit or debit note', evidence: { persona: 'auditor', books: true } });
  F.push({ rule: 'acct-zatca', lens: 'business', severity: 'critical', title: 'Accountant: Sales invoice 3 has wrong figures. VAT should be 250.84, the system shows 1,175.18; Total with VAT should be 8,085.34, the system shows 9,009.68', detail: 'Zero-rated line charged 15%.', ref: 'Saudi VAT: 15% standard rate', evidence: { persona: 'accountant', books: true } });
  F.push({ rule: 'overflow', lens: 'visual', severity: 'medium', title: 'Text overflows its box on a phone', detail: 'The invoice table is wider than the screen.', path: '/invoice', viewport: 'mobile', lang: 'ar', evidence: {} });
  F.push({ rule: 'img-alt', lens: 'a11y', severity: 'low', title: 'Images without a text alternative', detail: '3 images.', path: '/account-dashboard', viewport: 'desktop', lang: 'en', evidence: {} });
  F.push({ rule: 'contrast', lens: 'a11y', severity: 'medium', title: 'Text with too little contrast', detail: 'Grey on white.', path: '/', viewport: 'desktop', lang: 'en', evidence: {} });
  let n = 0; for (const f of F) { n++;
    await c.query('INSERT INTO agent_findings (run_id, fp, rule, lens, severity, title, detail, ref, url, path, viewport, lang, pages, evidence, source, stage) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',
      [r1, 'fp' + n, f.rule, f.lens, f.severity, f.title, f.detail || '', f.ref || '', 'https://demo.workdo.io/erpgo-saas' + (f.path || '/'), f.path || '/', f.viewport || '', f.lang || '', JSON.stringify([f.path || '/']), JSON.stringify(f.evidence || {}), f.evidence && f.evidence.persona ? 'persona' : 'rules', 'audit']); }
  // A run in progress, preparing the books.
  const prog = { phase: 'Super Bot: Preparing the books', current: 'Accountant: Preparing the books: Purchase bill 2 of 4', stage: 'books', plan: ['capabilities', 'pages', 'judge', 'personas', 'books', 'doers', 'verify'],
    team: M.roles.map(r => ({ id: r.persona, name: names[r.persona], review: r.persona === 'auditor', tasks: (r.tasks || []).length, skills: [] })),
    roles: M.roles.map((r, i) => ({ id: r.persona, name: names[r.persona], total: 5, done: i ? 0 : 1, passed: i ? 0 : 1, failed: 0, na: 0, status: i ? 'waiting' : 'working', now: i ? '' : 'Preparing the books: Purchase bill 2 of 4', skills: ['Double-Entry Bookkeeping', 'Saudi VAT'] })),
    books: { done: 15, failed: 1, total: 24, phase: 'Preparing the books: Purchase bill 2 of 4', byType: { sale: { done: 8, total: 8, failed: 0 }, receipt: { done: 4, total: 4, failed: 0 }, credit: { done: 1, total: 2, failed: 1 }, bill: { done: 2, total: 4, failed: 0 }, payout: { done: 0, total: 2, failed: 0 }, expense: { done: 0, total: 2, failed: 0 }, income: { done: 0, total: 1, failed: 0 } } },
    steps: [{ role: 'Accountant', roleId: 'accountant', task: 'Books: Purchase bill 2', n: 4, text: 'Chose "Spotfix Test Supplier" in "Vendor"', at: Date.now() - 4000, skills: ['Saudi VAT'] }, { role: 'Accountant', roleId: 'accountant', task: 'Books: Purchase bill 2', n: 5, text: 'Typed "1,450.25" in "Price"', at: Date.now() - 2000, skills: ['Saudi VAT'] }] };
  const r2 = (await c.query("INSERT INTO agent_runs (created_by, site_id, start_url, config, status, progress, started_at, heartbeat, worker) VALUES ($1,$2,$3,$4,'running',$5, now() - interval '14 minutes', now(), 'spotfix_runner_1') RETURNING id",
    [admin.id, site.id, 'https://demo.workdo.io/erpgo-saas/login', JSON.stringify(cfg), JSON.stringify(prog)])).rows[0].id;
  console.log('seeded runs', r1, r2, 'findings', F.length);
  await c.end();
})().catch(e => { console.error(e); process.exit(1); });
