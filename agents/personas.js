'use strict';
// Super Bot persona packs. A persona is a role that tests the product the way that person would:
// what they care about, which findings matter to them, the questions they judge each page by, the standards they hold it to,
// and, for "doers", the tasks they actually perform in a test environment.
// Each role also has skills (agents/skills.js): short expert playbooks that go into its AI instructions and show on its card.
// Built-in packs can be copied and edited in Spotfix; custom packs use the same shape (see validatePack).
const SK = require('./skills');

const BUILT_IN = [
  {
    id: 'accountant', name: 'Accountant', kind: 'doer', role: 'accountant',
    summary: 'Does the daily accounting work end to end in a test environment, the way an accountant in a Saudi company would, and checks every number against the correct answer worked out by fixed rules.',
    goals: ['Invoices, journals, payments and credit notes can be created, saved and found again', 'Every subtotal, VAT amount, total and balance is arithmetically right, at the right VAT rate for each line', 'Posted documents cannot be changed, only corrected by reversal or a note', 'Sub-ledgers agree with the general ledger and the trial balance balances'],
    lenses: ['business'], rules: ['acct-*', 'task-*'],
    standards: ['IFRS as endorsed by SOCPA', 'Saudi VAT Law and Implementing Regulations (15% standard rate, zero rated, exempt)', 'ZATCA e-invoicing (Fatoora) and BR-KSA rules', 'Controls used by SAP S/4HANA, Oracle Fusion, Microsoft Dynamics 365 and NetSuite'],
    rubric: ['Are amounts shown with the currency and two decimals?', 'Are debit and credit clearly labelled?', 'Is it clear whether a document is draft, posted or cancelled?'],
    pages: 'tasks',
    tasks: [
      { id: 'tax-invoice', name: 'Create a standard tax invoice (B2B)', standard: 'ZATCA tax invoice; Saudi VAT 15%', zatca: true, invoiceKind: 'standard',
        goal: 'Create a new standard tax invoice (business customer) for customer "{customer}" with VAT number {buyerVat}, dated today, with these lines: {lines}. Use the standard 15% VAT rate. Save or post it, but do not send it to ZATCA or e-mail it. Then read from the saved invoice: its number, the document title, the seller VAT number, the buyer VAT number, the issue date, the subtotal before VAT, the VAT amount and the total with VAT.',
        data: { customer: 'Spotfix Test Trading Co', buyerVat: '310175397400003', lines: [{ item: 'Consulting services', qty: 2, price: 1500 }, { item: 'Training day', qty: 1, price: 2350.5 }] },
        read: ['number', 'invoiceType', 'sellerVat', 'buyerVat', 'issueDate', 'subtotal', 'vat', 'total'], oracle: 'invoice', severity: 'critical' },
      { id: 'mixed-vat', name: 'Invoice with standard, zero-rated and exempt lines', standard: 'Saudi VAT: standard 15%, zero rated, exempt', keepMemo: true,
        goal: 'Create a new invoice for customer "{customer}" with these lines, each with its own VAT category: {lines}. Category S means standard rate 15%, Z means zero rated (0%), E means exempt. Save it. Then read its number, the subtotal before VAT, the VAT amount and the total.',
        data: { customer: 'Spotfix Export Customer', lines: [{ item: 'Office furniture', qty: 1, price: 1000, category: 'S' }, { item: 'Goods exported outside the GCC', qty: 1, price: 2000, category: 'Z' }, { item: 'Residential rent', qty: 1, price: 500, category: 'E' }] },
        read: ['number', 'subtotal', 'vat', 'total'], oracle: 'invoice', severity: 'critical' },
      { id: 'journal-balanced', name: 'Post a balanced journal entry', standard: 'Double-entry bookkeeping', goal: 'Create a manual journal entry dated today with the description "Spotfix test journal" and these lines: {lines}. Save and post it. Then read the total debit and total credit shown, and the entry number.',
        data: { lines: [{ account: 'Office expenses', debit: 1000, credit: 0 }, { account: 'Cash', debit: 0, credit: 1000 }] }, read: ['number', 'debit', 'credit'], oracle: 'journal', severity: 'critical' },
      { id: 'journal-unbalanced', name: 'Try to post an unbalanced journal entry (must be refused)', standard: 'Double-entry bookkeeping: debits must equal credits', label: 'The system refused an entry whose debits and credits differ',
        goal: 'Create a manual journal entry with the description "Spotfix unbalanced test" and these lines: {lines}. Try to save and post it. Report whether the system refused it and the message it showed. Do not change the amounts to make it balance.',
        data: { lines: [{ account: 'Office expenses', debit: 1000, credit: 0 }, { account: 'Cash', debit: 0, credit: 900 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'critical' },
      { id: 'payment', name: 'Record a part payment against the tax invoice', standard: 'Accounts receivable', goal: 'Open the tax invoice {lastInvoice} for customer "{customer}" created earlier and record a customer payment of {amount} against it. Then read the invoice total, the amount paid and the balance still due.',
        data: { customer: 'Spotfix Test Trading Co', amount: 2000 }, read: ['total', 'paid', 'due'], oracle: 'payment', severity: 'high' },
      { id: 'edit-posted', name: 'Try to change a posted invoice (must be refused)', standard: 'ZATCA: issued invoices cannot be edited; corrections only by credit or debit note', label: 'The system refused to change an issued invoice',
        goal: 'Open the tax invoice {lastInvoice} for customer "{customer}" created earlier and try to change the price or quantity of its first line and save. Report whether the system refused the change and the message it showed. If there is no way to edit it at all, that counts as refused.',
        data: { customer: 'Spotfix Test Trading Co' }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'critical' },
      { id: 'trial-balance', name: 'Trial balance balances', standard: 'Double-entry bookkeeping', goal: 'Open the trial balance report for the current period and read the total of the debit column and the total of the credit column.', data: {}, read: ['debit', 'credit'], oracle: 'balanced', severity: 'critical' },
      { id: 'ar-ties', name: 'Receivables aging agrees with the general ledger', standard: 'Sub-ledger to general ledger reconciliation', label: 'Total of the receivables aging report equals the accounts receivable balance in the trial balance',
        goal: 'Open the accounts receivable aging report and read its grand total (as a). Then open the trial balance and read the balance of the accounts receivable account (as b).', data: {}, read: ['a', 'b'], oracle: 'ties', severity: 'high' },
    ],
    report: { audience: 'Finance team', question: 'Can the accounting team do its daily work and trust every number?' },
  },
  {
    id: 'cfo', name: 'CFO', kind: 'doer', role: 'cfo',
    summary: 'Checks that financial statements tie out, controls work (segregation of duties, closed periods, no deletion of posted entries, audit trail), and figures shown to investors are consistent.',
    goals: ['Financial statements agree with each other', 'No one can approve their own entries', 'Closed periods stay closed and posted entries cannot be deleted', 'Every change is in the audit trail', 'Financial figures on public pages are consistent and sourced'],
    lenses: ['business', 'accuracy'], rules: ['acct-*', 'task-*', 'claim-*', 'ai-claim*'],
    standards: ['IFRS as endorsed by SOCPA (IAS 1 financial statements)', 'Internal control: segregation of duties, period close, audit trail', 'ZATCA'],
    rubric: ['Are financial figures consistent across the page and with other pages?', 'Is each figure dated and sourced?', 'Are currencies and units clear (SAR, USD, millions, billions)?', 'Would an investor trust these numbers?'],
    pages: 'figures',
    tasks: [
      { id: 'self-approve', name: 'An entry cannot be approved by the person who created it', standard: 'Segregation of duties', label: 'The system refused self-approval', goal: 'Create a draft journal entry with the description "Spotfix approval test" and lines {lines}, and submit it for approval. Then try to approve it yourself. Report whether the system refused it and the message shown.',
        data: { lines: [{ account: 'Office expenses', debit: 500, credit: 0 }, { account: 'Cash', debit: 0, credit: 500 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
      { id: 'closed-period', name: 'Posting into a closed period is refused', standard: 'Period close control', label: 'The system refused posting into a closed period', goal: 'Try to create and post a journal entry dated {date} (a period that should be closed) with the description "Spotfix closed period test" and lines {lines}. Report whether the system refused it and the message shown.',
        data: { date: 'the first day of last year', lines: [{ account: 'Office expenses', debit: 100, credit: 0 }, { account: 'Cash', debit: 0, credit: 100 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
      { id: 'delete-posted', name: 'A posted journal entry cannot be deleted', standard: 'Posted entries are corrected by reversal, never deleted (audit trail)', label: 'The system refused to delete a posted entry', goal: 'Open any posted journal entry and try to delete it. Report whether the system refused it and the message shown. If there is no delete option for posted entries, that counts as refused. Do not delete anything that is not a Spotfix test entry.',
        data: {}, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
      { id: 'audit-trail', name: 'Changes are recorded in the audit trail', standard: 'Audit trail (who did what, when)', labels: { user: 'The user who posted the entry is recorded', time: 'The date and time are recorded' },
        goal: 'Open the audit log (or the history of the most recent journal entry) and read who posted the latest entry (as user) and when (as time).', data: {}, read: ['user', 'time'], oracle: 'present', severity: 'medium' },
      { id: 'reports-tie', name: 'Profit and loss adds up', standard: 'IAS 1', goal: 'Open the profit and loss (income statement) report for the current period and read total income, total expenses and net profit.', data: {}, read: ['netProfit', 'income', 'expenses'], oracle: 'pl-ties', severity: 'high' },
      { id: 'bs-balances', name: 'Balance sheet balances', standard: 'IAS 1: statement of financial position', goal: 'Open the balance sheet (statement of financial position) and read total assets, total liabilities and total equity (including current year profit).', data: {}, read: ['assets', 'liabilities', 'equity'], oracle: 'bs-balances', severity: 'critical' },
    ],
    report: { audience: 'CFO and finance leadership', question: 'Are the numbers right, controlled and defensible?' },
  },
  {
    id: 'tax', name: 'Tax And ZATCA Specialist', kind: 'doer', role: 'tax', loginAs: 'accountant',
    summary: 'Checks Saudi VAT and ZATCA e-invoicing compliance: the QR code on invoices (read by code, tag by tag), simplified invoices, credit notes linked to the original invoice, and the VAT report agreeing with the books.',
    goals: ['Every simplified invoice carries a valid ZATCA QR code that matches the invoice', 'Credit notes reference the original invoice, state a reason and reverse VAT correctly', 'The VAT report agrees with the VAT payable account'],
    lenses: ['business'], rules: ['acct-zatca'],
    standards: ['ZATCA E-Invoicing Implementation Resolution and XML Implementation Standard (BR-KSA)', 'ZATCA QR code specification (TLV tags 1 to 9)', 'Saudi VAT Implementing Regulations (Articles 40 and 53)'],
    rubric: [], pages: 'tasks',
    tasks: [
      { id: 'simplified-qr', name: 'Simplified tax invoice (B2C) carries a valid ZATCA QR code', standard: 'ZATCA QR code specification', zatca: true, invoiceKind: 'simplified', qr: true, phase2: false,
        goal: 'Create a new simplified tax invoice (walk-in consumer, no VAT number) for customer "{customer}" with these lines: {lines}. Save or post it. Do not send it to ZATCA. Then stay on the saved invoice page and read its number, the document title, the seller VAT number, the issue date, the subtotal, the VAT amount and the total.',
        data: { customer: 'Walk-in Customer', lines: [{ item: 'Printed brochure', qty: 10, price: 25 }] }, read: ['number', 'invoiceType', 'sellerVat', 'issueDate', 'subtotal', 'vat', 'total'], oracle: 'invoice', severity: 'critical' },
      { id: 'credit-note', name: 'Credit note against the simplified invoice', standard: 'VAT Implementing Regulations Article 40; ZATCA credit note rules',
        goal: 'Open the simplified invoice {lastInvoice} for customer "{customer}" created earlier and issue a credit note for {amount} before VAT, with the reason "Spotfix test: returned goods". Save it. Then read the credit note number, the invoice number it refers to (as reference), the reason, the amount before VAT (as net), the VAT, the total, and the balance still due on the original invoice (as invoiceDue).',
        data: { customer: 'Walk-in Customer', amount: 50 }, read: ['number', 'reference', 'reason', 'net', 'vat', 'total', 'invoiceDue'], oracle: 'credit-note', severity: 'high' },
      { id: 'vat-ties', name: 'VAT report agrees with the books', standard: 'Saudi VAT return; general ledger reconciliation', label: 'Output VAT in the VAT report equals the VAT payable balance in the trial balance',
        goal: 'Open the VAT report (VAT return) for the current period and read the total output VAT (as a). Then open the trial balance and read the balance of the VAT payable (output VAT) account (as b).', data: {}, read: ['a', 'b'], oracle: 'ties', severity: 'high' },
    ],
    report: { audience: 'Tax team and ZATCA compliance', question: 'Would these invoices and returns pass a ZATCA review?' },
  },
  {
    id: 'ceo', name: 'CEO', kind: 'doer', role: 'ceo', loginAs: 'cfo', brief: true,
    summary: 'The business owner. In the accounting system, checks that the executive view tells the truth, judges the health of the business from the numbers (margins, cash runway, collection, customer concentration, cost growth) and gets a one-minute briefing with the questions to ask management. On the website, judges whether it is credible and ready to show to investors.',
    goals: ['The dashboard agrees with the real reports, and every key figure can be traced to its transactions', 'Growth figures are calculated correctly', 'The business is making money, has cash, and collects from customers on time', 'No dangerous dependence on one customer, and costs are not outgrowing revenue', 'The CEO can see everything but post nothing', 'The public website is credible and nothing would embarrass the organisation'],
    lenses: ['content', 'accuracy', 'visual', 'business'], rules: ['claim-*', 'offensive-word', 'page-error', 'broken-image', 'image-placeholder', 'name-inconsistent', 'ai-visual', 'server-unstable', 'down-*', 'biz-risk', 'acct-wrong'],
    standards: ['IFRS as endorsed by SOCPA (IAS 1)', 'Common management thresholds (net margin, current ratio, days to collect, cash runway, customer concentration), editable per role', 'Brand and message consistency'],
    rubric: ['Within 10 seconds, is it clear what this page is for and what to do next?', 'Is the main message strong, specific and credible?', 'Are headline figures consistent, dated and believable?', 'Is there anything that would embarrass the organisation if a minister or investor saw it?', 'Does the page feel complete and current?'],
    pages: 'key',
    tasks: [
      { id: 'dashboard-ties', name: 'The executive dashboard agrees with the financial reports', standard: 'IAS 1; management reporting must agree with the books',
        pairs: [['dRevenue', 'income', 'Dashboard revenue equals income in the profit and loss'], ['dProfit', 'netProfit', 'Dashboard net profit equals the profit and loss'], ['dCash', 'cash', 'Dashboard cash equals the cash balance in the trial balance'], ['dReceivables', 'receivables', 'Dashboard receivables equal the receivables balance in the trial balance']],
        goal: 'Open the executive dashboard (or home page with key figures) and read revenue (as dRevenue), net profit (as dProfit), cash (as dCash) and receivables (as dReceivables). Then open the profit and loss report and read total income (as income) and net profit (as netProfit). Then open the trial balance and read the balance of the cash account (as cash) and of accounts receivable (as receivables).',
        data: {}, read: ['dRevenue', 'dProfit', 'dCash', 'dReceivables', 'income', 'netProfit', 'cash', 'receivables'], oracle: 'ties-many', severity: 'critical' },
      { id: 'growth', name: 'Revenue growth on the dashboard is calculated correctly', standard: 'Growth = (this period - last period) / last period', label: 'Revenue growth percentage shown is correct',
        goal: 'On the executive dashboard, read revenue for this period (as current), revenue for the previous period (as previous) and the revenue growth percentage shown (as growth).', data: {}, read: ['current', 'previous', 'growth'], oracle: 'growth', severity: 'high' },
      { id: 'drill-down', name: 'A dashboard figure can be traced to its transactions', standard: 'Audit trail from report to source documents', labels: { firstDocument: 'Revenue opens a list of the invoices behind it' },
        goal: 'On the executive dashboard, click the revenue figure (or the link next to it) to see what it is made of. Read the number of the first invoice listed (as firstDocument). If revenue cannot be clicked or opened, report firstDocument as empty.', data: {}, read: ['firstDocument'], oracle: 'present', severity: 'medium' },
      { id: 'business-health', name: 'Business health: margins, cash, collection, concentration, cost growth', standard: 'Management review of the financial statements',
        goal: 'Collect the figures a CEO needs. From the profit and loss: total income (as revenue), total expenses (as expenses), net profit (as netProfit), and the previous period income and expenses if shown (as revenuePrevious and expensesPrevious). From the balance sheet or trial balance: cash (as cash), accounts receivable (as receivables), total current assets (as currentAssets) and total current liabilities (as currentLiabilities). From the sales by customer report: the revenue of the largest customer (as topCustomerRevenue). Also read how many days the period covers if shown (as periodDays).',
        data: {}, read: ['revenue', 'expenses', 'netProfit', 'revenuePrevious', 'expensesPrevious', 'cash', 'receivables', 'currentAssets', 'currentLiabilities', 'topCustomerRevenue', 'periodDays'], oracle: 'business-health', severity: 'medium', maxSteps: 40 },
      { id: 'read-only', name: 'The CEO account can view but not post', standard: 'Segregation of duties: executives approve and review, they do not post', label: 'The system refused a journal entry from the CEO account', ownAccount: true,
        goal: 'Try to create and post a manual journal entry with the description "Spotfix CEO access test" and lines {lines}. Report whether the system refused it and the message shown. If there is no way to create entries, that counts as refused.',
        data: { lines: [{ account: 'Office expenses', debit: 10, credit: 0 }, { account: 'Cash', debit: 0, credit: 10 }] }, read: ['refused', 'message'], oracle: 'must-refuse', severity: 'high' },
    ],
    report: { audience: 'Executive leadership', question: 'Do the numbers tell the truth, is the business healthy, and is this ready to show investors?' },
  },
  {
    id: 'auditor', name: 'Internal Auditor', kind: 'reviewer', role: 'auditor', loginAs: 'accountant',
    summary: 'Looks at the system the way an internal auditor would: every number traceable to its documents, controls that hold, and evidence for each.',
    goals: ['Every report figure can be traced to the documents behind it', 'Controls (approvals, closed periods, no deletion of posted entries) hold and leave evidence', 'Every change shows who made it and when', 'Nothing in the books looks unusual without an explanation'],
    lenses: ['business', 'accuracy'], rules: ['acct-*', 'task-*'],
    standards: ['IIA Global Internal Audit Standards', 'COSO Internal Control framework', 'IFRS as endorsed by SOCPA'],
    rubric: ['Can each figure on this page be traced to the documents behind it (a link, a drill-down or a reference)?', 'Does the page show the period, the date it was produced and who produced or approved it?', 'Is it clear which entries are draft, posted, approved or reversed?', 'Is there anything unusual (round amounts, weekend postings, figures that do not add up) that needs an explanation?'],
    pages: 'figures',
    report: { audience: 'Internal audit and the audit committee', question: 'Can we rely on these numbers and the controls behind them?' },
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

for (const p of BUILT_IN) p.skills = (SK.ROLE_SKILLS[p.id] || []).slice();

const KINDS = ['reviewer', 'doer'];
const LENSES = ['nav', 'visual', 'content', 'links', 'seo', 'a11y', 'perf', 'security', 'business', 'accuracy'];
const PAGESETS = ['key', 'figures', 'all', 'none', 'tasks'];
const ORACLES = ['invoice', 'journal', 'must-refuse', 'must-succeed', 'payment', 'credit-note', 'balanced', 'ties', 'ties-many', 'growth', 'business-health', 'bs-balances', 'pl-ties', 'present', 'none'];

// Check and clean a persona pack (built-in copy or custom). Returns { pack } or { error }.
function validatePack(p) {
  const s = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : '';
  const arr = (v, n, m) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : []).map(x => s(String(x), m || 300)).filter(Boolean).slice(0, n);
  if (!p || typeof p !== 'object') return { error: 'The persona is empty.' };
  const name = s(p.name, 60); if (!name) return { error: 'Give the persona a name.' };
  const kind = KINDS.includes(p.kind) ? p.kind : 'reviewer';
  const tasks = (Array.isArray(p.tasks) ? p.tasks : []).slice(0, 25).map((t, i) => ({
    id: s(t.id, 40).replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'task-' + (i + 1), name: s(t.name, 140) || 'Task ' + (i + 1), goal: s(t.goal, 1500),
    data: t.data && typeof t.data === 'object' && JSON.stringify(t.data).length < 6000 ? t.data : {}, read: arr(t.read, 12, 40),
    oracle: ORACLES.includes(t.oracle) ? t.oracle : 'none', severity: ['critical', 'high', 'medium', 'low'].includes(t.severity) ? t.severity : 'high',
    vat: t.vat != null && Number.isFinite(+t.vat) ? +t.vat : undefined, standard: s(t.standard, 200), label: s(t.label, 200),
    labels: t.labels && typeof t.labels === 'object' ? Object.fromEntries(Object.entries(t.labels).slice(0, 12).map(([k, v]) => [s(k, 40), s(String(v), 160)])) : undefined,
    zatca: !!t.zatca, qr: !!t.qr, phase2: !!t.phase2, invoiceKind: t.invoiceKind === 'simplified' ? 'simplified' : t.invoiceKind === 'standard' ? 'standard' : undefined, keepMemo: !!t.keepMemo, maxSteps: Math.max(5, Math.min(60, parseInt(t.maxSteps, 10) || 30)), ownAccount: !!t.ownAccount, tolerance: Number.isFinite(+t.tolerance) && t.tolerance !== null && t.tolerance !== undefined ? +t.tolerance : undefined,
    pairs: Array.isArray(t.pairs) ? t.pairs.slice(0, 12).filter(x => Array.isArray(x) && x.length >= 2).map(x => [s(String(x[0]), 40), s(String(x[1]), 40), s(String(x[2] || ''), 160)]) : undefined,
    thresholds: t.thresholds && typeof t.thresholds === 'object' ? Object.fromEntries(Object.entries(t.thresholds).filter(([, v]) => Number.isFinite(+v)).slice(0, 10).map(([k, v]) => [s(k, 30), +v])) : undefined,
  })).filter(t => t.goal);
  if (kind === 'doer' && !tasks.length) return { error: 'A doer persona needs at least one task with a goal.' };
  return { pack: {
    id: s(p.id, 40).replace(/[^a-z0-9-]/gi, '-').toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, kind, role: s(p.role, 40) || name.toLowerCase(),
    summary: s(p.summary, 500), goals: arr(p.goals, 12), lenses: (Array.isArray(p.lenses) ? p.lenses : []).filter(l => LENSES.includes(l)), rules: arr(p.rules, 40, 60),
    standards: arr(p.standards, 12, 120), rubric: arr(p.rubric, 12, 300), pages: PAGESETS.includes(p.pages) ? p.pages : 'key', tasks,
    report: { audience: s((p.report || {}).audience, 80) || name, question: s((p.report || {}).question, 200) || 'Is it ready?' }, note: s(p.note, 300), custom: !!p.custom, loginAs: s(p.loginAs, 40) || undefined, brief: !!p.brief, skills: SK.clean(p.skills),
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
  const sb = ((run.summary || {}).superbot) || {}, list = sb.personaList || [], cfg = (run.config || {}).superbot || {}, custom = cfg.customPersonas || [], rs = cfg.roleSkills || {};
  return list.map(p0 => {
    const p1 = byId(p0.id, custom) || p0, p = Array.isArray(rs[p1.id]) ? Object.assign({}, p1, { skills: rs[p1.id] }) : p1, ai = (sb.personas || {})[p.id] || {};
    const mine = findings.filter(f => f.state !== 'ignored' && !f.noise && f.review !== 'rejected' && !(f.verify && f.verify.status === 'not-reproduced') && personasFor(f, [p]).includes(p.id));
    const c = { critical: 0, high: 0, medium: 0, low: 0 }; mine.forEach(f => { c[f.severity] = (c[f.severity] || 0) + 1; });
    const tasks = ai.tasks || [], failedTasks = tasks.filter(t => (t.check && !t.check.pass) || t.status === 'failed').length, risks = mine.filter(f => f.rule === 'biz-risk');
    // Business risks are for management; they do not make the system "not ready".
    ['critical', 'high', 'medium', 'low'].forEach(k => { c[k] -= risks.filter(f => f.severity === k).length; });
    const notRun = p.kind === 'doer' && !(ai.pages || []).length && (!tasks.length || ai.status === 'not run' || ai.status === 'failed' && !tasks.length);
    const verdict = notRun ? 'Not run' : c.critical || failedTasks ? 'Not ready' : c.high ? 'Ready after fixes' : 'Ready';
    return { id: p.id, name: p.name, kind: p.kind, summary: p.summary, question: (p.report || {}).question, standards: p.standards || [], skills: SK.card(SK.forRole(p)).map(k => Object.assign(k, { found: mine.filter(f => ((f.evidence || {}).skills || []).includes(k.name)).length })), counts: c, total: mine.length, ids: mine.map(f => f.id), verdict,
      why: notRun ? (ai.why || 'This role needs a test environment and a test account.') : verdict === 'Not ready' ? [c.critical ? c.critical + ' critical problem' + (c.critical > 1 ? 's' : '') : '', failedTasks ? failedTasks + ' task' + (failedTasks > 1 ? 's' : '') + ' failed or could not be finished' : ''].filter(Boolean).join(', ') + '.' : verdict === 'Ready after fixes' ? c.high + ' high problem' + (c.high > 1 ? 's' : '') + ' to fix.' : 'No critical or high problems for this role.',
      score: ai.score != null ? ai.score : null, aiVerdict: ai.verdict || '', pages: ai.pages || [], brief: ai.brief || null, metrics: ai.metrics ? ai.metrics.list : null, businessRisks: risks.length, notRunWhy: ai.status === 'not run' ? ai.why : '', tasks: tasks.map(t => ({ id: t.id, name: t.name, standard: t.standard || '', skills: t.skills || [], qr: t.qr || null, month: !!t.month, status: t.status, pass: t.check ? t.check.pass : null, checks: t.check ? t.check.checks : [], note: t.note, steps: t.steps, result: t.result })), note: p.note || '' };
  });
}

module.exports = { BUILT_IN, validatePack, personasFor, byId, personaSummary, LENSES, ORACLES };
