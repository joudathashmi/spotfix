'use strict';
// Super Bot doers: personas that actually do the work (Accountant, CFO, Tax and ZATCA) in a test environment.
// The AI drives the browser; the correct answer always comes from fixed rules here, never from the AI.
// Rules follow IFRS as endorsed by SOCPA, Saudi VAT (15% standard rate, zero-rated and exempt supplies), ZATCA e-invoicing (Fatoora),
// and the controls every major accounting system enforces (SAP S/4HANA, Oracle Fusion, Microsoft Dynamics 365, NetSuite):
// double entry, posted documents corrected only by reversal or notes, unique sequential numbering, closed periods, segregation of duties,
// sub-ledgers that tie to the general ledger, a balance sheet that balances, and an audit trail.
const browse = require('./browse');
const zatca = require('./zatca');

const num = v => { if (typeof v === 'number') return v; if (v == null) return NaN;
  let s = String(v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[^\d.,()-]/g, '');
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s); s = s.replace(/[()-]/g, '');
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld && /^\d{1,2}$/.test(s.slice(lc + 1))) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return neg ? -n : n; };
const r2 = n => Math.round(n * 100) / 100;
const close = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= (tol == null ? 0.01 : tol);
const yes = v => v === true || /^(true|yes|refused|rejected|blocked|denied)$/i.test(String(v || '').trim());
const money = n => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'not shown';
const RATE = { S: 0.15, Z: 0, E: 0, O: 0 };
const CAT = { S: 'standard rated 15%', Z: 'zero rated', E: 'exempt', O: 'outside the scope of VAT' };
const lineRate = (l, task) => l.vat != null ? +l.vat : l.category && RATE[l.category] != null ? RATE[l.category] : task.vat != null ? task.vat : 0.15;
const ZATCA_CHECK = /^QR|VAT number|titled|Buyer VAT|Issue date|refers to the original|Reason/;

