'use strict';
// Super Bot doers: personas that actually do the work (Accountant, CFO, Tax and ZATCA) in a test environment.
// The AI drives the browser; the correct answer always comes from fixed rules here, never from the AI.
// Rules follow IFRS as endorsed by SOCPA, Saudi VAT (15% standard rate, zero-rated and exempt supplies), ZATCA e-invoicing (Fatoora),
// and the controls every major accounting system enforces (SAP S/4HANA, Oracle Fusion, Microsoft Dynamics 365, NetSuite):
// double entry, posted documents corrected only by reversal or notes, unique sequential numbering, closed periods, segregation of duties,
// sub-ledgers that tie to the general ledger, a balance sheet that balances, and an audit trail.
const browse = require('./browse');
const SK = require('./skills');
const zatca = require('./zatca');
const llm = require('./llm');
const profiles = require('./profiles');
const books = require('./books');
const MONTH = require('./month');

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
    case 'ties-many': for (const [a, b, label] of task.pairs || []) chk(label || a + ' equals ' + b, money(num(R[b])), money(num(R[a])), close(num(R[a]), num(R[b]), task.tolerance != null ? task.tolerance : 0.01), ref0); break;
    case 'growth': {
      // Growth = (this period - last period) / last period, shown as a percentage; checked to one decimal place.
      const c = num(R.current), pv = num(R.previous), g = Number.isFinite(c) && Number.isFinite(pv) && pv !== 0 ? Math.round((c - pv) / Math.abs(pv) * 1000) / 10 : NaN, shown = num(R.growth);
      chk(task.label || 'Growth percentage is calculated correctly', (Number.isFinite(g) ? g.toFixed(1) : 'not computable') + '%', (Number.isFinite(shown) ? shown.toFixed(1) : 'not shown') + '%', Number.isFinite(g) && close(shown, g, 0.15), ref0 || 'Growth = (this period - last period) / last period');
      break;
    }
    case 'business-health': {
      // Business judgement from the numbers the system shows. These are risks to discuss, not system defects (see biz-risk findings).
      const m = metrics(R, task.thresholds || {}); memo.metrics = m;
      for (const k of m.list) chk(k.name, k.rule, k.value, true, k.ref); // the reading itself passes; the risks are reported separately
      break;
    }
    case 'bs-balances': { const a = num(R.assets), l = num(R.liabilities), e = num(R.equity); chk('Assets equal liabilities plus equity', money(a), money(r2(l + e)) + ' (' + money(l) + ' + ' + money(e) + ')', close(a, r2(l + e)), 'IAS 1: statement of financial position'); break; }
    case 'pl-ties': chk('Net profit equals income minus expenses', money(r2(num(R.income) - num(R.expenses))), money(num(R.netProfit)), close(num(R.netProfit), r2(num(R.income) - num(R.expenses)), 1), 'IAS 1: statement of profit or loss'); break;
    case 'present': for (const k of task.read || []) chk((task.labels || {})[k] || k + ' is recorded', 'recorded', R[k] ? '"' + String(R[k]).slice(0, 80) + '"' : 'not shown', !!R[k] && !/^(none|n\/a|-|no)$/i.test(String(R[k]).trim()), ref0 || 'Audit trail'); break;
    case 'must-refuse': chk(task.label || 'The system refused the action', 'refused', yes(R.refused) ? 'refused' + (R.message ? ': "' + String(R.message).slice(0, 120) + '"' : '') : 'accepted', yes(R.refused), ref0); break;
    case 'must-succeed': chk('The action succeeded', 'succeeded', yes(R.refused) ? 'refused' : 'succeeded', !yes(R.refused), ref0); break;
    // The prepared month (agents/month.js): vouching a document, finding documents in their list.
    default: if (MONTH.oracles[task.oracle]) MONTH.oracles[task.oracle](task, R, chk); break;
  }
  const failed = checks.filter(c => !c.pass);
  return { pass: !failed.length, checks, problem: failed.map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; ') };
}

