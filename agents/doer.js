'use strict';
// Super Bot doers: personas that actually do the work (Accountant, CFO) in a test environment.
// The AI drives the browser; the correct answer always comes from fixed rules here, never from the AI.
const browse = require('./browse');

const num = v => { if (typeof v === 'number') return v; if (v == null) return NaN;
  let s = String(v).replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0).replace(/\u066B/g, '.').replace(/\u066C/g, ',').replace(/[^\d.,()-]/g, '');
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s); s = s.replace(/[()-]/g, '');
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld && /^\d{1,2}$/.test(s.slice(lc + 1))) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56 or 12,5
  else s = s.replace(/,/g, '');
  const n = parseFloat(s); return neg ? -n : n; };
const r2 = n => Math.round(n * 100) / 100;
const close = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= (tol == null ? 0.01 : tol);
const yes = v => v === true || /^(true|yes|refused|rejected|blocked|denied)$/i.test(String(v || '').trim());
const money = n => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'not shown';

// Each oracle returns { pass, expected, actual, checks:[{name, expected, actual, pass}], problem }.
function oracle(task, result, memo) {
  const R = result || {}, d = task.data || {}, vat = task.vat != null ? task.vat : 0.15, checks = [];
  const chk = (name, expected, actual, pass) => checks.push({ name, expected, actual, pass });
  switch (task.oracle) {
    case 'invoice': {
      const sub = r2((d.lines || []).reduce((s, l) => s + (+l.qty || 0) * (+l.price || 0), 0)), v = r2(sub * vat), tot = r2(sub + v);
      const a = { subtotal: num(R.subtotal), vat: num(R.vat), total: num(R.total) };
      chk('Subtotal before VAT', money(sub), money(a.subtotal), close(a.subtotal, sub));
      chk('VAT at ' + Math.round(vat * 100) + '%', money(v), money(a.vat), close(a.vat, v, 0.011 * Math.max(1, (d.lines || []).length)));
      chk('Total', money(tot), money(a.total), close(a.total, tot, 0.011 * Math.max(1, (d.lines || []).length)));
      chk('Total equals subtotal plus VAT as shown', money(r2(a.subtotal + a.vat)), money(a.total), close(a.total, r2(a.subtotal + a.vat)));
      memo.invoiceTotal = tot; memo.shownTotal = a.total; memo.invoiceNumber = R.number;
      break;
    }
    case 'journal': {
      const dr = r2((d.lines || []).reduce((s, l) => s + (+l.debit || 0), 0)), cr = r2((d.lines || []).reduce((s, l) => s + (+l.credit || 0), 0));
      chk('Total debit', money(dr), money(num(R.debit)), close(num(R.debit), dr)); chk('Total credit', money(cr), money(num(R.credit)), close(num(R.credit), cr));
      chk('Debits equal credits', 'equal', money(num(R.debit)) + ' / ' + money(num(R.credit)), close(num(R.debit), num(R.credit)));
      break;
    }
    case 'balanced': chk('Total debit equals total credit', 'equal', money(num(R.debit)) + ' / ' + money(num(R.credit)), close(num(R.debit), num(R.credit))); break;
    case 'payment': {
      // Checked against the total the system itself showed, so a wrong invoice total (reported by the invoice task) is not counted twice.
      const shown = Number.isFinite(memo.shownTotal) ? memo.shownTotal : num(R.total), paid = +d.amount, due = r2(num(R.total) - paid);
      if (Number.isFinite(memo.shownTotal)) chk('Invoice total unchanged after payment', money(shown), money(num(R.total)), close(num(R.total), shown));
      chk('Amount paid', money(paid), money(num(R.paid)), close(num(R.paid), paid)); chk('Balance due', money(due), money(num(R.due)), close(num(R.due), due));
      break;
    }
    case 'pl-ties': chk('Net profit equals income minus expenses', money(r2(num(R.income) - num(R.expenses))), money(num(R.netProfit)), close(num(R.netProfit), r2(num(R.income) - num(R.expenses)), 1)); break;
    case 'must-refuse': chk('The system refused the action', 'refused', yes(R.refused) ? 'refused' + (R.message ? ': "' + String(R.message).slice(0, 120) + '"' : '') : 'accepted', yes(R.refused)); break;
    case 'must-succeed': chk('The action succeeded', 'succeeded', yes(R.refused) ? 'refused' : 'succeeded', !yes(R.refused)); break;
    default: break;
  }
  const failed = checks.filter(c => !c.pass);
  return { pass: !failed.length, checks, problem: failed.map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; ') };
}

// Run every task of the doer personas. env: { baseUrl, loginUrl, accounts: { role: {username, password} }, confirmed }.
async function runDoers(ctx) {
  const { browser, personas, env, ai, F, stop, log, progress } = ctx, results = [];
  if (!env || !env.confirmed || !env.baseUrl) {
    for (const p of personas) results.push({ persona: p.id, status: 'not run', why: 'No test environment was given, or it was not confirmed as a test environment.' });
    return results;
  }
  const origin = new URL(env.baseUrl).origin;
  for (const p of personas) {
    const acct = (env.accounts || {})[p.role] || (env.accounts || {})[p.id] || (env.accounts || {}).default;
    if (!acct) { results.push({ persona: p.id, status: 'not run', why: 'No test account was given for the ' + p.name + ' role.' }); continue; }
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true, locale: 'en-US' });
    // Writes are allowed only to the confirmed test environment; everything else is blocked.
    await context.route('**/*', route => { const req = route.request(); let o = ''; try { o = new URL(req.url()).origin; } catch {} if (req.method() !== 'GET' && req.method() !== 'HEAD' && o !== origin) return route.abort(); return route.continue(); });
    const page = await context.newPage(), memo = {}, pr = { persona: p.id, status: 'done', tasks: [] };
    try {
      const li = await browse.login(page, env.loginUrl || env.baseUrl, Object.assign({ label: p.name }, acct), log);
      if (!li.ok) { pr.status = 'failed'; pr.why = 'Could not sign in as ' + p.name + ': ' + li.why;
        F.add({ rule: 'task-login', scope: 'site', key: p.id, url: env.loginUrl || env.baseUrl, severity: 'high', title: 'Super Bot could not sign in as ' + p.name + ' in the test environment', detail: li.why, source: 'persona', evidence: { persona: p.id } });
        results.push(pr); continue; }
      const home = page.url();
      for (const t of p.tasks || []) {
        if (stop()) break;
        progress && progress(p.name + ': ' + t.name);
        await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        const run = await browse.perform(page, ai, t, { origin, stop, maxSteps: 28 });
        const tr = { id: t.id, name: t.name, status: run.status, note: run.note, steps: run.steps.map(s => ({ n: s.n, action: s.action, label: s.label, value: s.value, error: s.error || '', why: s.why })), result: run.result };
        const ev = { persona: p.id, task: t.id, steps: tr.steps, result: run.result, note: run.note };
        if (run.status === 'done') {
          const o = oracle(t, run.result, memo); tr.check = o;
          if (!o.pass) {
            const res = F.add({ rule: t.oracle === 'must-refuse' ? 'acct-control' : 'acct-wrong', scope: 'site', key: p.id + '|' + t.id, url: page.url(), severity: t.severity, source: 'persona',
              title: p.name + ': ' + t.name + ' failed. ' + o.problem.slice(0, 160), detail: o.problem + (run.note ? ' What Super Bot saw: ' + run.note : ''), evidence: Object.assign({ checks: o.checks }, ev) });
            if (res.isNew) res.group.shot = run.shots.last;
          }
        } else if (run.status === 'failed' && !run.aiError) {
          const res = F.add({ rule: 'task-blocked', scope: 'site', key: p.id + '|' + t.id, url: page.url(), severity: 'medium', source: 'persona', title: p.name + ' could not complete: ' + t.name, detail: run.note, evidence: ev });
          if (res.isNew) res.group.shot = run.shots.last;
        }
        pr.tasks.push(tr);
      }
    } catch (e) { pr.status = 'failed'; pr.why = e.message; }
    finally { await context.close().catch(() => {}); }
    results.push(pr);
  }
  return results;
}

module.exports = { runDoers, oracle, num };