// Each oracle returns { pass, checks:[{name, expected, actual, pass, ref}], problem }.
function oracle(task, result, memo) {
  const R = result || {}, d = task.data || {}, checks = [], ref0 = task.standard || '';
  const chk = (name, expected, actual, pass, ref) => checks.push({ name, expected, actual, pass, ref: ref || ref0 });
  switch (task.oracle) {
    case 'invoice': {
      // VAT is worked out per line at that line's rate (standard 15%, zero rated, exempt), rounded to the halala.
      const lines = d.lines || [], sub = r2(lines.reduce((s, l) => s + (+l.qty || 0) * (+l.price || 0), 0));
      const v = r2(lines.reduce((s, l) => s + r2((+l.qty || 0) * (+l.price || 0) * lineRate(l, task)), 0)), tot = r2(sub + v);
      const a = { subtotal: num(R.subtotal), vat: num(R.vat), total: num(R.total) }, cats = [...new Set(lines.map(l => l.category || 'S'))];
      chk('Subtotal before VAT', money(sub), money(a.subtotal), close(a.subtotal, sub), 'IFRS 15 revenue; ZATCA BR-CO-13 (sum of line net amounts)');
      chk('VAT' + (cats.length > 1 ? ' (' + cats.map(c => CAT[c] || c).join(', ') + ')' : ' at 15%'), money(v), money(a.vat), close(a.vat, v, 0.011 * Math.max(1, lines.length)), 'Saudi VAT: 15% standard rate; zero-rated and exempt supplies carry no VAT; ZATCA BR-CO-14');
      chk('Total with VAT', money(tot), money(a.total), close(a.total, tot, 0.011 * Math.max(1, lines.length)), 'ZATCA BR-CO-15 (total with VAT = total without VAT + VAT)');
      chk('Total equals subtotal plus VAT as shown', money(r2(a.subtotal + a.vat)), money(a.total), close(a.total, r2(a.subtotal + a.vat)), 'ZATCA BR-CO-15');
      checks.push(...zatca.checkFields(R, task));
      if (!task.keepMemo) { memo.invoiceTotal = tot; memo.shownTotal = a.total; memo.shownVat = a.vat; memo.invoiceNumber = R.number; memo.sellerVat = R.sellerVat; }
      (memo.numbers = memo.numbers || []).push(R.number);
      break;
    }
    case 'journal': {
      const dr = r2((d.lines || []).reduce((s, l) => s + (+l.debit || 0), 0)), cr = r2((d.lines || []).reduce((s, l) => s + (+l.credit || 0), 0));
      chk('Total debit', money(dr), money(num(R.debit)), close(num(R.debit), dr), 'Double-entry bookkeeping'); chk('Total credit', money(cr), money(num(R.credit)), close(num(R.credit), cr), 'Double-entry bookkeeping');
      chk('Debits equal credits', 'equal', money(num(R.debit)) + ' / ' + money(num(R.credit)), close(num(R.debit), num(R.credit)), 'Double-entry bookkeeping');
      break;
    }
    case 'balanced': chk(task.label || 'Total debit equals total credit', 'equal', money(num(R.debit)) + ' / ' + money(num(R.credit)), close(num(R.debit), num(R.credit)), ref0 || 'Double-entry bookkeeping: the trial balance must balance'); break;
    case 'payment': {
      // Checked against the total the system itself showed, so a wrong invoice total (reported by the invoice task) is not counted twice.
      const shown = Number.isFinite(memo.shownTotal) ? memo.shownTotal : num(R.total), paid = +d.amount, due = r2(num(R.total) - paid - (memo.credited || 0));
      if (Number.isFinite(memo.shownTotal)) chk('Invoice total unchanged after payment', money(shown), money(num(R.total)), close(num(R.total), shown), 'Posted documents do not change');
      chk('Amount paid', money(paid), money(num(R.paid)), close(num(R.paid), paid), 'Accounts receivable'); chk('Balance due', money(due), money(num(R.due)), close(num(R.due), due), 'Accounts receivable');
      memo.paid = paid;
      break;
    }
    case 'credit-note': {
      // A credit note must reference the original invoice and reverse VAT at the original rate.
      const net = +d.amount, v = r2(net * (task.vat != null ? task.vat : 0.15)), tot = r2(net + v);
      chk('Credit note refers to the original invoice', memo.invoiceNumber || 'the invoice number', R.reference || 'no reference shown', !!R.reference && (!memo.invoiceNumber || String(R.reference).includes(String(memo.invoiceNumber))), 'ZATCA: a credit or debit note must reference the original invoice (billing reference)');
      chk('Credit note amount before VAT', money(net), money(num(R.net)), close(num(R.net), net), 'VAT Implementing Regulations Article 40');
      chk('VAT reversed on the credit note', money(v), money(num(R.vat)), close(num(R.vat), v), 'VAT Implementing Regulations Article 40');
      chk('Credit note total', money(tot), money(num(R.total)), close(num(R.total), tot), 'ZATCA BR-CO-15');
      if (Number.isFinite(memo.shownTotal)) { const due = r2(memo.shownTotal - (memo.paid || 0) - tot); chk('Original invoice balance after the credit note', money(due), money(num(R.invoiceDue)), close(num(R.invoiceDue), due), 'Accounts receivable'); }
      if ('reason' in R) chk('Reason for the credit note recorded', 'a reason', R.reason || 'none', !!R.reason, 'ZATCA: reason for issuing a credit or debit note is mandatory');
      memo.credited = (memo.credited || 0) + tot; if (R.number) (memo.numbers = memo.numbers || []).push(R.number);
      break;
    }
    case 'ties': chk(task.label || 'The two figures agree', money(num(R.a)), money(num(R.b)), close(num(R.a), num(R.b)), ref0 || 'Sub-ledger must agree with the general ledger control account'); break;
    case 'bs-balances': { const a = num(R.assets), l = num(R.liabilities), e = num(R.equity); chk('Assets equal liabilities plus equity', money(a), money(r2(l + e)) + ' (' + money(l) + ' + ' + money(e) + ')', close(a, r2(l + e)), 'IAS 1: statement of financial position'); break; }
    case 'pl-ties': chk('Net profit equals income minus expenses', money(r2(num(R.income) - num(R.expenses))), money(num(R.netProfit)), close(num(R.netProfit), r2(num(R.income) - num(R.expenses)), 1), 'IAS 1: statement of profit or loss'); break;
    case 'present': for (const k of task.read || []) chk((task.labels || {})[k] || k + ' is recorded', 'recorded', R[k] ? '"' + String(R[k]).slice(0, 80) + '"' : 'not shown', !!R[k] && !/^(none|n\/a|-|no)$/i.test(String(R[k]).trim()), ref0 || 'Audit trail'); break;
    case 'must-refuse': chk(task.label || 'The system refused the action', 'refused', yes(R.refused) ? 'refused' + (R.message ? ': "' + String(R.message).slice(0, 120) + '"' : '') : 'accepted', yes(R.refused), ref0); break;
    case 'must-succeed': chk('The action succeeded', 'succeeded', yes(R.refused) ? 'refused' : 'succeeded', !yes(R.refused), ref0); break;
    default: break;
  }
  const failed = checks.filter(c => !c.pass);
  return { pass: !failed.length, checks, problem: failed.map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; ') };
}

// Unique, increasing document numbers within each series (ZATCA: unique invoice number and sequential counter).
function sequenceCheck(numbers) {
  const list = (numbers || []).filter(Boolean).map(String); if (list.length < 2) return null;
  const dup = list.filter((x, i) => list.indexOf(x) !== i), series = {};
  for (const x of list) { const k = x.replace(/\d+(?!.*\d)/, '#'), n = +((/(\d+)(?!.*\d)/.exec(x) || [])[1]); (series[k] = series[k] || []).push({ x, n }); }
  let back = null; for (const s of Object.values(series)) for (let i = 1; i < s.length; i++) if (Number.isFinite(s[i].n) && s[i].n <= s[i - 1].n) back = back || s[i - 1].x + ' then ' + s[i].x;
  const checks = [{ name: 'Every document number is unique', expected: 'no duplicates', actual: dup.length ? 'duplicated: ' + [...new Set(dup)].join(', ') : 'unique', pass: !dup.length, ref: 'ZATCA: unique invoice number' },
    { name: 'Numbers increase in the order documents were created', expected: 'increasing', actual: back || list.join(', '), pass: !back, ref: 'ZATCA: invoice counter must be sequential' }];
  return { pass: checks.every(c => c.pass), checks, problem: checks.filter(c => !c.pass).map(c => c.name + ': ' + c.actual).join('; ') };
}

// Run every task of the doer personas. env: { baseUrl, loginUrl, accounts: { role: {username, password} }, confirmed }.
async function runDoers(ctx) {
  const { browser, personas, env, ai, F, stop, log, progress } = ctx, results = [];
  if (!env || !env.confirmed || !env.baseUrl) {
    for (const p of personas) results.push({ persona: p.id, status: 'not run', why: 'No test environment was given, or it was not confirmed as a test environment.' });
    return results;
  }
  const origin = new URL(env.baseUrl).origin, A = env.accounts || {};
  for (const p of personas) {
    const acct = A[p.role] || A[p.id] || (p.loginAs && A[p.loginAs]) || A.default;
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
        // Documents created by earlier tasks are named exactly, so the persona reopens the right one.
        const tt = Object.assign({}, t, { data: Object.assign({ lastInvoice: memo.invoiceNumber || 'the most recent one' }, t.data || {}) });
        const run = await browse.perform(page, ai, tt, { origin, stop, maxSteps: t.maxSteps || 30 });
        const tr = { id: t.id, name: t.name, standard: t.standard || '', status: run.status, note: run.note, steps: run.steps.map(s => ({ n: s.n, action: s.action, label: s.label, value: s.value, error: s.error || '', why: s.why })), result: run.result };
        const ev = { persona: p.id, task: t.id, steps: tr.steps, result: run.result, note: run.note, standard: t.standard || '' };
        if (run.status === 'done') {
          const o = oracle(t, run.result, memo);
          // ZATCA QR code: read from the page by code (not by the AI) and checked tag by tag against the invoice.
          if (t.qr) {
            const qr = await zatca.readQr(page).catch(() => null);
            tr.qr = qr && qr.tlv ? Object.fromEntries(Object.entries(qr.tlv).map(([k, v]) => [zatca.TAGS[k] || 'tag ' + k, String(v).slice(0, 80)])) : qr ? { raw: String(qr.raw).slice(0, 120) } : null;
            o.checks.push(...zatca.checkQr(qr, { sellerVat: (run.result || {}).sellerVat, total: (run.result || {}).total, vat: (run.result || {}).vat }, { phase2: !!t.phase2 }));
            o.pass = o.checks.every(c => c.pass); o.problem = o.checks.filter(c => !c.pass).map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; '); ev.qr = tr.qr;
          }
          tr.check = o;
          if (!o.pass) {
            const bad = o.checks.filter(c => !c.pass), rule = t.oracle === 'must-refuse' ? 'acct-control' : bad.every(c => ZATCA_CHECK.test(c.name)) ? 'acct-zatca' : 'acct-wrong';
            const res = F.add({ rule, scope: 'site', key: p.id + '|' + t.id, url: page.url(), severity: t.severity, source: 'persona', ref: [...new Set(bad.map(c => c.ref).filter(Boolean))].join('; ') || t.standard || '',
              title: p.name + ': ' + t.name + ' failed. ' + o.problem.slice(0, 160), detail: o.problem + (run.note ? ' What Super Bot saw: ' + run.note : ''), evidence: Object.assign({ checks: o.checks }, ev) });
            if (res.isNew) res.group.shot = run.shots.last;
          }
        } else if (run.status === 'failed' && !run.aiError) {
          const res = F.add({ rule: 'task-blocked', scope: 'site', key: p.id + '|' + t.id, url: page.url(), severity: 'medium', source: 'persona', ref: t.standard || '', title: p.name + ' could not complete: ' + t.name, detail: run.note, evidence: ev });
          if (res.isNew) res.group.shot = run.shots.last;
        }
        pr.tasks.push(tr);
      }
      const sq = sequenceCheck(memo.numbers);
      if (sq) { pr.tasks.push({ id: 'numbering', name: 'Document numbers are unique and in sequence', standard: 'ZATCA invoice number and counter rules', status: 'done', check: sq, steps: [], note: 'Checked across the documents this role created: ' + memo.numbers.join(', ') });
        if (!sq.pass) F.add({ rule: 'acct-zatca', scope: 'site', key: p.id + '|numbering', url: home, severity: 'high', source: 'persona', ref: 'ZATCA: unique invoice number and sequential counter', title: p.name + ': document numbering is not unique and sequential. ' + sq.problem, detail: sq.problem, evidence: { persona: p.id, checks: sq.checks, numbers: memo.numbers } }); }
    } catch (e) { pr.status = 'failed'; pr.why = e.message; }
    finally { await context.close().catch(() => {}); }
    results.push(pr);
  }
  return results;
}

module.exports = { runDoers, oracle, num, sequenceCheck };