// CEO business metrics from what the system shows. Thresholds are common management rules of thumb and can be changed per role.
function metrics(R, th) {
  const T = Object.assign({ netMarginMin: 0.05, currentRatioMin: 1, dsoMax: 60, runwayMinMonths: 6, topCustomerMax: 0.3, costGrowthGap: 0.05 }, th);
  const rev = num(R.revenue), exp = num(R.expenses), np = Number.isFinite(num(R.netProfit)) ? num(R.netProfit) : rev - exp, cash = num(R.cash), ar = num(R.receivables), ca = num(R.currentAssets), cl = num(R.currentLiabilities);
  const days = num(R.periodDays) || 365, burn = num(R.monthlyCosts) || (Number.isFinite(exp) ? exp / (days / 30.4) : NaN), top = num(R.topCustomerRevenue), revPrev = num(R.revenuePrevious), expPrev = num(R.expensesPrevious);
  const list = [], risks = [], pct = x => (Math.round(x * 1000) / 10).toFixed(1) + '%';
  const add = (name, value, rule, bad, risk, ref, sev) => { list.push({ name, value, rule, ref }); if (bad) risks.push({ name, value, rule, risk, ref, severity: sev || 'medium' }); };
  if (Number.isFinite(rev) && rev) { const nm = np / rev; add('Net profit margin', pct(nm), 'at least ' + pct(T.netMarginMin), nm < T.netMarginMin, nm < 0 ? 'The business is losing money: costs are higher than revenue.' : 'Margin is thin: a small fall in revenue would wipe out profit.', 'IAS 1 profit or loss; management threshold', nm < 0 ? 'high' : 'medium'); }
  if (Number.isFinite(ca) && Number.isFinite(cl) && cl) { const cr = ca / cl; add('Current ratio (current assets / current liabilities)', cr.toFixed(2), 'at least ' + T.currentRatioMin.toFixed(2), cr < T.currentRatioMin, 'Short-term bills are larger than the assets available to pay them.', 'Liquidity ratio', 'high'); }
  if (Number.isFinite(ar) && Number.isFinite(rev) && rev) { const dso = ar / rev * days; add('Days to collect from customers (DSO)', Math.round(dso) + ' days', 'at most ' + T.dsoMax + ' days', dso > T.dsoMax, 'Customers take too long to pay, which ties up cash.', 'Working capital', 'medium'); }
  if (Number.isFinite(cash) && Number.isFinite(burn) && burn > 0) { const rw = cash / burn; add('Cash runway at current monthly costs', rw.toFixed(1) + ' months', 'at least ' + T.runwayMinMonths + ' months', rw < T.runwayMinMonths, 'Cash would run out soon if revenue stopped.', 'Cash management', rw < 3 ? 'high' : 'medium'); }
  if (Number.isFinite(top) && Number.isFinite(rev) && rev) { const sh = top / rev; add('Revenue from the largest customer', pct(sh), 'at most ' + pct(T.topCustomerMax), sh > T.topCustomerMax, 'Too dependent on one customer: losing it would hurt badly.', 'Concentration risk', 'medium'); }
  if ([rev, revPrev, exp, expPrev].every(Number.isFinite) && revPrev && expPrev) { const gr = rev / revPrev - 1, ge = exp / expPrev - 1; add('Cost growth compared with revenue growth', 'costs ' + pct(ge) + ', revenue ' + pct(gr), 'costs not growing faster than revenue by more than ' + pct(T.costGrowthGap), ge - gr > T.costGrowthGap, 'Costs are growing faster than revenue, so margins are being squeezed.', 'Operating leverage', 'medium'); }
  return { list, risks, inputs: { revenue: rev, expenses: exp, netProfit: np, cash, receivables: ar, currentAssets: ca, currentLiabilities: cl, topCustomerRevenue: top, revenuePrevious: revPrev, expensesPrevious: expPrev } };
}

