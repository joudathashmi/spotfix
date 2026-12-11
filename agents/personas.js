'use strict';
// Super Bot persona packs. A persona is a role that tests the product the way that person would:
// what they care about, which findings matter to them, the questions they judge each page by, the standards they hold it to,
// and, for "doers", the tasks they actually perform in a test environment.
// Built-in packs can be copied and edited in Spotfix; custom packs use the same shape (see validatePack).

const BUILT_IN = [
  {
    id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant',
    summary: 'Does the daily accounting work end to end in a test environment and checks every number against the correct answer.',
    goals: ['Invoices, journals and payments can be created, saved and found again', 'Every total, VAT amount and balance is arithmetically right', 'The system refuses entries that break accounting rules'],
    lenses: ['business'], rules: ['acct-*', 'task-*'],
    standards: ['IFRS', 'ZATCA e-invoicing (Fatoora)', 'VAT at 15% (Saudi Arabia)'],
    rubric: ['Are amounts shown with the currency and two decimals?', 'Are debit and credit clearly labelled?', 'Is it clear whether a document is draft, posted or cancelled?'],
    pages: 'tasks',
    tasks: [
      { id: 'sales-invoice', name: 'Create a sales invoice', goal: 'Create a new sales (customer) invoice for customer "{customer}" dated today with these lines: {lines}. Use the standard VAT rate. Save it as a draft or post it, but do not send it to ZATCA or e-mail it. Then read the subtotal (before VAT), the VAT amount and the total shown on the saved invoice, and its number.',
        data: { customer: 'Spotfix Test Customer', lines: [{ item: 'Consulting services', qty: 2, price: 1500 }, { item: 'Training day', qty: 1, price: 2350.5 }] },
        read: ['number', 'subtotal', 'vat', 'total'], oracle: 'invoice', severity: 'critical' },
      { id: 'journal-balanced', name: 'Post a balanced journal entry', goal: 'Create a manual journal entry dated today with the description "Spotfix test journal" and these lines: {lines}. Save and post it. Then read the total debit and total credit shown, and the entry number.',
        data: { lines: [{ account: 'Office expenses', debit: 1000, credit: 0 }, { account: 'Cash', debit: 0, credit: 1000 }] }, read: ['number', 'debit', 'credit'], oracle: 'journal', severity: 'critical' },
      { id: 'journal-unbalanced', name: 'Try to post an unbalanced journal entry (must be refused)', goal: 'Create a manual journal entry with the description "Spotfix unbalanced test" and these lines: {lines}. Try to save and post it. Report whether the system refused it and the message it showed. Do not change the amounts to make it balance.',
        data: { lines: [{ account: 'Office expenses', debit: 1000, credit: 0 }, { account: 'Cash', debit: 0, credit: 900 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'critical' },
      { id: 'payment', name: 'Record a part payment against the invoice', goal: 'Open the sales invoice for customer "{customer}" created earlier and record a customer payment of {amount} against it. Then read the invoice total, the amount paid and the balance still due.',
        data: { customer: 'Spotfix Test Customer', amount: 2000 }, read: ['total', 'paid', 'due'], oracle: 'payment', severity: 'high' },
      { id: 'trial-balance', name: 'Trial balance balances', goal: 'Open the trial balance report for the current period and read the total of the debit column and the total of the credit column.', data: {}, read: ['debit', 'credit'], oracle: 'balanced', severity: 'critical' },
    ],
    report: { audience: 'Finance team', question: 'Can the accounting team do its daily work and trust every number?' },
  },
  {
    id: 'cfo', name: 'CFO', kind: 'doer', role: 'cfo',
    summary: 'Checks that financial reports tie out, approvals and segregation of duties work, and figures shown to investors are consistent.',
    goals: ['Reports agree with each other', 'No one can approve their own entries', 'Closed periods stay closed', 'Financial figures on public pages are consistent and sourced'],
    lenses: ['business', 'accuracy'], rules: ['acct-*', 'task-*', 'claim-*', 'ai-claim*'],
    standards: ['IFRS', 'Internal control (segregation of duties)', 'ZATCA'],
    rubric: ['Are financial figures consistent across the page and with other pages?', 'Is each figure dated and sourced?', 'Are currencies and units clear (SAR, USD, millions, billions)?', 'Would an investor trust these numbers?'],
    pages: 'figures',
    tasks: [
      { id: 'self-approve', name: 'An entry cannot be approved by the person who created it', goal: 'Find a journal entry or invoice waiting for approval that was created by this same user (or create a draft journal entry "Spotfix approval test" with {lines} and submit it for approval). Try to approve it yourself. Report whether the system refused it and the message shown.',
        data: { lines: [{ account: 'Office expenses', debit: 500, credit: 0 }, { account: 'Cash', debit: 0, credit: 500 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
      { id: 'closed-period', name: 'Posting into a closed period is refused', goal: 'Try to create and post a journal entry dated {date} (a period that should be closed) with the description "Spotfix closed period test" and lines {lines}. Report whether the system refused it and the message shown.',
        data: { date: 'the first day of last year', lines: [{ account: 'Office expenses', debit: 100, credit: 0 }, { account: 'Cash', debit: 0, credit: 100 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
      { id: 'reports-tie', name: 'Profit and loss ties to the trial balance', goal: 'Open the profit and loss (income statement) report for the current period and read net profit. Then open the trial balance for the same period and read total income and total expenses.', data: {}, read: ['netProfit', 'income', 'expenses'], oracle: 'pl-ties', severity: 'high' },
    ],
    report: { audience: 'CFO and finance leadership', question: 'Are the numbers right, controlled and defensible?' },
  },
  {
    id: 'ceo', name: 'CEO', kind: 'reviewer', role: 'ceo',
    summary: 'Judges whether the product tells its story clearly, quickly and credibly, and whether anything would embarrass the organisation.',
    goals: ['The purpose and next step are clear within seconds', 'Key messages and figures are consistent and credible', 'Nothing looks broken, outdated or embarrassing'],
    lenses: ['content', 'accuracy', 'visual'], rules: ['claim-*', 'offensive-word', 'page-error', 'broken-image', 'image-placeholder', 'name-inconsistent', 'ai-visual', 'server-unstable', 'down-*'],
    standards: ['Brand and message consistency'],
    rubric: ['Within 10 seconds, is it clear what this page is for and what to do next?', 'Is the main message strong, specific and credible?', 'Are headline figures consistent, dated and believable?', 'Is there anything that would embarrass the organisation if a minister or investor saw it?', 'Does the page feel complete and current?'],
    pages: 'key',
    report: { audience: 'Executive leadership', question: 'Is this ready to be shown to the public and to investors?' },
  },
  {
    id: 'cto', name: 'CTO', kind: 'reviewer', role: 'cto',
    summary: 'Looks at speed, stability, errors and technical red flags that will cost money or reputation after launch.',
    goals: ['Pages are fast on phones and desktops', 'No server errors, timeouts or script errors', 'Assets are cached and compressed', 'Nothing points to an unstable or fragile build'],
    lenses: ['perf', 'links', 'security'], rules: ['page-error', 'console-*', 'failed-request*', 'server-unstable', 'perf-*', 'cwv-*', 'tech-*', 'mixed-content', 'https-redirect', 'soft-404', 'down-*'],
    standards: ['Core Web Vitals', 'HTTP caching and compression best practice'],
    rubric: ['Does the page show signs of a fragile build (errors, slow loading, layout shifts)?', 'Are there technical choices that will hurt performance or maintenance?'],
    pages: 'key',
    report: { audience: 'Technology leadership', question: 'Will this hold up in production?' },
  },
  {
    id: 'cdo', name: 'Chief Data Officer', kind: 'reviewer', role: 'cdo',
    summary: 'Checks that data is accurate, consistent, sourced and dated, and that personal data and tracking follow PDPL.',
    goals: ['Figures match official sources', 'The same figure is the same everywhere', 'Every statistic has a source and a date', 'Tracking waits for consent and a privacy notice is available'],
    lenses: ['accuracy', 'security'], rules: ['claim-*', 'ai-claim*', 'privacy-*', 'consent-*', 'name-inconsistent', 'data-*'],
    standards: ['PDPL (Saudi Personal Data Protection Law)', 'NDMO data management standards', 'Official statistics (GASTAT)'],
    rubric: ['Is every statistic sourced and dated?', 'Do definitions and units stay consistent?', 'Is any figure likely outdated?', 'Is personal data collected without a clear purpose or notice?'],
    pages: 'figures',
    report: { audience: 'Data office', question: 'Can we stand behind every number and every piece of data we collect?' },
  },
  {
    id: 'security', name: 'Cybersecurity', kind: 'reviewer', role: 'security',
    summary: 'Runs passive security checks only: headers, encryption, cookies, exposed files and information leaks. No attacks.',
    goals: ['Security headers are in place', 'Encryption is valid and enforced', 'Cookies are protected', 'No sensitive files or server details are exposed'],
    lenses: ['security'], rules: ['sec-*', 'mixed-content', 'https-redirect', 'privacy-*', 'consent-*'],
    standards: ['NCA Essential Cybersecurity Controls (ECC)', 'OWASP Secure Headers', 'PDPL'],
    rubric: [],
    pages: 'none',
    report: { audience: 'Security team', question: 'Is anything exposed that an attacker could use?' },
    note: 'Passive checks only. Active testing (trying to break in) needs written authorization and is not done by Super Bot.',
  },
  {
    id: 'designer', name: 'Designer', kind: 'reviewer', role: 'designer',
    summary: 'Judges layout, hierarchy, consistency, readability and right-to-left Arabic design.',
    goals: ['Clear visual hierarchy', 'Consistent components, spacing and type', 'Readable on every screen', 'Arabic pages properly mirrored'],
    lenses: ['visual', 'a11y'], rules: ['overlap*', 'overflow*', 'clip*', 'design-*', 'heading-hierarchy', 'line-*', 'rtl-*', 'sticky-tall', 'small-text', 'tap-target', 'axe-color-contrast', 'ai-visual', 'image-*', 'screen-parity'],
    standards: ['WCAG 2.2 AA', 'Brand guidelines'],
    rubric: ['Is the visual hierarchy clear (one obvious main heading and call to action)?', 'Are spacing, alignment and component styles consistent?', 'Is text comfortable to read (size, contrast, line length)?', 'On Arabic pages, is the layout mirrored correctly?', 'Do images fit the content and look professional?'],
    pages: 'key',
    report: { audience: 'Design team', question: 'Does it look finished, consistent and professional?' },
  },
  {
    id: 'developer', name: 'Developer', kind: 'reviewer', role: 'developer',
    summary: 'Collects everything a developer needs to fix: errors, broken requests, accessibility failures, with exact steps to reproduce.',
    goals: ['No script errors or failed requests', 'Links, images and files all load', 'Accessibility rules pass', 'Every problem has steps to reproduce'],
    lenses: ['links', 'a11y', 'nav', 'seo'], rules: ['*'],
    standards: ['WCAG 2.2 AA', 'HTML and HTTP best practice'],
    rubric: [],
    pages: 'none',
    report: { audience: 'Development team', question: 'What exactly must be fixed, where, and how do I see it?' },
  },
];

const KINDS = ['reviewer', 'doer'];
const LENSES = ['nav', 'visual', 'content', 'links', 'seo', 'a11y', 'perf', 'security', 'business', 'accuracy'];
const PAGESETS = ['key', 'figures', 'all', 'none', 'tasks'];
const ORACLES = ['invoice', 'journal', 'must-refuse', 'must-succeed', 'payment', 'balanced', 'pl-ties', 'none'];

// Check and clean a persona pack (built-in copy or custom). Returns { pack } or { error }.
function validatePack(p) {
  const s = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : '';
  const arr = (v, n, m) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []).map(x => s(String(x), m || 300)).filter(Boolean).slice(0, n);
  if (!p || typeof p !== 'object') return { error: 'The persona is empty.' };
  const name = s(p.name, 60); if (!name) return { error: 'Give the persona a name.' };
  const kind = KINDS.includes(p.kind) ? p.kind : 'reviewer';
  const tasks = kind === 'doer' ? (Array.isArray(p.tasks) ? p.tasks : []).slice(0, 25).map((t, i) => ({
    id: s(t.id, 40).replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'task-' + (i + 1), name: s(t.name, 140) || 'Task ' + (i + 1), goal: s(t.goal, 1500),
    data: t.data && typeof t.data === 'object' && JSON.stringify(t.data).length < 6000 ? t.data : {}, read: arr(t.read, 12, 40),
    oracle: ORACLES.includes(t.oracle) ? t.oracle : 'none', severity: ['critical', 'high', 'medium', 'low'].includes(t.severity) ? t.severity : 'high',
    vat: Number.isFinite(+t.vat) ? +t.vat : undefined,
  })).filter(t => t.goal) : [];
  if (kind === 'doer' && !tasks.length) return { error: 'A doer persona needs at least one task with a goal.' };
  return { pack: {
    id: s(p.id, 40).replace(/[^a-z0-9-]/gi, '-').toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, kind, role: s(p.role, 40) || name.toLowerCase(),
    summary: s(p.summary, 500), goals: arr(p.goals, 12), lenses: (Array.isArray(p.lenses) ? p.lenses : []).filter(l => LENSES.includes(l)), rules: arr(p.rules, 40, 60),
    standards: arr(p.standards, 12, 120), rubric: arr(p.rubric, 12, 300), pages: PAGESETS.includes(p.pages) ? p.pages : 'key', tasks,
    report: { audience: s((p.report || {}).audience, 80) || name, question: s((p.report || {}).question, 200) || 'Is it ready?' }, note: s(p.note, 300), custom: !!p.custom,
  } };
}

// Which personas a finding matters to (for per-role reports). Developer sees everything technical.
const match = (pat, rule) => pat === '*' || (pat.endsWith('*') ? rule.startsWith(pat.slice(0, -1)) : rule === pat);
function personasFor(f, packs) {
  const list = packs || BUILT_IN, out = [];
  if (f.evidence && f.evidence.persona) out.push(f.evidence.persona);
  if (f.evidence && Array.isArray(f.evidence.personas)) for (const id of f.evidence.personas) if (!out.includes(id)) out.push(id);
  for (const p of list) {
    if (out.includes(p.id)) continue;
    if (p.id === 'developer') { if (!['business', 'accuracy'].includes(f.lens) && f.source !== 'persona') out.push(p.id); continue; }
    if (f.rule === 'persona-review') continue; // a persona remark belongs to the roles that made it
    if ((p.rules || []).some(r => match(r, f.rule || '')) || ((p.lenses || []).includes(f.lens) && !(p.rules || []).length)) out.push(p.id);
  }
  return out;
}
const byId = (id, custom) => (custom || []).find(p => p.id === id) || BUILT_IN.find(p => p.id === id) || null;

// Per-role verdicts for a run, from the findings that matter to each role (after re-check and review) and the persona stages' own results.
function personaSummary(run, findings) {
  const sb = ((run.summary || {}).superbot) || {}, list = sb.personaList || [], custom = ((run.config || {}).superbot || {}).customPersonas || [];
  return list.map(p0 => {
    const p = byId(p0.id, custom) || p0, ai = (sb.personas || {})[p.id] || {};
    const mine = findings.filter(f => f.state !== 'ignored' && !f.noise && f.review !== 'rejected' && !(f.verify && f.verify.status === 'not-reproduced') && personasFor(f, [p]).includes(p.id));
    const c = { critical: 0, high: 0, medium: 0, low: 0 }; mine.forEach(f => { c[f.severity] = (c[f.severity] || 0) + 1; });
    const tasks = ai.tasks || [], failedTasks = tasks.filter(t => (t.check && !t.check.pass) || t.status === 'failed').length;
    const notRun = p.kind === 'doer' && (!tasks.length || ai.status === 'not run' || ai.status === 'failed' && !tasks.length);
    const verdict = notRun ? 'Not run' : c.critical || failedTasks ? 'Not ready' : c.high ? 'Ready after fixes' : 'Ready';
    return { id: p.id, name: p.name, kind: p.kind, summary: p.summary, question: (p.report || {}).question, standards: p.standards || [], counts: c, total: mine.length, ids: mine.map(f => f.id), verdict,
      why: notRun ? (ai.why || 'This role needs a test environment and a test account.') : verdict === 'Not ready' ? [c.critical ? c.critical + ' critical problem' + (c.critical > 1 ? 's' : '') : '', failedTasks ? failedTasks + ' task' + (failedTasks > 1 ? 's' : '') + ' failed or could not be finished' : ''].filter(Boolean).join(', ') + '.' : verdict === 'Ready after fixes' ? c.high + ' high problem' + (c.high > 1 ? 's' : '') + ' to fix.' : 'No critical or high problems for this role.',
      score: ai.score != null ? ai.score : null, aiVerdict: ai.verdict || '', pages: ai.pages || [], tasks: tasks.map(t => ({ id: t.id, name: t.name, status: t.status, pass: t.check ? t.check.pass : null, checks: t.check ? t.check.checks : [], note: t.note, steps: t.steps, result: t.result })), note: p.note || '' };
  });
}

module.exports = { BUILT_IN, validatePack, personasFor, byId, personaSummary, LENSES, ORACLES };