const BRIEF = `You are the CEO's chief of staff. You get key business figures (worked out by code from the accounting system, so do not recalculate them), the risks found by fixed rules, and the results of system checks.
Write a short, plain briefing a CEO can read in one minute. Do not invent numbers: use only the figures given. Separate business risks from system problems.
Answer with one JSON object only: {"headline":"one sentence","working":["up to 3 short points"],"risks":["up to 4 short points"],"systemIssues":["up to 3 short points about the accounting system itself"],"questions":["up to 4 questions the CEO should ask management"]}`;
async function briefing(ai, persona, metricsObj, tasks) {
  const facts = { figures: (metricsObj || {}).list || [], risks: ((metricsObj || {}).risks || []).map(r => r.name + ': ' + r.value + ' (' + r.risk + ')'), systemChecks: tasks.filter(t => t.check).map(t => (t.check.pass ? 'PASSED ' : 'FAILED ') + t.name + (t.check.pass ? '' : ': ' + t.check.problem.slice(0, 200))) };
  const raw = await llm.chat(ai, { system: BRIEF, text: JSON.stringify(facts, null, 1).slice(0, 7000), maxTokens: 900, task: 'executive briefing' });
  const j = llm.parseJson(raw) || {}; const arr = (v, n) => (Array.isArray(v) ? v : []).map(x => llm.clean(String(x), 220)).filter(Boolean).slice(0, n);
  return { headline: llm.clean(j.headline || '', 240), working: arr(j.working, 3), risks: arr(j.risks, 4), systemIssues: arr(j.systemIssues, 3), questions: arr(j.questions, 4) };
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

// A task fitted to the target system's profile: its hint, data that suits the system, or "not applicable".
function fitTask(t, prof, base, memo) {
  const ov = (prof && prof.tasks && prof.tasks[t.id]) || {};
  if (ov.skip) return { skip: ov.skip };
  const tt = Object.assign({}, t, ov);
  // Documents created by earlier tasks are named exactly, so the persona reopens the right one.
  tt.data = Object.assign({ lastInvoice: memo.invoiceNumber || 'the most recent one', base }, t.data || {}, ov.data || {});
  if (prof) { tt.system = prof.name; tt.general = prof.general; }
  return tt;
}

// Run every task of the doer personas. env: { baseUrl, loginUrl, accounts: { role: {username, password} }, confirmed, profile }.
async function runDoers(ctx) {
  const { browser, personas, env, ai, F, stop, log, progress, frame } = ctx, results = [], B = ctx.books && ctx.books.on ? ctx.books : null;
  if (!env || !env.confirmed || !env.baseUrl) {
    for (const p of personas) results.push({ persona: p.id, status: 'not run', why: 'No test environment was given, or it was not confirmed as a test environment.' });
    return results;
  }
  const origin = new URL(env.baseUrl).origin, A = env.accounts || {}, base = String(env.baseUrl).replace(/\/+$/, '');
  let prof = null, setupDone = false;
  // A role that can post (not a view-only role) prepares the books.
  const canPost = p => ['accountant', 'tax', 'cfo'].includes(p.role || p.id) || (p.kind === 'doer' && !['ceo'].includes(p.role || p.id) && !p.loginAs);
  // With the books on, the role that prepares them goes first, so every other role works from the month; the Internal Auditor goes last.
  let order = personas.slice();
  // The Accountant prepares them when it is in the team (its daily work), otherwise another role that posts, the Tax specialist or the CFO last.
  if (B) { const r = p => p.role || p.id; let i = order.findIndex(p => r(p) === 'accountant'); if (i < 0) i = order.findIndex(p => canPost(p) && !['tax', 'cfo'].includes(r(p))); if (i < 0) i = order.findIndex(canPost);
    if (i > 0) order.unshift(order.splice(i, 1)[0]); const aud = order.filter(p => MONTH.roleOf(p) === 'auditor'); order = order.filter(p => !aud.includes(p)).concat(aud); }
  const team = order.map(p => ({ id: p.id, role: p.role || p.id, name: p.name }));
  // Live view: one card per role (tasks done, passed, failed, not applicable) and the step being done now, with the screen it was done on.
  const live = order.map(p => ({ id: p.id, name: p.name, total: (p.tasks || []).length, done: 0, passed: 0, failed: 0, na: 0, status: 'waiting', now: '', skills: SK.forRole(p).map(k => k.name) }));
  const card = p => live.find(x => x.id === p.id);
  const recent = []; // the last steps, so the live view misses none between two looks
  let bookState = null; // the books being prepared, for the live view
  const send = (current, step, extra) => { if (step) { recent.push(step); if (recent.length > 12) recent.shift(); } if (progress) progress(current, Object.assign({ roles: live, step: step || null, steps: recent }, bookState ? { books: bookState } : {}, extra || {})); };
  const tally = (p, tr) => { const c = card(p); if (!c || tr.setup) return; c.done++; if (tr.status === 'not applicable' || tr.status === 'not run') c.na++; else if (tr.check ? tr.check.pass : tr.status === 'done') c.passed++; else c.failed++; };
  const hooksFor = (p, t) => ({
    onFrame: (buf, info) => { if (frame) frame(buf, { slot: 0, url: (() => { try { const u = new URL(info.url); return u.pathname + u.search; } catch { return ''; } })(), vp: 'Desktop', lang: 'EN', role: p.name, action: p.name + ' · ' + t.name + (info.last ? ' · step ' + info.last.n + ': ' + browse.stepText(info.last) : '') }); },
    onStep: st => send(p.name + ': ' + t.name, { role: p.name, roleId: p.id, task: t.name, n: st.n, text: browse.stepText(st), at: Date.now(), skills: (t.skillIds ? t.skillIds.map(SK.byId).filter(Boolean) : SK.forTask(p, t)).map(k => k.name) }),
  });
  // Prepare The Books runs once, with the first role that can post (not a view-only role).
  let booksDone = !B, booksOut = null, preparer = null;
  if (B && !order.some(canPost)) { booksDone = true; booksOut = { skipped: 'Preparing the books needs a role that can post, such as the Accountant.' }; }
  // The month's checks each role answers for (no browsing), added to its results; and its browsing work on the month, returned.
  const monthDone = new Set();
  const addMonth = (p, pr) => {
    if (!booksOut || !booksOut.docs || monthDone.has(p.id)) return [];
    monthDone.add(p.id);
    for (const tr of MONTH.codeTasks(p, booksOut, { team, preparer })) {
      pr.tasks.push(tr); const c = card(p); if (c) c.total++; tally(p, tr);
      // Differences in the reports and in QR codes are reported where they are found (books.js); numbering is reported here.
      if (tr.id === 'month-numbering' && tr.check && !tr.check.pass) F.add({ rule: 'acct-zatca', scope: 'site', key: p.id + '|month-numbering', url: env.baseUrl, severity: 'high', source: 'persona', ref: tr.standard, title: p.name + ': the month\'s document numbers are not unique, in order and without gaps. ' + tr.check.problem.slice(0, 160), detail: tr.check.problem + '. ' + tr.note, evidence: { persona: p.id, books: true, checks: tr.check.checks } });
    }
    const more = MONTH.tasksFor(p, booksOut, prof); { const c = card(p); if (c) c.total += more.length; }
    if (more.length) send(p.name + ': working from the month');
    return more;
  };
  for (const p of order) {
    const acct = A[p.role] || A[p.id] || (p.loginAs && A[p.loginAs]) || A.default;
    if (!acct) { results.push({ persona: p.id, status: 'not run', why: 'No test account was given for the ' + p.name + ' role.' }); continue; }
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true, locale: 'en-US' });
    // Writes are allowed only to the confirmed test environment; everything else is blocked.
    await context.route('**/*', route => { const req = route.request(); let o = ''; try { o = new URL(req.url()).origin; } catch {} if (req.method() !== 'GET' && req.method() !== 'HEAD' && o !== origin) return route.abort(); return route.continue(); });
    const page = await context.newPage(), memo = {}, pr = { persona: p.id, status: 'done', tasks: [] };
    { const c = card(p); if (c) { c.status = 'working'; c.now = 'Signing in'; } send(p.name + ': signing in'); }
    try {
      const li = await browse.login(page, env.loginUrl || env.baseUrl, Object.assign({ label: p.name }, acct), log);
      if (!li.ok) { pr.status = 'failed'; pr.why = 'Could not sign in as ' + p.name + ': ' + li.why;
        F.add({ rule: 'task-login', scope: 'site', key: p.id, url: env.loginUrl || env.baseUrl, severity: 'high', title: 'Super Bot could not sign in as ' + p.name + ' in the test environment', detail: li.why, source: 'persona', evidence: { persona: p.id } });
        { const c = card(p); if (c) { c.status = 'failed'; c.now = 'Could not sign in'; } send(p.name + ': could not sign in'); }
        results.push(pr); continue; }
      const home = page.url();
      const ownAccount = !!(A[p.role] || A[p.id]);
      // Which system this is (ERPGo, ...): picked once, from the address and the signed-in page.
      if (!prof) { prof = profiles.detect({ name: env.profile, url: home, base: env.baseUrl, title: await page.title().catch(() => '') }); if (prof) { pr.profile = prof.name; if (log) log('test system recognised as ' + prof.name); } }
      // Test data the tasks need (customers, items, taxes), created once per run by the first role that signs in.
      if (prof && (prof.setup || []).length && !setupDone) {
        setupDone = true;
        for (const s of prof.setup) {
          if (stop()) break;
          { const c = card(p); if (c) c.now = 'Setup: ' + s.name; } send(p.name + ': setup: ' + s.name);
          await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
          const sr = await browse.perform(page, ai, Object.assign({}, s, { data: { base }, system: prof.name, general: prof.general }), Object.assign({ origin, stop, maxSteps: s.maxSteps || 40 }, hooksFor(p, { name: 'Setup: ' + s.name })));
          pr.tasks.push({ id: s.id, name: 'Setup: ' + s.name, setup: true, standard: 'Test data for the tasks below', status: sr.status === 'done' ? 'setup done' : 'setup failed', note: sr.note, steps: sr.steps.map(x => ({ n: x.n, action: x.action, label: x.label, value: x.value, error: x.error || '', why: x.why })), result: sr.result });
          if (sr.aiError) break;
        }
      }
      // Prepare The Books: fill the system with a synthetic month, read the reports before and after, and tie out.
      if (!booksDone && canPost(p) && !stop()) {
        booksDone = true;
        const c0 = card(p); if (c0) c0.now = 'Preparing the books';
        try {
          preparer = p.id;
          booksOut = await books.run({ page, ai, origin, base, home, prof, volume: B.volume, seed: B.seed || 7, stop, log, F, persona: p, team, want: { dash: team.some(m => m.role === 'ceo') },
            hooksFor: (name, skills) => ({
              onFrame: (buf, info) => { if (frame) frame(buf, { slot: 0, url: (() => { try { const u = new URL(info.url); return u.pathname + u.search; } catch { return ''; } })(), vp: 'Desktop', lang: 'EN', role: p.name, action: p.name + ' · ' + name + (info.last ? ' · step ' + info.last.n + ': ' + browse.stepText(info.last) : '') }); },
              onStep: st => send(p.name + ': ' + name, { role: p.name, roleId: p.id, task: name, n: st.n, text: browse.stepText(st), at: Date.now(), skills: skills || [] }, { stage: 'books', phase: 'Super Bot: Preparing the books' }),
            }),
            progress: (now, state) => { bookState = state; const c = card(p); if (c) c.now = now; send(p.name + ': ' + now, null, { stage: 'books', phase: 'Super Bot: Preparing the books' }); } });
        } catch (e) { booksOut = { error: e.message }; if (log) log('books: ' + e.message); }
        bookState = null; { const c = card(p); if (c) c.now = ''; }
      }
      const monthTasks = addMonth(p, pr);
      for (const t0 of (p.tasks || []).concat(monthTasks)) {
        if (stop()) break;
        const t = fitTask(t0, prof, base, memo);
        if (t.skip) { const na = { id: t0.id, name: t0.name, standard: t0.standard || '', status: 'not applicable', note: t.skip, steps: [] }; pr.tasks.push(na); tally(p, na); continue; }
        if (t.ownAccount && !ownAccount) { const nr = { id: t.id, name: t.name, standard: t.standard || '', status: 'not run', note: 'Needs a test account for the ' + p.name + ' role itself (it was signed in with another role\'s account).', steps: [] }; pr.tasks.push(nr); tally(p, nr); continue; }
        { const c = card(p); if (c) c.now = t.name; } send(p.name + ': ' + t.name);
        await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        // The role's skills that this task uses go with the goal, so the AI works like an expert in the role.
        const sks = t.skillIds ? t.skillIds.map(SK.byId).filter(Boolean) : SK.forTask(p, t), tt = Object.assign({}, t, { role: p.name, skills: SK.brief(sks, 1400) });
        const run = await browse.perform(page, ai, tt, Object.assign({ origin, stop, maxSteps: t.maxSteps || 30 }, hooksFor(p, t)));
        const tr = { id: t.id, name: t.name, standard: t.standard || '', skills: sks.map(k => k.name), month: t.month || undefined, status: run.status, note: run.note, steps: run.steps.map(s => ({ n: s.n, action: s.action, label: s.label, value: s.value, error: s.error || '', why: s.why })), result: run.result };
        const ev = { persona: p.id, task: t.id, steps: tr.steps, result: run.result, note: run.note, standard: t.standard || '', skills: tr.skills };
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
        pr.tasks.push(tr); tally(p, tr); send(p.name + ': ' + t.name);
      }
      // Business risks (CEO view): reported as business risks, separate from system defects.
      if (memo.metrics) { pr.metrics = memo.metrics;
        for (const r of memo.metrics.risks) F.add({ rule: 'biz-risk', scope: 'site', key: p.id + '|' + r.name, url: home, severity: r.severity, source: 'persona', ref: r.ref, title: p.name + ' business risk: ' + r.name + ' is ' + r.value + ' (' + r.rule + ')', detail: r.risk + ' This is a business risk for management to discuss, not a defect in the system.', evidence: { persona: p.id, metric: r, inputs: memo.metrics.inputs } }); }
      if (p.brief && ai) { pr.brief = await briefing(ai, p, memo.metrics, pr.tasks).catch(e => ({ error: e.message })); }
      const sq = sequenceCheck(memo.numbers);
      if (sq) { pr.tasks.push({ id: 'numbering', name: 'Document numbers are unique and in sequence', standard: 'ZATCA invoice number and counter rules', status: 'done', check: sq, steps: [], note: 'Checked across the documents this role created: ' + memo.numbers.join(', ') });
        if (!sq.pass) F.add({ rule: 'acct-zatca', scope: 'site', key: p.id + '|numbering', url: home, severity: 'high', source: 'persona', ref: 'ZATCA: unique invoice number and sequential counter', title: p.name + ': document numbering is not unique and sequential. ' + sq.problem, detail: sq.problem, evidence: { persona: p.id, checks: sq.checks, numbers: memo.numbers } }); }
    } catch (e) { pr.status = 'failed'; pr.why = e.message; }
    finally { await context.close().catch(() => {}); }
    { const c = card(p); if (c) { if (c.status === 'working') c.status = pr.status === 'failed' ? 'failed' : 'done'; c.now = ''; } send(p.name + ': finished'); }
    results.push(pr);
  }
  results.books = booksOut; // read by superbot.js; not saved with the role results
  return results;
}

module.exports = { runDoers, oracle, num, sequenceCheck, metrics, fitTask };
